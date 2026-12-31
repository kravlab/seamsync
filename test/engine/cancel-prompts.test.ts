import { describe, expect, it, vi } from "vitest";
import { createSyncEngine } from "../../src/engine/engine";
import { DEFAULT_REMOTE_SETTINGS, deviceNameInFirstSync } from "../../src/engine/remote-metadata";
import { connectTestDevice, type TestDevice } from "../fakes/test-device";
import { forgetStatuses, mirrorContents, states, syncedPairWith, vaultContents, type Pair } from "../support/cancel";
import { syncNow, writeVaultFile } from "../support/sync";

/** One prompt of a sync. */
interface Prompt {
	readonly what: string;
	readonly method: "askDeletions" | "askFirstSync" | "askSettingsCollision";
	/** Leaves a sync that asks it, and gives the device that syncs. */
	readonly prepare: (pair: Pair) => Promise<TestDevice>;
}

const PROMPTS: readonly Prompt[] = [
	{
		what: "the Deletion guard's prompt",
		method: "askDeletions",
		async prepare({ laptop }) {
			laptop.deletionGuard = { maxFiles: 1, maxPercent: 1 };
			for (const path of ["one.md", "two.md"]) await laptop.vault.trash(path);
			return laptop;
		},
	},
	{
		what: "the First sync preview",
		method: "askFirstSync",
		async prepare({ remote }) {
			const tablet = connectTestDevice(remote, "Tablet");
			await writeVaultFile(tablet, "three.md", "three");
			return tablet;
		},
	},
	{
		what: "the settings collision prompt",
		method: "askSettingsCollision",
		async prepare({ laptop, phone }) {
			const change = (ignored: string) => ({ ...DEFAULT_REMOTE_SETTINGS, ignoreList: [ignored] });
			await createSyncEngine(laptop.ports).changeSettings(DEFAULT_REMOTE_SETTINGS, change("Archive/"));
			phone.deviceStore.settingsChange = { base: DEFAULT_REMOTE_SETTINGS, wanted: change("Drafts/") };
			return phone;
		},
	},
];

describe("a cancel while a sync waits for an answer", () => {
	it.each(
		PROMPTS.flatMap((prompt) => [true, false].map((opens) => ({ ...prompt, opens, state: opens ? "open" : "waiting to open" }))),
	)(
		"closes $what, $state, as unanswered, and pauses until the user asks for a sync, which asks again",
		async ({ method, prepare, opens }) => {
			const pair = await syncedPairWith(["one.md", "two.md"]);
			const device = await prepare(pair);
			forgetStatuses(device);
			const before = { vault: await vaultContents(device), remote: mirrorContents(pair.remote) };
			const closings: AbortSignal[] = [];
			// An open prompt answers null when closed; one waiting to open answers nothing yet.
			vi.spyOn(device.ui, method).mockImplementation((_asked: unknown, closed?: AbortSignal) => {
				if (closed !== undefined) closings.push(closed);
				return new Promise<null>((resolve) => closed?.addEventListener("abort", () => opens && resolve(null)));
			});
			const engine = createSyncEngine(device.ports);
			const cancelled = engine.sync();
			await vi.waitFor(() => expect(closings).toHaveLength(1));

			engine.cancel();
			await cancelled;
			await engine.sync("automatic");

			expect(closings.map(({ aborted }) => aborted)).toEqual([true]);
			expect(states(device)).toEqual(["syncing", "cancelling", "syncCancelled", "syncCancelled"]);
			expect({ vault: await vaultContents(device), remote: mirrorContents(pair.remote) }).toEqual(before);

			const next = engine.sync();
			await vi.waitFor(() => expect(closings).toHaveLength(2));
			engine.cancel();
			await next;
		},
	);
});

describe("a cancelled First sync", () => {
	it("keeps its mark on the Remote and what it moved, and shows the preview again with what is left", async () => {
		const { remote, laptop } = await syncedPairWith(["one.md", "two.md"]);
		const tablet = connectTestDevice(remote, "Tablet");
		for (const path of ["three.md", "four.md"]) await writeVaultFile(tablet, path, path);
		const engine = createSyncEngine(tablet.ports);
		tablet.crash.atStep("vault write one.md", "after", () => Promise.resolve(engine.cancel()));

		await engine.sync();

		const underWay = () => deviceNameInFirstSync(remote.openProvider(), tablet.clock.now());
		expect(await underWay()).toBe("Tablet");
		expect(tablet.ui.notices).toEqual([]);

		await engine.sync();
		await syncNow(laptop);

		expect(tablet.ui.previews).toEqual([
			{ toDownload: ["one.md", "two.md"], toUpload: ["four.md", "three.md"], identical: [], differing: [] },
			{ toDownload: ["two.md"], toUpload: [], identical: ["four.md", "one.md", "three.md"], differing: [] },
		]);
		expect(await underWay()).toBeNull();
		expect(await vaultContents(tablet)).toEqual(mirrorContents(remote));
		expect(await vaultContents(laptop)).toEqual(mirrorContents(remote));
	});
});
