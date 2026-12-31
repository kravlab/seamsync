import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { reported } from "../support/assertions";
import { bytes } from "../support/bytes";
import { readText } from "../support/provider-read";
import { StoreOnDisk } from "./support";

describe("the accounts of a store", () => {
	it("say where on disk their files are", () => {
		const disk = new StoreOnDisk();

		expect(disk.store.accounts).toEqual([
			{ id: "dbid:anna", name: "anna", folder: join(disk.folder, "accounts", "anna") },
			{ id: "dbid:boris", name: "boris", folder: join(disk.folder, "accounts", "boris") },
		]);
	});

	it("do not see each other's files", async () => {
		const disk = new StoreOnDisk();
		const anna = await disk.connect("dbid:anna");
		const boris = await disk.connect("dbid:boris");
		await anna.write("a.md", bytes("anna's"));
		await boris.write("a.md", bytes("boris's"));
		await boris.write("b.md", bytes("b"));

		await boris.delete("b.md");
		disk.reopen();

		expect((await anna.list()).entries.map(({ path }) => path)).toEqual(["a.md"]);
		expect(await readText(anna, "a.md")).toBe("anna's");
		expect(await readText(boris, "a.md")).toBe("boris's");
		expect(readFileSync(disk.path("a.md", "anna"), "utf8")).toBe("anna's");
		expect(readFileSync(disk.path("a.md", "boris"), "utf8")).toBe("boris's");
	});
});

describe("what a device writes", () => {
	it("is on disk at its Remote path, in the folder of its account", async () => {
		const disk = new StoreOnDisk();
		const provider = await disk.connect();

		await provider.write("notes/a.md", bytes("first"));
		await provider.write("notes/a.md", bytes("second"));
		await provider.createFolder("empty");

		expect(readFileSync(disk.path("notes/a.md"), "utf8")).toBe("second");
		expect(readdirSync(disk.path("empty"))).toEqual([]);
	});

	it("is gone from disk once deleted or moved, a folder with everything inside it", async () => {
		const disk = new StoreOnDisk();
		const provider = await disk.connect();
		await provider.write("deleted.md", bytes("deleted"));
		await provider.write("old/sub/a.md", bytes("a"));

		await provider.delete("deleted.md");
		await reported(provider.capabilities.folderMove).moveFolder("old", "new");

		expect(readdirSync(disk.path("")).sort()).toEqual(["new"]);
		expect(readFileSync(disk.path("new/sub/a.md"), "utf8")).toBe("a");
	});
});

describe("a store opened again", () => {
	it("still knows the logins, the files with their revisions, and the cursors", async () => {
		const disk = new StoreOnDisk();
		const provider = await disk.connect();
		await provider.write("Notes/a.md", bytes("a"));
		await provider.write("notes/b.md", bytes("b"));
		const { entries, cursor = "" } = await provider.list();
		await provider.write("later.md", bytes("later"));
		disk.routes.length = 0;

		disk.reopen();
		const { changes } = await reported(provider.capabilities.changeFeed).changes(cursor);

		expect(changes.map(({ kind, path }) => [kind, path])).toEqual([["file", "later.md"]]);
		expect(disk.routes).toEqual(["files/list_folder/continue"]);
		expect((await provider.list()).entries.filter(({ path }) => path !== "later.md")).toEqual(entries);
		expect(await readText(provider, "Notes/b.md")).toBe("b");
		disk.store.dropbox.expireAccessTokens();
		await provider.createFolder("empty");
		expect(disk.routes.slice(-3)).toEqual(["files/create_folder_v2", "oauth2/token", "files/create_folder_v2"]);
	});
});
