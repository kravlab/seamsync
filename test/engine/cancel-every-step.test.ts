import { describe, expect, it } from "vitest";
import { REMOTE_CONFIGURATION_FOLDER } from "../../src/engine/configuration";
import { createSyncEngine } from "../../src/engine/engine";
import type { SyncEngine } from "../../src/engine/sync-engine";
import { ProviderError } from "../../src/engine/provider";
import type { TestDevice } from "../fakes/test-device";
import { bytes } from "../support/bytes";
import { flushed, holdStep, mirrorContents, states, syncedPairWith, vaultContents, type Pair } from "../support/cancel";
import { ALL_CATEGORIES, localConfig, writeConfig } from "../support/configuration";
import { syncNow, writeVaultFile } from "../support/sync";
import { EXHAUSTIVE_TEST_TIMEOUT_MS } from "../support/timeouts";

/** The steps no sync of the scenario reaches, so a loop over them ends. */
const MOST_STEPS = 200;

/** What a sync of the scenario leaves on both sides, the configuration folder left out. */
const EXPECTED = {
	"keep-1.md": "keep-1.md",
	"keep-2.md": "keep-2.md",
	"keep-3.md": "keep-3.md",
	"keep-4.md": "keep-4.md",
	"edited-there.md": "edited on laptop",
	"edited-both.md": "from phone\nmiddle\nfrom laptop",
	"moved-here.md": "renamed-here.md",
	"moved-there.md": "renamed-there.md",
	"new-there.md": "new on laptop",
	folder: null,
	"folder/new-here.md": "new on phone",
};

/**
 * A phone whose next sync uploads, downloads, merges, deletes and renames
 * on both sides, and restores the kept version `id` of a configuration
 * file, when the user asks for it.
 */
async function scenario(): Promise<Pair & { readonly id: string }> {
	const names = ["edited-there.md", "deleted-here.md", "deleted-there.md", "renamed-here.md", "renamed-there.md"];
	const pair = await syncedPairWith(["keep-1.md", "keep-2.md", "keep-3.md", "keep-4.md", ...names], { changeFeed: true });
	const { laptop, phone } = pair;
	for (const device of [laptop, phone]) device.configurationCategories = ALL_CATEGORIES;
	await laptop.vault.write("edited-both.md", bytes("first\nmiddle\nlast"));
	await writeConfig(laptop, "app.json", `{ "from": "laptop" }`);
	await syncNow(laptop);
	await syncNow(phone);
	await laptop.vault.write("edited-there.md", bytes("edited on laptop"));
	await laptop.vault.write("edited-both.md", bytes("first\nmiddle\nfrom laptop"));
	await laptop.vault.trash("deleted-there.md");
	await laptop.vault.rename("renamed-there.md", "moved-there.md");
	await laptop.vault.write("new-there.md", bytes("new on laptop"));
	await syncNow(laptop);
	await phone.vault.write("edited-both.md", bytes("from phone\nmiddle\nlast"));
	await phone.vault.trash("deleted-here.md");
	await phone.vault.rename("renamed-here.md", "moved-here.md");
	await writeVaultFile(phone, "folder/new-here.md", "new on phone");
	const kept = await phone.configurationConflicts.keep(localConfig(phone, "app.json"), bytes(`{ "from": "phone" }`), 0);
	for (const list of [phone.ui.statuses, phone.ui.notices]) list.length = 0;
	// The sync that is cut is cut at its reads too.
	phone.crash.countReads();
	return { ...pair, id: kept.id };
}

/** Everything `device` keeps and showed, and what the Remote mirrors. */
async function everything({ remote, phone }: Pair): Promise<unknown> {
	const { deviceStore, ui } = phone;
	return {
		vault: await vaultContents(phone),
		remote: mirrorContents(remote),
		snapshot: new Map(deviceStore.snapshot),
		bases: [...deviceStore.bases.keys()],
		feed: deviceStore.remoteFeed,
		complete: deviceStore.snapshotComplete,
		connection: deviceStore.connection,
		kept: await phone.configurationConflicts.list(),
		shown: [ui.statuses, ui.notices, ui.skippedLists, ui.conflictLists].map((list) => list.length),
	};
}

/** Checks that both devices and the Remote hold the same, with nothing of the scenario lost; `at` names the case. */
async function expectAllSynced({ remote, laptop, phone }: Pair, at: string): Promise<void> {
	const onPhone = await vaultContents(phone);
	expect(await vaultContents(laptop), at).toEqual(onPhone);
	const mirrored = Object.entries(mirrorContents(remote)).map(([path, content]) => {
		const [top, ...inside] = path.split("/");
		return [top === REMOTE_CONFIGURATION_FOLDER ? [phone.vault.configDir, ...inside].join("/") : path, content];
	});
	expect(Object.fromEntries(mirrored), at).toEqual(onPhone);
	expect(onPhone, at).toMatchObject({ ...EXPECTED, [localConfig(phone, "app.json")]: `{ "from": "phone" }` });
	expect(Object.keys(onPhone), at).not.toEqual(expect.arrayContaining(["deleted-here.md"]));
	expect(Object.keys(onPhone), at).not.toEqual(expect.arrayContaining(["deleted-there.md"]));
	expect(phone.errors, at).toEqual([]);
}

/** Runs `cut` for every step of the scenario's sync, on a fresh one each, until it says the sync was over before the step. */
async function atEveryStep(cut: (pair: Pair, engine: SyncEngine, step: number, id: string) => Promise<boolean>): Promise<void> {
	let step = 1;
	for (; step <= MOST_STEPS; step += 1) {
		const pair = await scenario();
		const engine = createSyncEngine(pair.phone.ports);
		if (!(await cut(pair, engine, step, pair.id))) break;
		expect(states(pair.phone).slice(0, 3), `step ${step}`).toEqual(["syncing", "cancelling", "syncCancelled"]);

		await engine.sync();
		expect(pair.phone.ui.lastStatus, `step ${step}`).toEqual({ state: "synced" });
		await syncNow(pair.laptop);

		await expectAllSynced(pair, `step ${step}`);
	}
	// The scenario takes far more steps than a sync with nothing to do.
	expect(step).toBeGreaterThan(30);
	expect(step).toBeLessThan(MOST_STEPS);
}

/** Holds the `step`th step of `phone`'s sync from now, cancels the sync and lets the Cancel wait pass; undefined when the sync ended before. */
async function abandonAt(phone: TestDevice, engine: SyncEngine, step: number, when: "before" | "after", id: string) {
	const held = holdStep(phone, step, when);
	const synced = engine.restoreConfiguration(id);
	const reached = await Promise.race([held.reached.then(() => true), synced.then(() => false)]);
	if (!reached) return undefined;
	engine.cancel();
	phone.scheduler.advance(phone.cancelWait.ms);
	await synced;
	return held;
}

describe("a sync that uploads, downloads, merges, deletes, renames and restores", () => {
	it.each(["before", "after"] as const)(
		"cancelled %s any of its steps, leaves the rest to the next sync, with nothing lost",
		async (when) => {
			await atEveryStep(async ({ phone }, engine, step, id) => {
				phone.crash.atStep(step, when, () => Promise.resolve(engine.cancel()));
				await engine.restoreConfiguration(id);
				return states(phone).includes("cancelling");
			});
		},
		EXHAUSTIVE_TEST_TIMEOUT_MS,
	);

	it.each(["before", "after"] as const)(
		"abandoned at any of its steps, which hangs %s it took effect, leaves the rest to the next sync, with nothing lost",
		async (when) => {
			await atEveryStep(async ({ phone }, engine, step, id) => (await abandonAt(phone, engine, step, when, id)) !== undefined);
		},
		EXHAUSTIVE_TEST_TIMEOUT_MS,
	);

	it.each([
		["succeeds", "after", undefined],
		["fails as the provider does", "before", new ProviderError({ category: "auth" }, "late")],
		["fails otherwise", "before", new Error("late")],
	] as const)(
		"abandoned at any of its steps, which %s late, changes and shows nothing more",
		async (_how, when, failure) => {
			await atEveryStep(async (pair, engine, step, id) => {
				const held = await abandonAt(pair.phone, engine, step, when, id);
				if (held === undefined) return false;
				const before = await everything(pair);
				if (failure === undefined) held.release();
				else held.fail(failure);
				await flushed();
				expect(await everything(pair), `step ${step}`).toEqual(before);
				return true;
			});
		},
		EXHAUSTIVE_TEST_TIMEOUT_MS,
	);
});
