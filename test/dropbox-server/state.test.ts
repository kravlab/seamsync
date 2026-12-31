import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { FakeDropboxState } from "../fakes/fake-dropbox-state";
import { bytes } from "../support/bytes";
import { readText } from "../support/provider-read";
import { StoreOnDisk } from "./support";

describe("the state file", () => {
	it("is written only when the state changed", async () => {
		const disk = new StoreOnDisk();
		const provider = await disk.connect();
		await provider.write("a.md", bytes("a"));
		await provider.list();
		const stateFile = join(disk.folder, "state.json");
		const before = statSync(stateFile, { bigint: true });

		await provider.list();
		disk.reopen();
		await provider.list();

		const after = statSync(stateFile, { bigint: true });
		expect([after.ino, after.mtimeNs]).toEqual([before.ino, before.mtimeNs]);
	});

	it("holds what was on disk as soon as the store is open, for a new service too", async () => {
		const disk = new StoreOnDisk((folder) => {
			mkdirSync(join(folder, "accounts/anna/My vault/notes"), { recursive: true });
			writeFileSync(join(folder, "accounts/anna/My vault/notes/a.md"), "a");
		});

		const state = JSON.parse(readFileSync(join(disk.folder, "state.json"), "utf8")) as FakeDropboxState;

		expect(state.accounts.map(({ accountId, entries }) => [accountId, entries.map(({ path }) => path)])).toEqual([
			["dbid:anna", ["/My vault", "/My vault/notes", "/My vault/notes/a.md"]],
			["dbid:boris", []],
		]);
		const provider = await disk.connect();
		expect((await provider.list()).entries.map(({ kind, path }) => [kind, path])).toEqual([
			["folder", "notes"],
			["file", "notes/a.md"],
		]);
		expect(await readText(provider, "notes/a.md")).toBe("a");
	});

	it.each([
		["is no JSON", '{"lastIssued": 1', /state\.json/],
		["holds no state", '{"accounts": []}', /state\.json/],
		[
			"names an account the store is not opened with",
			'{"lastIssued":1,"codes":[],"refreshTokens":[],"accessTokens":[],"cursors":[],"accounts":[{"accountId":"dbid:carol","lastId":1,"entries":[],"changeLog":[]}]}',
			/state\.json.*dbid:carol/,
		],
	])("fails the opening when it %s, and nothing on disk changes", (_, state, message) => {
		let folder = "";

		const open = (): StoreOnDisk =>
			new StoreOnDisk((dir) => {
				folder = dir;
				writeFileSync(join(dir, "state.json"), state);
			});

		expect(open).toThrow(message);
		expect(readdirSync(folder)).toEqual(["state.json"]);
		expect(readFileSync(join(folder, "state.json"), "utf8")).toBe(state);
	});
});
