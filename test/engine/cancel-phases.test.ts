import { describe, expect, it, vi } from "vitest";
import { createSyncEngine } from "../../src/engine/engine";
import { DEFAULT_REMOTE_SETTINGS } from "../../src/engine/remote-metadata";
import { connectTestDevice, type TestDevice } from "../fakes/test-device";
import { bytes } from "../support/bytes";
import { mirrorContents, states, syncedPairWith, vaultContents, type Pair } from "../support/cancel";
import { putRemoteFile, syncNow } from "../support/sync";

/** A phase of a sync that moves no file, with the step in it the cancel comes at. */
interface Phase {
	readonly what: string;
	/** Leaves work for a sync that goes through the phase, and gives the device that syncs. */
	readonly prepare: (pair: Pair) => Promise<TestDevice>;
	/** The step (CrashPoints), and how many of that name come before it in the sync. */
	readonly cancelAt: string;
	readonly after: number;
}

const PHASES: readonly Phase[] = [
	{
		what: "reading the shared settings",
		async prepare({ laptop }) {
			await laptop.vault.write("new.md", bytes("new"));
			return laptop;
		},
		cancelAt: "read",
		after: 0,
	},
	{
		what: "listing the Remote",
		async prepare({ laptop }) {
			await laptop.vault.write("new.md", bytes("new"));
			return laptop;
		},
		cancelAt: "list",
		after: 0,
	},
	{
		what: "preparing the First sync preview",
		async prepare({ remote }) {
			const tablet = connectTestDevice(remote, "Tablet");
			for (const path of ["one.md", "two.md"]) await tablet.vault.write(path, bytes(`${path} on tablet`));
			return tablet;
		},
		cancelAt: "read",
		after: 1,
	},
	{
		what: "finding deletions",
		async prepare({ remote, laptop }) {
			for (const path of ["one.md", "two.md"]) {
				await laptop.vault.trash(path);
				remote.put(path, { kind: "file", data: bytes(path), revision: remote.nextRevision() });
			}
			return laptop;
		},
		cancelAt: "read",
		after: 1,
	},
];

describe("a cancel in a phase that moves no file", () => {
	it.each(PHASES)("stops at the next step while $what, changing nothing", async ({ prepare, cancelAt, after }) => {
		const pair = await syncedPairWith(["one.md", "two.md", "keep-1.md", "keep-2.md", "keep-3.md", "keep-4.md"]);
		const device = await prepare(pair);
		const engine = createSyncEngine(device.ports);
		const before = {
			vault: await vaultContents(device),
			remote: mirrorContents(pair.remote),
			snapshot: new Map(device.deviceStore.snapshot),
		};
		device.ui.previews.length = 0;
		const steps = [
			...(["list", "read", "write", "delete", "createFolder"] as const).map((name) => vi.spyOn(device.provider, name)),
			...(["list", "stat", "read"] as const).map((name) => vi.spyOn(device.vault, name)),
			vi.spyOn(device.deviceStore, "saveKnownSettings"),
		];
		/** How many steps of the sync began so far. */
		const begun = (): number => steps.reduce((sum, { mock }) => sum + mock.calls.length, 0);
		let begunAtCancel = 0;
		/** Lets `left` more steps named `cancelAt` pass, then cancels at the next. */
		const cancelAfter = (left: number): void => {
			device.crash.atStep(cancelAt, "before", () => {
				if (left > 0) cancelAfter(left - 1);
				else engine.cancel();
				begunAtCancel = begun();
				return Promise.resolve();
			});
		};
		cancelAfter(after);

		await engine.sync();

		expect(begun()).toBe(begunAtCancel);
		expect(states(device)).toEqual(["syncing", "cancelling", "syncCancelled"]);
		expect(device.ui.previews).toEqual([]);
		expect(await vaultContents(device)).toEqual(before.vault);
		expect(mirrorContents(pair.remote)).toEqual(before.remote);
		expect(device.deviceStore.snapshot).toEqual(before.snapshot);

		await engine.sync();
		await syncNow(pair.laptop);

		expect(device.ui.lastStatus).toEqual({ state: "synced" });
		expect(await vaultContents(device)).toEqual(mirrorContents(pair.remote));
		expect(await vaultContents(pair.laptop)).toEqual(mirrorContents(pair.remote));
	});
});

describe("a cancel while a change of the name policy is checked", () => {
	it("says nothing of a refusal until the sync the user starts next", async () => {
		const { remote, laptop } = await syncedPairWith(["note.md"], { nameRules: { forbiddenCharacters: ["\\"] } });
		putRemoteFile(remote, "a＼b.md", "literal");
		const engine = createSyncEngine(laptop.ports);
		// The first listing of a sync with a change of the name policy is the one the policy is checked against.
		laptop.crash.atStep("list", "before", () => Promise.resolve(engine.cancel()));

		await engine.changeSettings(DEFAULT_REMOTE_SETTINGS, { ...DEFAULT_REMOTE_SETTINGS, namePolicy: "encodeReversibly" });

		expect(laptop.ui.notices).toEqual([]);
		expect(states(laptop)).toEqual(["syncing", "cancelling", "syncCancelled"]);

		await engine.sync();

		expect(laptop.ui.notices).toEqual([{ kind: "namePolicyRefused", paths: ["a＼b.md"] }]);
	});
});
