import { describe, expect, it } from "vitest";
import { createDropboxConnectStep } from "../../src/providers/dropbox/connect-step";
import type { Provider } from "../../src/engine/provider";
import type { HttpRequest } from "../../src/providers/dropbox/http";
import { createDropboxConnector } from "../../src/providers/dropbox/provider";
import { reported } from "../support/assertions";
import { bytes, text } from "../support/bytes";
import { testDropboxOptions } from "../support/dropbox-remote";
import { expectFailure } from "../support/provider-failure";
import { readText } from "../support/provider-read";
import { FakeDropbox } from "./fake-dropbox";
import { newDropboxState, type FakeDropboxState } from "./fake-dropbox-state";
import { ManualClock } from "./manual-clock";

/** The bytes of the file at a path of an account, as a test's disk holds them. */
type ContentOf = (accountId: string, path: string) => ArrayBuffer | undefined;

/** A fake Dropbox that a test can stop and start again beneath a connected device. */
class RestartableDropbox {
	readonly clock = new ManualClock();
	/** The service running now. */
	dropbox = new FakeDropbox("test-app-key", this.clock);
	/** What the device sends its requests through, whichever service runs. */
	readonly options = testDropboxOptions(this.dropbox, this.clock, {
		http: (request) => {
			this.beforeRequest(request);
			return this.dropbox.requestUrl(request);
		},
	});
	/** Called before each request reaches the service: lets a test restart it in the middle of a sync. */
	beforeRequest: (request: HttpRequest) => void = () => undefined;

	/** Creates an account holding the empty Remote "/My vault" and opens the Provider on it. */
	async connect(): Promise<Provider> {
		const account = this.dropbox.addAccount("dbid:account-1");
		account.putFolder("/My vault");
		return createDropboxConnector(this.options).open(
			{ accountId: account.accountId, remoteRoot: "/My vault", device: { id: "laptop-id", name: "Laptop" } },
			this.dropbox.issueRefreshToken(account),
			new AbortController().signal,
		);
	}

	/** Starts a new service from the state of the running one, kept as JSON, with the bytes `contentOf` gives, by default all as they were. */
	restart(contentOf: ContentOf = this.contentNow()): void {
		const state = JSON.parse(JSON.stringify(this.dropbox.state())) as FakeDropboxState;
		this.dropbox = new FakeDropbox("test-app-key", this.clock, { state, contentOf });
	}

	/** The bytes the running service holds, still so once it stopped. */
	contentNow(): ContentOf {
		const { dropbox } = this;
		return (accountId, path) => dropbox.account(accountId)?.file(path);
	}
}

/** `value`, which the test knows to be there. */
function present<T>(value: T | undefined): T {
	if (value === undefined) throw new Error("missing in the test");
	return value;
}

/** The text of the file revision `rev`, or undefined if the service cannot read it. */
function readRevision(dropbox: FakeDropbox, rev: string): string | undefined {
	const entry = dropbox.account("dbid:account-1")?.read(`rev:${rev}`);
	return entry?.kind === "file" && entry.data ? text(entry.data) : undefined;
}

/** The routes `dropbox` was asked, oldest first, such as `files/list_folder`. */
function routes(dropbox: FakeDropbox): string[] {
	return dropbox.requests.map((request) => new URL(request.url).pathname.replace(/^\/(2\/)?/, ""));
}

describe("the logins of a fake Dropbox started again", () => {
	it("work with the tokens they had", async () => {
		const service = new RestartableDropbox();
		const provider = await service.connect();
		await provider.list();

		service.restart();
		await provider.createFolder("notes");

		expect(routes(service.dropbox)).toEqual(["files/create_folder_v2"]);
	});

	it("still tell an expired access token from a revoked login, and take a code not used yet", async () => {
		const service = new RestartableDropbox();
		const provider = await service.connect();
		await provider.list();
		const connectStep = createDropboxConnectStep(service.options);
		const attempt = await connectStep.startAuthorization();
		const code = service.dropbox.approve(attempt.authorizeUrl, present(service.dropbox.account("dbid:account-1")));
		service.dropbox.expireAccessTokens();

		service.restart();
		await provider.createFolder("notes");
		const login = await attempt.complete(code);

		expect(routes(service.dropbox).slice(0, 3)).toEqual(["files/create_folder_v2", "oauth2/token", "files/create_folder_v2"]);
		expect(login.accountId).toBe("dbid:account-1");
		service.restart();
		await expectFailure(attempt.complete(code), "auth");
	});
});

describe("the entries of a fake Dropbox started again", () => {
	it("are as they were, old revisions aside", async () => {
		const service = new RestartableDropbox();
		const provider = await service.connect();
		await provider.createFolder("Notes/empty");
		const old = await provider.write("Notes/Today.md", bytes("yesterday"));
		const file = await provider.write("Notes/Today.md", bytes("today"));
		expect(file.serverHash?.value).toBe("4f21bb8c11c96ea07d0885229033d4e01f04b81b078c9b9aef7c545ee94616bd");
		const { entries } = await provider.list();

		service.restart();

		expect((await provider.list()).entries).toEqual(entries);
		expect(await readText(provider, "Notes/Today.md")).toBe("today");
		expect(readRevision(service.dropbox, file.revision)).toBe("today");
		expect(readRevision(service.dropbox, old.revision)).toBeUndefined();
	});
});

describe("the change feed of a fake Dropbox started again", () => {
	it("goes on from a cursor given before, with what changed on either side of the restart", async () => {
		const service = new RestartableDropbox();
		const provider = await service.connect();
		const feed = reported(provider.capabilities.changeFeed);
		await provider.write("gone.md", bytes("gone"));
		const cursor = present((await provider.list()).cursor);
		await provider.delete("gone.md");
		await provider.write("before.md", bytes("before"));

		service.restart();
		await provider.write("after.md", bytes("after"));
		const batch = await feed.changes(cursor);

		expect(batch.changes.map(({ kind, path }) => [kind, path])).toEqual([
			["deleted", "gone.md"],
			["file", "before.md"],
			["file", "after.md"],
		]);
		service.restart();
		expect(await feed.changes(batch.cursor)).toEqual({ changes: [], cursor: batch.cursor });
	});

	it("loses a listing cut off by the restart, so the device lists again", async () => {
		const service = new RestartableDropbox();
		const provider = await service.connect();
		await provider.write("a.md", bytes("a"));
		await provider.write("b.md", bytes("b"));
		service.dropbox.listPageSize = 1;
		service.beforeRequest = (request) => {
			if (request.url.endsWith("/list_folder/continue")) service.restart();
		};

		await expectFailure(provider.list(), "cursorLost");

		expect((await provider.list()).entries).toHaveLength(2);
	});
});

describe("a file changed by hand while the fake Dropbox was stopped", () => {
	it("is told by the walk over the entries, unreadable as it was, and synced once replaced or removed", async () => {
		const service = new RestartableDropbox();
		const provider = await service.connect();
		const edited = await provider.write("notes/edited.md", bytes("old"));
		await provider.write("notes/gone.md", bytes("gone"));
		await provider.write("notes/kept.md", bytes("kept"));
		const cursor = present((await provider.list()).cursor);
		const disk = new Map([
			["/My vault/notes/edited.md", bytes("by hand")],
			["/My vault/notes/kept.md", bytes("kept")],
		]);

		service.restart((_, path) => disk.get(path));
		const { dropbox } = service;
		const account = present(dropbox.account("dbid:account-1"));

		const walked = account.allEntries().map((entry) => [entry.path, entry.kind === "file" ? entry.data !== undefined : entry.kind]);
		expect(walked).toEqual([
			["/My vault", "folder"],
			["/My vault/notes", "folder"],
			["/My vault/notes/edited.md", false],
			["/My vault/notes/gone.md", false],
			["/My vault/notes/kept.md", true],
		]);
		expect(readRevision(dropbox, edited.revision)).toBeUndefined();
		await expectFailure(provider.read("notes/edited.md"), "notFound");

		account.putFile("/My vault/notes/edited.md", bytes("by hand"), dropbox.nextRevision());
		account.remove("/My vault/notes/gone.md");

		const { changes } = await reported(provider.capabilities.changeFeed).changes(cursor);
		expect(changes.map(({ kind, path }) => [kind, path])).toEqual([
			["file", "notes/edited.md"],
			["deleted", "notes/gone.md"],
		]);
		expect(changes[0]).toMatchObject({ stableId: edited.stableId });
		expect(changes[0]).not.toMatchObject({ revision: edited.revision });
		expect(await readText(provider, "notes/edited.md")).toBe("by hand");
	});
});

describe("the numbers of a fake Dropbox", () => {
	it("go on after a restart, repeating no token, revision or entry id", async () => {
		const service = new RestartableDropbox();
		const provider = await service.connect();
		const before = await provider.write("a.md", bytes("a"));
		const tokenBefore = service.dropbox.issueRefreshToken(present(service.dropbox.account("dbid:account-1")));

		service.restart();
		const after = await provider.write("b.md", bytes("b"));

		expect([before.stableId, after.stableId]).toEqual(["id:dbid:account-1-2", "id:dbid:account-1-3"]);
		expect([before.revision, tokenBefore, after.revision]).toEqual(["rev3", "refresh-4", "rev5"]);
	});

	it("start where a brand-new service is told to, entry ids included", () => {
		const state = newDropboxState(1_700_000_000_000);
		const dropbox = new FakeDropbox("test-app-key", new ManualClock(), { state, contentOf: () => undefined });
		const account = dropbox.addAccount("dbid:account-1");
		account.putFolder("/My vault");

		expect(dropbox.issueRefreshToken(account)).toBe("refresh-1700000000001");
		expect(dropbox.nextRevision()).toBe("rev1700000000002");
		expect(account.get("/My vault")?.id).toBe("id:dbid:account-1-1700000000001");
	});
});
