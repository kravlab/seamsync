import { describe, expect, it } from "vitest";
import { createSyncEngine } from "../../src/engine/engine";
import type { FakeServiceOptions } from "../fakes/fake-remote";
import { FakeRemote } from "../fakes/fake-remote";
import { connectTestDevice, type TestDevice } from "../fakes/test-device";
import { bytes } from "../support/bytes";
import { mirrorContents, states, syncedPairWith, vaultContents, type Pair } from "../support/cancel";
import { ALL_CATEGORIES, localConfig, writeConfig } from "../support/configuration";
import { syncNow, vaultText } from "../support/sync";

/** An hour, longer than every wait and retry of the engine, in milliseconds. */
const HOUR_MS = 60 * 60 * 1_000;

describe("a cancel with no sync under way", () => {
	it("does nothing, before the first sync and after one has ended", async () => {
		const laptop = connectTestDevice(new FakeRemote(), "Laptop");
		const engine = createSyncEngine(laptop.ports);

		engine.cancel();
		expect(laptop.ui.statuses).toEqual([]);
		await engine.sync("automatic");
		engine.cancel();
		await engine.sync("automatic");

		expect(states(laptop)).toEqual(["syncing", "synced", "syncing", "synced"]);
	});
});

/** One kind of file a sync moves: two files wait for it, and the sync is cancelled during the first. */
interface Move {
	readonly what: string;
	/** The files both devices hold, synced, besides `keep-1.md` to `keep-4.md`. */
	readonly synced: readonly string[];
	readonly service?: FakeServiceOptions;
	/** Leaves the two files to move, and gives the device whose sync moves them. */
	readonly prepare: (pair: Pair) => Promise<TestDevice>;
	/** The step of the first file (CrashPoints) the cancel comes at. */
	readonly cancelAt: string;
	/** Whether the file named by `n`, the first or the second, was moved and recorded on `device`. */
	readonly moved: (n: 1 | 2, device: TestDevice, pair: Pair) => Promise<boolean> | boolean;
}

/** Whether `path` is in the Sync snapshot of `device`. */
const recorded = (device: TestDevice, path: string): boolean => device.deviceStore.snapshot.has(path);

/** The revision the Sync snapshot of `device` records for the file `path`, if any. */
function syncedRevision(device: TestDevice, path: string): string | undefined {
	const entry = device.deviceStore.snapshot.get(path);
	return entry?.kind === "file" ? entry.revision : undefined;
}

const MOVES: readonly Move[] = [
	{
		what: "an upload",
		synced: [],
		async prepare({ laptop }) {
			for (const path of ["file-1.md", "file-2.md"]) await laptop.vault.write(path, bytes(`new ${path}`));
			return laptop;
		},
		cancelAt: "write",
		moved: (n, device, { remote }) => recorded(device, `file-${n}.md`) && remote.get(`file-${n}.md`) !== undefined,
	},
	{
		what: "a download",
		synced: ["file-1.md", "file-2.md"],
		async prepare({ laptop, phone }) {
			for (const path of ["file-1.md", "file-2.md"]) await laptop.vault.write(path, bytes(`edited ${path}`));
			await syncNow(laptop);
			return phone;
		},
		cancelAt: "vault replace file-1.md",
		moved: async (n, device, { laptop }) => {
			const path = `file-${n}.md`;
			return syncedRevision(device, path) === syncedRevision(laptop, path) && (await vaultText(device, path)) === `edited ${path}`;
		},
	},
	{
		what: "a deletion on the Remote",
		synced: ["file-1.md", "file-2.md"],
		async prepare({ laptop }) {
			for (const path of ["file-1.md", "file-2.md"]) await laptop.vault.trash(path);
			return laptop;
		},
		cancelAt: "delete",
		moved: (n, device, { remote }) => !recorded(device, `file-${n}.md`) && remote.get(`file-${n}.md`) === undefined,
	},
	{
		what: "a deletion in the vault",
		synced: ["file-1.md", "file-2.md"],
		async prepare({ laptop, phone }) {
			for (const path of ["file-1.md", "file-2.md"]) await laptop.vault.trash(path);
			await syncNow(laptop);
			return phone;
		},
		cancelAt: "vault trash file-1.md",
		moved: (n, device) => !recorded(device, `file-${n}.md`) && device.vault.trashed.includes(`file-${n}.md`),
	},
	{
		what: "a file deleted here but edited on the Remote",
		synced: ["file-1.md", "file-2.md"],
		async prepare({ laptop, phone }) {
			for (const path of ["file-1.md", "file-2.md"]) {
				await laptop.vault.write(path, bytes(`edited ${path}`));
				await phone.vault.trash(path);
			}
			await syncNow(laptop);
			return phone;
		},
		cancelAt: "vault write file-1.md",
		moved: (n, device, { laptop }) => syncedRevision(device, `file-${n}.md`) === syncedRevision(laptop, `file-${n}.md`),
	},
	{
		what: "a file edited here but deleted on the Remote",
		synced: ["file-1.md", "file-2.md"],
		async prepare({ laptop, phone }) {
			for (const path of ["file-1.md", "file-2.md"]) {
				await laptop.vault.trash(path);
				await phone.vault.write(path, bytes(`edited ${path}`));
			}
			await syncNow(laptop);
			return phone;
		},
		cancelAt: "write",
		moved: (n, device, { remote }) => {
			const there = remote.get(`file-${n}.md`);
			return there?.kind === "file" && there.revision === syncedRevision(device, `file-${n}.md`);
		},
	},
	{
		what: "a rename on the Remote",
		synced: ["file-1.md", "file-2.md"],
		async prepare({ laptop }) {
			for (const n of [1, 2]) await laptop.vault.rename(`file-${n}.md`, `renamed-${n}.md`);
			return laptop;
		},
		cancelAt: "write",
		moved: (n, device, { remote }) => recorded(device, `renamed-${n}.md`) && remote.get(`file-${n}.md`) === undefined,
	},
	{
		what: "a rename in the vault",
		synced: ["file-1.md", "file-2.md"],
		service: { fileMove: true },
		async prepare({ laptop, phone }) {
			for (const n of [1, 2]) await laptop.vault.rename(`file-${n}.md`, `renamed-${n}.md`);
			await syncNow(laptop);
			return phone;
		},
		cancelAt: "vault rename file-1.md",
		moved: async (n, device) => recorded(device, `renamed-${n}.md`) && (await device.vault.stat(`renamed-${n}.md`)) !== null,
	},
	{
		what: "a file restored to the vault by the Deletion guard's Restore",
		synced: ["folder/file-1.md", "folder/file-2.md"],
		async prepare({ laptop }) {
			await laptop.vault.trash("folder");
			laptop.deletionGuard = { maxFiles: 1, maxPercent: 1 };
			laptop.ui.answers.push("restore", "restore");
			return laptop;
		},
		cancelAt: "vault createFolder folder",
		moved: async (n, device) => (await device.vault.stat(`folder/file-${n}.md`)) !== null,
	},
	{
		what: "a file restored to the Remote by the Deletion guard's Restore",
		synced: ["file-1.md", "file-2.md"],
		prepare({ remote, phone }) {
			for (const path of ["file-1.md", "file-2.md"]) remote.remove(path);
			phone.deletionGuard = { maxFiles: 1, maxPercent: 1 };
			phone.ui.answers.push("restore", "restore");
			return Promise.resolve(phone);
		},
		cancelAt: "write",
		moved: (n, device, { remote }) => {
			const there = remote.get(`file-${n}.md`);
			return there?.kind === "file" && there.revision === syncedRevision(device, `file-${n}.md`);
		},
	},
	{
		what: "a new folder",
		synced: [],
		async prepare({ laptop }) {
			for (const folder of ["folder-1", "folder-2"]) await laptop.vault.createFolder(folder);
			return laptop;
		},
		cancelAt: "createFolder",
		moved: (n, device, { remote }) => recorded(device, `folder-${n}`) && remote.get(`folder-${n}`) !== undefined,
	},
	{
		what: "the deletion of a folder on the Remote",
		synced: [],
		async prepare({ laptop }) {
			for (const folder of ["folder-1", "folder-2"]) await laptop.vault.createFolder(folder);
			await syncNow(laptop);
			for (const folder of ["folder-1", "folder-2"]) await laptop.vault.trash(folder);
			return laptop;
		},
		cancelAt: "delete",
		// Folders go deepest first, in reverse order of their paths.
		moved: (n, device, { remote }) => !recorded(device, `folder-${3 - n}`) && remote.get(`folder-${3 - n}`) === undefined,
	},
	{
		what: "the deletion of a folder in the vault",
		synced: [],
		async prepare({ laptop, phone }) {
			for (const folder of ["folder-1", "folder-2"]) await laptop.vault.createFolder(folder);
			await syncNow(laptop);
			await syncNow(phone);
			for (const folder of ["folder-1", "folder-2"]) await laptop.vault.trash(folder);
			await syncNow(laptop);
			return phone;
		},
		cancelAt: "vault trash folder-2",
		moved: (n, device) => !recorded(device, `folder-${3 - n}`) && device.vault.trashed.includes(`folder-${3 - n}`),
	},
];

describe("a cancel while a file moves", () => {
	it.each(MOVES)(
		"finishes and records $what under way, starts nothing after it, and leaves the rest to the next sync",
		async ({ synced, service, prepare, cancelAt, moved }) => {
			const pair = await syncedPairWith([...synced, "keep-1.md", "keep-2.md", "keep-3.md", "keep-4.md"], service);
			const device = await prepare(pair);
			const engine = createSyncEngine(device.ports);
			device.ui.statuses.length = 0;
			device.crash.atStep(cancelAt, "before", () => Promise.resolve(engine.cancel()));

			await engine.sync();

			expect(await moved(1, device, pair)).toBe(true);
			expect(await moved(2, device, pair)).toBe(false);
			expect(states(device)).toEqual(["syncing", "cancelling", "syncCancelled"]);
			// The file under way may have its own notice; the cancel has none.
			expect(device.ui.notices.filter(({ kind }) => kind !== "restoredAfterDelete")).toEqual([]);
			device.scheduler.advance(HOUR_MS);
			expect(states(device)).toHaveLength(3);

			await engine.sync();

			expect(await moved(2, device, pair)).toBe(true);
			expect(states(device).slice(3)).toEqual(["syncing", "synced"]);
			expect(await vaultContents(device)).toEqual(mirrorContents(pair.remote));
		},
	);

	it("finishes a restore of a kept version under way, starts nothing after it, and leaves the rest to the next sync", async () => {
		const { laptop } = await syncedPairWith([]);
		laptop.configurationCategories = ALL_CATEGORIES;
		for (const name of ["app.json", "hotkeys.json"]) {
			await writeConfig(laptop, name, "theirs");
			await laptop.configurationConflicts.keep(localConfig(laptop, name), bytes("mine"), 0);
		}
		await syncNow(laptop);
		const kept = async () => (await laptop.configurationConflicts.list()).map(({ id }) => id);
		const engine = createSyncEngine(laptop.ports);
		const cancelled = engine.restoreConfiguration("kept-1");
		laptop.crash.atStep(`vault write ${localConfig(laptop, "app.json")}`, "before", () => Promise.resolve(engine.cancel()));
		await Promise.all([cancelled, engine.restoreConfiguration("kept-2")]);

		expect(await vaultText(laptop, localConfig(laptop, "app.json"))).toBe("mine");
		expect(await vaultText(laptop, localConfig(laptop, "hotkeys.json"))).toBe("theirs");
		expect(await kept()).toEqual(["kept-2"]);

		await engine.sync();

		expect(await vaultText(laptop, localConfig(laptop, "hotkeys.json"))).toBe("mine");
		expect(await kept()).toEqual([]);
	});
});
