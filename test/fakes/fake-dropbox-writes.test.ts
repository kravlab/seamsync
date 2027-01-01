import { describe, expect, it } from "vitest";
import type { ProviderError } from "../../src/engine/provider";
import { createDropboxConnectStep } from "../../src/providers/dropbox/connect-step";
import { rejection, reported } from "../support/assertions";
import { bytes } from "../support/bytes";
import { openDropboxRemote, testDropboxOptions } from "../support/dropbox-remote";

/** The route error the fake refused `request` with, as the Provider's failure tells it. */
async function routeErrorOf(request: Promise<unknown>): Promise<unknown> {
	const { message } = (await rejection(request)) as ProviderError;
	return JSON.parse(message.slice(message.indexOf("{"))) as unknown;
}

describe("a path a write to the fake Dropbox names", () => {
	it("is refused when it leads out of the App Folder, on every route that writes to one", async () => {
		const { account, provider } = await openDropboxRemote();
		await provider.write("a.md", bytes("a"));
		const outside = "../../outside.md";

		expect(await routeErrorOf(provider.write(outside, bytes("out")))).toEqual({
			".tag": "path",
			reason: { ".tag": "malformed_path" },
			upload_session_id: "session",
		});
		expect(await routeErrorOf(provider.createFolder(outside))).toEqual({ ".tag": "path", path: { ".tag": "malformed_path" } });
		expect(await routeErrorOf(reported(provider.capabilities.fileMove).moveFile("a.md", outside))).toEqual({
			".tag": "to",
			to: { ".tag": "malformed_path" },
		});
		expect(account.get("/My vault/../../outside.md")).toBeUndefined();
		expect(account.get("/My vault/a.md")?.kind).toBe("file");
	});

	it.each(["", "a//b.md", "./a.md", "a/./b.md", "a/..", "a\\b.md", "a\0.md", "a/"])(
		"is refused when malformed: /My vault/%j",
		async (path) => {
			const { provider } = await openDropboxRemote();
			expect(await routeErrorOf(provider.createFolder(path))).toEqual({ ".tag": "path", path: { ".tag": "malformed_path" } });
		},
	);

	it("is refused when it does not start at the App Folder", async () => {
		const { dropbox, account, clock } = await openDropboxRemote();
		const access = createDropboxConnectStep(testDropboxOptions(dropbox, clock)).access(dropbox.issueRefreshToken(account));
		expect(await routeErrorOf(access.openRoot("My vault").createFolder("a"))).toEqual({
			".tag": "path",
			path: { ".tag": "malformed_path" },
		});
	});

	it("is taken when a name only starts with dots", async () => {
		const { account, provider } = await openDropboxRemote();
		await provider.write("..notes/...md", bytes("a"));
		expect(account.get("/My vault/..notes/...md")?.kind).toBe("file");
	});
});

describe("a write the fake Dropbox's tree cannot hold", () => {
	it("is refused below a file, however far above the path the file is", async () => {
		const { account, provider } = await openDropboxRemote();
		await provider.write("a.md", bytes("a"));
		await provider.write("b.md", bytes("b"));
		const inTheWay = { ".tag": "conflict", conflict: { ".tag": "file_ancestor" } };

		expect(await routeErrorOf(provider.write("A.md/sub/new.md", bytes("new")))).toEqual({
			".tag": "path",
			reason: inTheWay,
			upload_session_id: "session",
		});
		expect(await routeErrorOf(provider.createFolder("a.md/sub/new"))).toEqual({ ".tag": "path", path: inTheWay });
		expect(await routeErrorOf(reported(provider.capabilities.fileMove).moveFile("b.md", "a.md/sub/b.md"))).toEqual({
			".tag": "to",
			to: inTheWay,
		});
		expect(account.get("/My vault/a.md/sub")).toBeUndefined();
	});

	it("is refused when it moves a folder below itself, and as occupied when it moves one onto itself", async () => {
		const { account, provider } = await openDropboxRemote();
		await provider.createFolder("notes/2026");
		const folders = reported(provider.capabilities.folderMove);

		expect(await routeErrorOf(folders.moveFolder("notes", "notes/old"))).toEqual({ ".tag": "cant_move_folder_into_itself" });
		expect(await routeErrorOf(folders.moveFolder("notes", "Notes/2026/old"))).toEqual({ ".tag": "cant_move_folder_into_itself" });
		expect(await routeErrorOf(folders.moveFolder("notes", "Notes"))).toEqual({
			".tag": "to",
			to: { ".tag": "conflict", conflict: { ".tag": "folder" } },
		});
		expect(account.get("/My vault/notes/2026")?.kind).toBe("folder");
	});

	it("is taken when it moves a folder beside itself under a longer name", async () => {
		const { account, provider } = await openDropboxRemote();
		await provider.createFolder("notes");
		await reported(provider.capabilities.folderMove).moveFolder("notes", "notes old");
		expect(account.get("/My vault/notes old")?.kind).toBe("folder");
	});
});

describe("a fake Dropbox told to refuse writes", () => {
	it("answers every write with that error, changing nothing, until told otherwise", async () => {
		const { dropbox, account, provider } = await openDropboxRemote({ requestLimitBytes: 4 });
		await provider.write("a.md", bytes("a"));
		dropbox.writeRefusals.push("too_many_write_operations");
		dropbox.refusedWrite = "insufficient_space";
		const full = { ".tag": "insufficient_space" };

		expect(await routeErrorOf(provider.write("b.md", bytes("b")))).toEqual({
			".tag": "path",
			reason: full,
			upload_session_id: "session",
		});
		expect(await routeErrorOf(provider.write("large.md", bytes("in parts")))).toEqual({ ".tag": "path", path: full });
		expect(await routeErrorOf(provider.createFolder("notes"))).toEqual({ ".tag": "path", path: full });
		expect(await routeErrorOf(provider.delete("a.md"))).toEqual({ ".tag": "path_write", path_write: full });
		expect(await routeErrorOf(reported(provider.capabilities.fileMove).moveFile("a.md", "c.md"))).toEqual({ ".tag": "to", to: full });
		expect((await provider.list()).entries.map((entry) => entry.path)).toEqual(["a.md"]);
		expect(dropbox.writeRefusals).toEqual(["too_many_write_operations"]);

		dropbox.writeRefusals.length = 0;
		dropbox.refusedWrite = undefined;
		await provider.write("b.md", bytes("b"));
		expect(account.get("/My vault/b.md")?.kind).toBe("file");
	});
});
