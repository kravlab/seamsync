import { describe, expect, it } from "vitest";
import { REMOTE_CONFIGURATION_FOLDER } from "../../src/engine/configuration";
import { createSyncEngine } from "../../src/engine/engine";
import { DEFAULT_REMOTE_SETTINGS, type RemoteSettings } from "../../src/engine/remote-metadata";
import type { SyncEngine } from "../../src/engine/sync-engine";
import type { TestDevice } from "../fakes/test-device";
import { bytes } from "../support/bytes";
import { flushed, forgetStatuses, holdStep, mirrorContents, states, syncedPairWith } from "../support/cancel";
import { ALL_CATEGORIES, localConfig, writeConfig } from "../support/configuration";
import { syncNow, withStartedEngine } from "../support/sync";

/** The shared settings as a user changed them. */
const CHANGED: RemoteSettings = { ...DEFAULT_REMOTE_SETTINGS, ignoreList: ["Archive/"] };

/** Cancels a sync of `device` by `engine` before it lists anything, and forgets what it showed. */
async function pauseBy(engine: SyncEngine, device: TestDevice): Promise<void> {
	device.crash.atStep("list", "before", () => Promise.resolve(engine.cancel()));
	await engine.sync();
	expect(device.ui.lastStatus).toEqual({ state: "syncCancelled" });
	forgetStatuses(device);
}

describe("the pause of a cancelled sync", () => {
	it("is not lifted by polling, an edit, or Obsidian becoming visible or going online", async () => {
		const { remote, laptop } = await syncedPairWith([]);
		await withStartedEngine(laptop, async (engine) => {
			await pauseBy(engine, laptop);

			await laptop.vault.write("a.md", bytes("a"));
			laptop.scheduler.advance(laptop.schedule.editPause.ms);
			await flushed();
			laptop.scheduler.advance(laptop.schedule.pollInterval.ms);
			await flushed();
			// Becoming visible and going online ask for this sync.
			await engine.sync("automatic");

			expect(new Set(states(laptop))).toEqual(new Set(["syncCancelled"]));
			expect(mirrorContents(remote)).toEqual({});
		});
	});

	it.each<{ what: string; ask: (engine: SyncEngine) => Promise<void> }>([
		{ what: "Sync now", ask: (engine) => engine.sync() },
		{ what: "Full reconcile", ask: (engine) => engine.reconcile() },
		{ what: "Apply to all devices", ask: (engine) => engine.changeSettings(DEFAULT_REMOTE_SETTINGS, CHANGED) },
		{ what: "Restore local", ask: (engine) => engine.restoreConfiguration("kept-1") },
	])("is lifted by $what", async ({ ask }) => {
		const { remote, laptop } = await syncedPairWith([]);
		await laptop.vault.write("a.md", bytes("a"));
		const engine = createSyncEngine(laptop.ports);
		await pauseBy(engine, laptop);

		await ask(engine);

		expect(states(laptop)).toEqual(["syncing", "synced"]);
		expect(mirrorContents(remote)).toEqual({ "a.md": "a" });
	});

	it("ends with a restart of Obsidian", async () => {
		const { laptop } = await syncedPairWith([]);
		await pauseBy(createSyncEngine(laptop.ports), laptop);

		await withStartedEngine(laptop, () => Promise.resolve());

		expect(laptop.ui.lastStatus).toEqual({ state: "synced" });
	});
});

describe("what the user asks for while a sync is being cancelled", () => {
	/** What a user chose on a device that then paused, and how to tell that a sync carried it out. */
	interface Choice {
		readonly what: string;
		/** Makes the choice as the UI does. */
		readonly choose: (engine: SyncEngine, device: TestDevice) => Promise<void>;
		/** Whether a sync brought the choice about, seen from the files on the Remote and from the device. */
		readonly carriedOut: (remoteFiles: Record<string, string | null>, device: TestDevice) => boolean;
	}

	const CHOICES: readonly Choice[] = [
		{
			what: "a settings change",
			choose: (engine) => engine.changeSettings(DEFAULT_REMOTE_SETTINGS, CHANGED),
			carriedOut: (_files, { deviceStore }) => deviceStore.knownSettings?.ignoreList.includes("Archive/") === true,
		},
		{
			what: "a restore",
			choose: (engine) => engine.restoreConfiguration("kept-1"),
			carriedOut: (files) => files[`${REMOTE_CONFIGURATION_FOLDER}/app.json`] === "mine",
		},
		{
			what: "a category turned on",
			choose: (engine, device) => {
				device.configurationCategories = ALL_CATEGORIES;
				return engine.sync();
			},
			carriedOut: (files) => files[`${REMOTE_CONFIGURATION_FOLDER}/app.json`] !== undefined,
		},
	];

	/** A laptop with a kept version of a configuration file, whose sync uploads two files. */
	async function deviceToChooseOn(what: string) {
		const { remote, laptop } = await syncedPairWith([]);
		if (what === "a restore") laptop.configurationCategories = ALL_CATEGORIES;
		await writeConfig(laptop, "app.json", "theirs");
		await laptop.configurationConflicts.keep(localConfig(laptop, "app.json"), bytes("mine"), 0);
		await syncNow(laptop);
		forgetStatuses(laptop);
		await laptop.vault.write("a.md", bytes("a"));
		await laptop.vault.write("b.md", bytes("b"));
		return { remote, laptop, engine: createSyncEngine(laptop.ports) };
	}

	it.each(CHOICES.flatMap((choice) => [true, false].map((before) => ({ ...choice, before, when: before ? "before" : "after" }))))(
		"keeps $what made $when the cancel for the next sync the user starts, and pauses all the same",
		async ({ what, choose, carriedOut, before }) => {
			const { remote, laptop, engine } = await deviceToChooseOn(what);
			const upload = holdStep(laptop, "write");
			const cancelled = engine.sync();
			await upload.reached;

			if (!before) engine.cancel();
			const chosen = choose(engine, laptop);
			await flushed();
			if (before) engine.cancel();
			upload.release();
			await Promise.all([cancelled, chosen]);

			expect(states(laptop)).toEqual(["syncing", "cancelling", "syncCancelled"]);
			expect(mirrorContents(remote)["b.md"]).toBeUndefined();
			expect(carriedOut(mirrorContents(remote), laptop)).toBe(false);

			await engine.sync();
			expect(states(laptop).slice(3)).toEqual(["syncing", "synced"]);
			expect(carriedOut(mirrorContents(remote), laptop)).toBe(true);
		},
	);

	it.each(["before", "after"])("does not lift the pause by a settings change made %s the cancel and stored after it", async (when) => {
		const { laptop } = await syncedPairWith([]);
		await laptop.vault.write("a.md", bytes("a"));
		const engine = createSyncEngine(laptop.ports);
		const upload = holdStep(laptop, "write");
		const cancelled = engine.sync();
		await upload.reached;
		const storing = holdStep(laptop, "save settings change");

		if (when === "after") engine.cancel();
		const chosen = engine.changeSettings(DEFAULT_REMOTE_SETTINGS, CHANGED);
		await storing.reached;
		engine.cancel();
		upload.release();
		await cancelled;
		storing.release();
		await chosen;

		expect(states(laptop)).toEqual(["syncing", "cancelling", "syncCancelled"]);
		expect(laptop.deviceStore.settingsChange?.wanted).toEqual(CHANGED);
	});
});
