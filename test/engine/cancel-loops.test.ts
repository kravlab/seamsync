import { describe, expect, it, vi } from "vitest";
import { createSyncEngine } from "../../src/engine/engine";
import type { SyncNotice } from "../../src/engine/notices";
import type { SyncEngine } from "../../src/engine/sync-engine";
import type { TestDevice } from "../fakes/test-device";
import { bytes } from "../support/bytes";
import { mirrorContents, states, syncedPairWith, vaultContents, type Pair } from "../support/cancel";
import { syncNow } from "../support/sync";

/** One loop of a sync: it has two items to do, and the sync is cancelled while the first is under way. */
interface Loop {
	readonly what: string;
	/** Leaves the two items, and gives the device whose sync does them. */
	readonly prepare: (pair: Pair) => Promise<TestDevice>;
	/** Makes `engine` cancel while the first item is under way; gives what takes that hook away. */
	readonly arm: (device: TestDevice, engine: SyncEngine) => () => void;
	/** Whether the item numbered `n` was finished on `device`, with what the sync records of it. */
	readonly done: (n: 1 | 2, device: TestDevice) => Promise<boolean>;
	/** What the first item tells the user. */
	readonly notices: readonly SyncNotice[];
}

/** Arms a cancel just before the step `step` (CrashPoints). */
const cancelAt =
	(step: string): Loop["arm"] =>
	(device, engine) => {
		device.crash.atStep(step, "before", () => Promise.resolve(engine.cancel()));
		return () => {};
	};

const LOOPS: readonly Loop[] = [
	{
		what: "a folder brought back to the vault by the Deletion guard's Restore",
		async prepare({ laptop }) {
			for (const folder of ["folder-1", "folder-2"]) await laptop.vault.createFolder(folder);
			await syncNow(laptop);
			for (const path of ["folder-1", "folder-2", "file-1.md", "file-2.md"]) await laptop.vault.trash(path);
			laptop.deletionGuard = { maxFiles: 1, maxPercent: 1 };
			laptop.ui.answers.push("restore");
			return laptop;
		},
		// The folder is looked up before it is created: the first of the two calls of the item.
		arm(device, engine) {
			const stat = device.vault.stat.bind(device.vault);
			const spy = vi.spyOn(device.vault, "stat").mockImplementation((path) => {
				if (path === "folder-1") engine.cancel();
				return stat(path);
			});
			return () => spy.mockRestore();
		},
		done: async (n, device) => (await device.vault.stat(`folder-${n}`)) !== null,
		notices: [],
	},
	{
		what: "a rename made differently on both sides",
		async prepare({ laptop, phone }) {
			for (const n of [1, 2]) await laptop.vault.rename(`file-${n}.md`, `laptop-${n}.md`);
			await syncNow(laptop);
			for (const n of [1, 2]) await phone.vault.rename(`file-${n}.md`, `phone-${n}.md`);
			return phone;
		},
		arm: cancelAt("vault rename phone-1.md"),
		done: (n, device) => Promise.resolve(device.deviceStore.snapshot.has(`laptop-${n}.md`)),
		notices: [{ kind: "renamedOnBoth", path: "laptop-1.md", localPath: "phone-1.md" }],
	},
	{
		what: "a file renamed on the Remote and deleted here",
		async prepare({ laptop, phone }) {
			for (const n of [1, 2]) {
				await laptop.vault.rename(`file-${n}.md`, `renamed-${n}.md`);
				await phone.vault.trash(`file-${n}.md`);
			}
			await syncNow(laptop);
			return phone;
		},
		arm: cancelAt("remove snapshot entry file-1.md"),
		done: (n, device) => Promise.resolve(!device.deviceStore.snapshot.has(`file-${n}.md`)),
		notices: [{ kind: "renameBeatsDelete", path: "renamed-1.md", deletedOn: "thisDevice" }],
	},
	{
		what: "a file renamed here to a name the Remote took, and deleted there",
		async prepare({ laptop, phone }) {
			for (const n of [1, 2]) {
				await phone.vault.trash(`file-${n}.md`);
				await phone.vault.write(`renamed-${n}.md`, bytes(`theirs ${n}`));
				await laptop.vault.rename(`file-${n}.md`, `renamed-${n}.md`);
			}
			await syncNow(phone);
			return laptop;
		},
		arm: cancelAt("remove snapshot entry file-1.md"),
		// This device's file leaves the taken name for a Conflict copy.
		done: async (n, device) =>
			!device.deviceStore.snapshot.has(`file-${n}.md`) && (await device.vault.stat(`renamed-${n}.md`)) === null,
		notices: [{ kind: "conflictCopyCreated", path: "renamed-1.md", copyPath: expect.stringMatching(/^renamed-1 .*\.md$/) as string }],
	},
];

describe("a cancel while a loop without a file transfer is under way", () => {
	it.each(LOOPS)("finishes $what and starts no other", async ({ prepare, arm, done, notices }) => {
		const pair = await syncedPairWith(["file-1.md", "file-2.md", "keep-1.md", "keep-2.md", "keep-3.md", "keep-4.md"]);
		const device = await prepare(pair);
		const engine = createSyncEngine(device.ports);
		device.ui.statuses.length = 0;
		device.ui.notices.length = 0;
		const disarm = arm(device, engine);

		await engine.sync();
		disarm();

		expect(await done(1, device)).toBe(true);
		expect(await done(2, device)).toBe(false);
		expect(states(device)).toEqual(["syncing", "cancelling", "syncCancelled"]);
		expect(device.ui.notices).toEqual(notices);

		await engine.sync();

		expect(states(device).slice(3)).toEqual(["syncing", "synced"]);
		expect(await vaultContents(device)).toEqual(mirrorContents(pair.remote));
	});
});
