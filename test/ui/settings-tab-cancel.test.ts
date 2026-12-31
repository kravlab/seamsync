// @vitest-environment jsdom
// The settings tab's Sync now row on both of the tab's drawing paths:
// `display` before Obsidian 1.13, the definitions from 1.13 on.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { selectStrings } from "../../src/ui/i18n/strings";
import { Setting, openSettingTab, playApiVersion } from "../fakes/obsidian";
import { FakeShownSync } from "../support/plugin-shown-sync";
import { builtTab, row } from "../support/settings-tab";

const strings = selectStrings("en");

afterEach(() => document.body.replaceChildren());

/** Lets what a shown tab started asynchronously (the read `display` ends with) finish. */
function settle(): Promise<void> {
	return new Promise((resolve) => window.setTimeout(resolve, 0));
}

/** The settings tab of a connected device, read and shown, over a source the test moves. */
async function shownTab() {
	const source = new FakeShownSync();
	const actions = { source, syncNow: vi.fn(), cancel: vi.fn() };
	const tab = builtTab({}, undefined, undefined, undefined, undefined, actions);
	await tab.reload();
	document.body.appendChild(tab.containerEl);
	openSettingTab(tab);
	await settle();
	return { tab, source, actions };
}

/** The buttons of the Sync now row, from the left: each one's text and whether it is disabled. */
function rowButtons(): [string, boolean][] {
	return [...row(strings.syncNow).querySelectorAll("button")].map((button) => [button.textContent, button.disabled]);
}

/** Clicks the Sync now row's button with the text `text`; fails when there is none. */
function pressInRow(text: string): void {
	const found = [...row(strings.syncNow).querySelectorAll("button")].find((button) => button.textContent === text);
	if (found === undefined) throw new Error(`no button ${text}`);
	found.click();
}

describe.each(["1.12.7", "1.13.0"])("the settings tab's Sync now row on Obsidian %s", (version) => {
	beforeEach(() => playApiVersion(version));

	it("shows Cancel left of a disabled Sync now while a sync runs, and each button does its own", async () => {
		const { source, actions } = await shownTab();
		expect(rowButtons()).toEqual([[strings.syncNow, false]]);
		pressInRow(strings.syncNow);
		expect(actions.syncNow).toHaveBeenCalledOnce();

		source.show({ state: "syncing" });

		expect(rowButtons()).toEqual([
			[strings.cancelSync, false],
			[strings.syncNow, true],
		]);
		pressInRow(strings.cancelSync);
		expect(actions.cancel).toHaveBeenCalledOnce();
		expect(actions.syncNow).toHaveBeenCalledOnce();
	});

	it("follows the status in place: a field of the tab keeps its typed text and focus", async () => {
		const { source } = await shownTab();
		const field = row(strings.deviceName).querySelector("input");
		if (field === null) throw new Error("no device name field");
		field.value = "Desk";
		field.focus();
		const syncRow = row(strings.syncNow);

		source.show({ state: "syncing" });
		source.show({ state: "cancelling" });
		expect(rowButtons()).toEqual([
			[strings.cancelSync, true],
			[strings.syncNow, true],
		]);
		source.show({ state: "syncCancelled" });

		expect(rowButtons()).toEqual([[strings.syncNow, false]]);
		expect(row(strings.syncNow)).toBe(syncRow);
		expect(row(strings.deviceName).querySelector("input")).toBe(field);
		expect(field.value).toBe("Desk");
		expect(document.activeElement).toBe(field);
	});

	it("shows a sync already running when it is shown", async () => {
		const source = new FakeShownSync();
		source.show({ state: "syncing" });
		const tab = builtTab({}, undefined, undefined, undefined, undefined, { source, syncNow: vi.fn(), cancel: vi.fn() });
		await tab.reload();
		document.body.appendChild(tab.containerEl);

		openSettingTab(tab);
		await settle();

		expect(rowButtons()).toEqual([
			[strings.cancelSync, false],
			[strings.syncNow, true],
		]);
	});

	it("follows with one listener however often the tab is drawn, and with none once it is hidden", async () => {
		const { tab, source } = await shownTab();

		await tab.reload();
		await tab.reload();
		expect(source.listening).toBe(1);
		tab.hide();

		expect(source.listening).toBe(0);
	});
});

describe("the Sync now row's cleanup, which Obsidian 1.13 runs before tearing the row down", () => {
	it("stops following the status for that row only", async () => {
		playApiVersion("1.13.0");
		const source = new FakeShownSync();
		const tab = builtTab({}, undefined, undefined, undefined, undefined, { source, syncNow: vi.fn(), cancel: vi.fn() });
		await tab.reload();
		const definition = tab.getSettingDefinitions().find((item) => "name" in item && item.name === strings.syncNow);
		if (definition === undefined || !("render" in definition) || definition.render === undefined) {
			throw new Error("no Sync now row drawn by render");
		}
		const render = definition.render;
		/** Draws the row as Obsidian does, and returns its element and its cleanup. */
		const draw = () => {
			const setting = new Setting(document.body.createDiv());
			const cleanup = render(setting as never, undefined as never);
			if (typeof cleanup !== "function") throw new Error("the row gave no cleanup");
			return { element: setting.settingEl, cleanup };
		};
		// Obsidian may draw the new row before it tears the old one down.
		const old = draw();
		const drawn = draw();

		old.cleanup();
		source.show({ state: "syncing" });

		expect(source.listening).toBe(1);
		expect(drawn.element.querySelectorAll("button")).toHaveLength(2);
		expect(old.element.querySelectorAll("button")).toHaveLength(1);
		drawn.cleanup();
		expect(source.listening).toBe(0);
	});
});
