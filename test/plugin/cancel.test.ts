// @vitest-environment jsdom
// Cancelling a sync through the whole plugin (kravlab/seamsync#29): the
// user's way out of an upload that gets no answer, what the Sync window, the
// settings tab and the commands offer meanwhile, and the Request timeout,
// which ends such a sync on its own. Only `setTimeout` is faked: no test
// waits in real time for the Cancel wait or the Request timeout.
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { selectStrings } from "../../src/ui/i18n/strings";
import { lastSyncWindow, remoteText, tabLines, useDevices, type PluginDevice } from "../support/plugin-devices";
import { holdUpload } from "../support/plugin-held-upload";
import { PLUGIN_WAIT, buttonIn, fieldIn, typeInto } from "../support/plugin-run";
import { DEVICE_TEST_TIMEOUT_MS } from "../support/timeouts";

const strings = selectStrings("en");

const newDevices = useDevices();

// Registered after `useDevices`, so it runs before the devices unload, which waits in real time.
afterEach(() => {
	vi.useRealTimers();
});

/** The buttons under `selector` on `device`, from the left: each one's text and whether it is disabled. */
function buttonsUnder(device: PluginDevice, selector: string): [string, boolean][] {
	return [...device.root.querySelectorAll<HTMLButtonElement>(`${selector} button`)].map((button) => [
		button.textContent,
		button.disabled,
	]);
}

/** The settings row of `device`'s tab named `name`; fails when there is none. */
function settingsRow(device: PluginDevice, name: string): Element {
	const found = [...device.root.querySelectorAll(".setting-item")].find(
		(row) => row.querySelector(".setting-item-name")?.textContent === name,
	);
	if (found === undefined) throw new Error(`no settings row ${name}`);
	return found;
}

/** The buttons of the settings tab's Sync now row, as `buttonsUnder` gives them. */
function rowButtons(device: PluginDevice): [string, boolean][] {
	return [...settingsRow(device, strings.syncNow).querySelectorAll("button")].map((button) => [button.textContent, button.disabled]);
}

/** Which of the commands that start or cancel a sync `device` offers now. */
function offered(device: PluginDevice): string[] {
	return device.plugin.commands
		.filter(({ id }) => ["sync-now", "full-reconcile", "cancel-sync"].includes(id))
		.filter(({ checkCallback }) => checkCallback?.(true) !== false)
		.map(({ id }) => id);
}

/**
 * A laptop synced with one note, its settings tab shown with `value` typed
 * into the setting named `setting`; then it adds `a.md`, whose upload gets
 * no answer, and, with the timers faked from here on, asks for a sync and
 * waits until that upload is sent.
 */
async function syncingIntoSilence(setting: string, value: string) {
	const { dropbox, devices } = newDevices();
	const account = dropbox.addAccount("account-1");
	const laptop = await devices.start("Laptop vault", { files: { "note.md": "hello" } });
	await devices.connect(laptop, account);
	await devices.startFirstSync(laptop);
	const tab = laptop.plugin.settingTabs[0];
	if (tab === undefined) throw new Error("no settings tab");
	tab.open();
	await vi.waitFor(() => fieldIn(laptop.root, setting), PLUGIN_WAIT);
	typeInto(fieldIn(laptop.root, setting), value);
	const upload = holdUpload(dropbox, "a.md");
	vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
	await laptop.app.vault.createBinary("a.md", new TextEncoder().encode("new on the laptop").buffer);
	laptop.runCommand("sync-now");
	await vi.waitFor(() => expect(upload.sent()).toBe(true), PLUGIN_WAIT);
	return { account, laptop, upload };
}

describe("cancelling a sync", { timeout: DEVICE_TEST_TIMEOUT_MS }, () => {
	it("gets the user out of an upload without an answer, and Sync now then finishes the work", async () => {
		const { account, laptop, upload } = await syncingIntoSilence(strings.settingsCancelWait, "1");
		const running: [string, boolean][] = [
			[strings.cancelSync, false],
			[strings.syncNow, true],
		];
		const name = fieldIn(laptop.root, strings.deviceName);
		typeInto(name, "Desk");
		name.focus();
		laptop.runCommand("open-sync-window");
		const header = ".seamsync-sync-window .seamsync-sync-header";
		expect(buttonsUnder(laptop, header)).toEqual(running);
		expect(rowButtons(laptop)).toEqual(running);
		expect(offered(laptop)).toEqual(["cancel-sync"]);

		buttonIn(lastSyncWindow(laptop), strings.cancelSync).click();

		expect(laptop.status()).toContain(strings.statusCancelling);
		const cancelling: [string, boolean][] = [
			[strings.cancelSync, true],
			[strings.syncNow, true],
		];
		expect(buttonsUnder(laptop, header)).toEqual(cancelling);
		expect(rowButtons(laptop)).toEqual(cancelling);
		expect(offered(laptop)).toEqual([]);

		await vi.advanceTimersByTimeAsync(1_000);

		await vi.waitFor(() => expect(laptop.status()).toContain(strings.statusSyncCancelled), PLUGIN_WAIT);
		expect(buttonsUnder(laptop, header)).toEqual([[strings.syncNow, false]]);
		expect(rowButtons(laptop)).toEqual([[strings.syncNow, false]]);
		expect(offered(laptop)).toEqual(["sync-now", "full-reconcile"]);
		expect(fieldIn(laptop.root, strings.deviceName)).toBe(name);
		expect(name.value).toBe("Desk");
		expect(document.activeElement).toBe(name);
		upload.lose();
		expect(remoteText(account, "Laptop vault", "a.md")).toBeNull();
		laptop.runCommand("show-activity");
		expect(tabLines(laptop).slice(0, 2)).toEqual([
			expect.stringContaining(strings.statusSyncCancelled),
			expect.stringContaining(strings.statusCancelling),
		]);

		buttonIn(lastSyncWindow(laptop), strings.syncNow).click();

		await vi.waitFor(() => expect(remoteText(account, "Laptop vault", "a.md")).toBe("new on the laptop"), PLUGIN_WAIT);
		await vi.waitFor(() => expect(laptop.status()).toContain(strings.statusSynced), PLUGIN_WAIT);
	});

	it("goes Offline after the Request timeout set in the settings, with no cancel pause", async () => {
		const { laptop, upload } = await syncingIntoSilence(strings.settingsRequestTimeout, "1");

		await vi.advanceTimersByTimeAsync(60_000);

		await vi.waitFor(() => expect(laptop.status()).toContain(strings.statusOffline), PLUGIN_WAIT);
		expect(offered(laptop)).toEqual(["sync-now", "full-reconcile"]);
		expect(rowButtons(laptop)).toEqual([[strings.syncNow, false]]);
		upload.lose();
	});
});
