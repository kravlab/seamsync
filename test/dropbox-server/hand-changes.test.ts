import {
	existsSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	readlinkSync,
	renameSync,
	rmSync,
	symlinkSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ProviderError, type Provider } from "../../src/engine/provider";
import { rejection, reported } from "../support/assertions";
import { bytes } from "../support/bytes";
import { readText } from "../support/provider-read";
import { StoreOnDisk } from "./support";

/** Where the change feed of `provider` ends now. */
async function cursorNow(provider: Provider): Promise<string> {
	return reported((await provider.list()).cursor);
}

/** The kind and path of each change the feed of `provider` reports since `cursor`. */
async function changesSince(provider: Provider, cursor: string): Promise<[string, string][]> {
	const { changes } = await reported(provider.capabilities.changeFeed).changes(cursor);
	return changes.map(({ kind, path }) => [kind, path]);
}

describe("a change made by hand in an account's folder", () => {
	it.each([
		["while the store is open", false],
		["while the store is closed", true],
	])("%s is reported as one of another device", async (_, closed) => {
		const disk = new StoreOnDisk();
		const provider = await disk.connect();
		const before = await provider.write("notes/edited.md", bytes("old"));
		await provider.write("notes/deleted.md", bytes("deleted"));
		await provider.write("old/sub/a.md", bytes("a"));
		await provider.write("kept.md", bytes("kept"));
		const cursor = await cursorNow(provider);
		const byHand = (): void => {
			writeFileSync(disk.path("notes/edited.md"), "by hand");
			rmSync(disk.path("notes/deleted.md"));
			rmSync(disk.path("old"), { recursive: true });
			mkdirSync(disk.path("new/empty"), { recursive: true });
			writeFileSync(disk.path("new/b.md"), "b");
		};

		if (closed) disk.reopen(byHand);
		else byHand();

		expect((await changesSince(provider, cursor)).sort()).toEqual([
			["deleted", "notes/deleted.md"],
			["deleted", "old"],
			["deleted", "old/sub"],
			["deleted", "old/sub/a.md"],
			["file", "new/b.md"],
			["file", "notes/edited.md"],
			["folder", "new"],
			["folder", "new/empty"],
		]);
		expect(await readText(provider, "notes/edited.md")).toBe("by hand");
		const after = (await provider.list()).entries.find(({ path }) => path === "notes/edited.md");
		expect(after).toMatchObject({ stableId: before.stableId });
		expect(after).not.toMatchObject({ revision: before.revision });
	});

	it("is none if the file holds the same bytes, touched or written again", async () => {
		const disk = new StoreOnDisk();
		const provider = await disk.connect();
		await provider.write("touched.md", bytes("touched"));
		await provider.write("again.md", bytes("again"));
		const cursor = await cursorNow(provider);

		utimesSync(disk.path("touched.md"), 1, 1);
		rmSync(disk.path("again.md"));
		writeFileSync(disk.path("again.md"), "again");

		expect(await changesSince(provider, cursor)).toEqual([]);
	});

	it("is a removal and an addition where a file took the place of a folder, or a folder that of a file", async () => {
		const disk = new StoreOnDisk();
		const provider = await disk.connect();
		const wasFile = await provider.write("was-file", bytes("file"));
		await provider.write("was-folder/a.md", bytes("a"));
		const cursor = await cursorNow(provider);

		rmSync(disk.path("was-file"));
		mkdirSync(disk.path("was-file"));
		rmSync(disk.path("was-folder"), { recursive: true });
		writeFileSync(disk.path("was-folder"), "now a file");

		expect((await changesSince(provider, cursor)).sort()).toEqual([
			["deleted", "was-folder/a.md"],
			["file", "was-folder"],
			["folder", "was-file"],
		]);
		expect(await readText(provider, "was-folder")).toBe("now a file");
		const nowFolder = (await provider.list()).entries.find(({ path }) => path === "was-file");
		expect(nowFolder?.stableId).not.toBe(wasFile.stableId);
	});

	it("is a removal and an addition of everything in a folder moved to another name", async () => {
		const disk = new StoreOnDisk();
		const provider = await disk.connect();
		const before = await provider.write("old/a.md", bytes("a"));
		const cursor = await cursorNow(provider);

		renameSync(disk.path("old"), disk.path("new"));

		expect((await changesSince(provider, cursor)).sort()).toEqual([
			["deleted", "old"],
			["deleted", "old/a.md"],
			["file", "new/a.md"],
			["folder", "new"],
		]);
		expect(await readText(provider, "new/a.md")).toBe("a");
		const after = (await provider.list()).entries.find(({ path }) => path === "new/a.md");
		expect(after?.stableId).not.toBe(before.stableId);
	});

	it("deletes everything if the whole folder is deleted, which is then made again", async () => {
		const disk = new StoreOnDisk();
		const provider = await disk.connect();
		await provider.write("notes/a.md", bytes("a"));
		const whole = await disk.connect("dbid:anna", "/My vault/notes");
		const cursor = await cursorNow(whole);

		rmSync(join(disk.folder, "accounts/anna"), { recursive: true });

		expect(await rejection(whole.list())).toBeInstanceOf(ProviderError);
		expect(readdirSync(join(disk.folder, "accounts")).sort()).toEqual(["anna", "boris"]);
		await provider.write("notes/b.md", bytes("b"));
		expect((await changesSince(whole, cursor)).sort()).toEqual([
			["deleted", "a.md"],
			["file", "b.md"],
		]);
		expect(readFileSync(disk.path("notes/b.md"), "utf8")).toBe("b");
	});
});

describe("names that differ only in case", () => {
	it("name the folder already on disk, whichever the device writes to", async () => {
		const disk = new StoreOnDisk();
		const provider = await disk.connect();
		await provider.createFolder("Notes");
		const other = await disk.connect("dbid:anna", "/my vault");

		await other.write("notes/a.md", bytes("a"));
		await other.write("NOTES/A.md", bytes("changed"));

		expect(readdirSync(join(disk.folder, "accounts/anna"))).toEqual(["My vault"]);
		expect(readdirSync(disk.path(""))).toEqual(["Notes"]);
		expect(readdirSync(disk.path("Notes"))).toEqual(["a.md"]);
		expect(readFileSync(disk.path("Notes/a.md"), "utf8")).toBe("changed");
	});

	it("are a rename when the name on disk went from one to the other", async () => {
		const disk = new StoreOnDisk();
		const provider = await disk.connect();
		const before = await provider.write("notes/a.md", bytes("a"));
		const cursor = await cursorNow(provider);

		renameSync(disk.path("notes"), disk.path("Notes"));

		expect(await changesSince(provider, cursor)).toEqual([
			["folder", "Notes"],
			["file", "Notes/a.md"],
		]);
		const { entries } = await provider.list();
		expect(entries.find(({ kind }) => kind === "file")).toMatchObject({ stableId: before.stableId, revision: before.revision });
		await provider.write("notes/b.md", bytes("b"));
		expect(readdirSync(disk.path("Notes")).sort()).toEqual(["a.md", "b.md"]);
	});

	it("change on disk when a device moves an entry from one to the other by way of a third", async () => {
		const disk = new StoreOnDisk();
		const provider = await disk.connect();
		const files = reported(provider.capabilities.fileMove);
		const folders = reported(provider.capabilities.folderMove);
		await provider.write("a.md", bytes("a"));
		await provider.write("notes/b.md", bytes("b"));

		// The service refuses to do it in one move.
		expect(await rejection(files.moveFile("a.md", "A.md"))).toBeInstanceOf(ProviderError);
		expect(await rejection(folders.moveFolder("notes", "Notes"))).toBeInstanceOf(ProviderError);
		expect(readdirSync(disk.path("")).sort()).toEqual(["a.md", "notes"]);
		await files.moveFile("a.md", "between.md");
		await files.moveFile("between.md", "A.md");
		await folders.moveFolder("notes", "between");
		await folders.moveFolder("between", "Notes");

		expect(readdirSync(disk.path("")).sort()).toEqual(["A.md", "Notes"]);
		expect(await changesSince(provider, await cursorNow(provider))).toEqual([]);
		expect((await provider.list()).entries.map(({ path }) => path).sort()).toEqual(["A.md", "Notes", "Notes/b.md"]);
		expect(readdirSync(disk.path("")).sort()).toEqual(["A.md", "Notes"]);
		expect(readFileSync(disk.path("Notes/b.md"), "utf8")).toBe("b");
	});

	// Only a case-sensitive disk holds both names.
	it.skipIf(existsSync(tmpdir().toUpperCase()))(
		"are one entry: the one already known stays, else the first in sorted order",
		async () => {
			const disk = new StoreOnDisk((folder) => {
				mkdirSync(join(folder, "accounts/anna/My vault"), { recursive: true });
				writeFileSync(join(folder, "accounts/anna/My vault/New.md"), "first");
				writeFileSync(join(folder, "accounts/anna/My vault/new.md"), "second");
			});
			const provider = await disk.connect();
			await provider.write("Known.md", bytes("known"));
			const cursor = await cursorNow(provider);

			writeFileSync(disk.path("KNOWN.md"), "ignored");
			writeFileSync(disk.path("known.md"), "ignored");

			expect(await changesSince(provider, cursor)).toEqual([]);
			disk.reopen();
			expect(await changesSince(provider, cursor)).toEqual([]);
			expect(await readText(provider, "new.md")).toBe("first");
			expect(await readText(provider, "known.md")).toBe("known");
		},
	);
});

describe("what the account ignores in a folder", () => {
	it("goes with the folder when a device moves it, at every depth", async () => {
		const disk = new StoreOnDisk();
		const provider = await disk.connect();
		await provider.write("notes/a.md", bytes("a"));
		await provider.write("notes/sub/b.md", bytes("b"));
		symlinkSync("nowhere", disk.path("notes/link.md"));
		symlinkSync("nowhere", disk.path("notes/sub/link.md"));

		await reported(provider.capabilities.folderMove).moveFolder("notes", "moved");

		expect(readdirSync(disk.path("")).sort()).toEqual(["moved"]);
		expect(readlinkSync(disk.path("moved/link.md"))).toBe("nowhere");
		expect(readlinkSync(disk.path("moved/sub/link.md"))).toBe("nowhere");
	});

	// Only a case-sensitive disk holds both names.
	it.skipIf(existsSync(tmpdir().toUpperCase()))(
		"goes with a moved folder also when it is a name that differs only in case from a synced one",
		async () => {
			const disk = new StoreOnDisk();
			const provider = await disk.connect();
			await provider.write("notes/sub/a.md", bytes("synced"));
			writeFileSync(disk.path("notes/sub/A.md"), "by hand");

			await reported(provider.capabilities.folderMove).moveFolder("notes", "moved");

			expect(readdirSync(disk.path("moved/sub")).sort()).toEqual(["A.md", "a.md"]);
			expect(readFileSync(disk.path("moved/sub/A.md"), "utf8")).toBe("by hand");
			expect(readFileSync(disk.path("moved/sub/a.md"), "utf8")).toBe("synced");
		},
	);

	it("goes with the folder when a device deletes it", async () => {
		const disk = new StoreOnDisk();
		const provider = await disk.connect();
		await provider.createFolder("notes");
		// The listing shows the folder empty, as before the engine deletes one.
		symlinkSync("nowhere", disk.path("notes/link.md"));

		await provider.delete("notes");

		expect(readdirSync(disk.path(""))).toEqual([]);
	});
});
