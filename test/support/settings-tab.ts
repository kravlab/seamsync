/** The settings tab as its tests build it, and the ways they find and fill its rows. */
import type { ConnectionService } from "../../src/engine/connection";
import { DEFAULT_REMOTE_SETTINGS, type RemoteSettings } from "../../src/engine/remote-metadata";
import { ObsidianConfigurationCategoriesStore } from "../../src/obsidian/configuration-categories-store";
import { ObsidianDeletionGuardStore } from "../../src/obsidian/deletion-guard-store";
import { ObsidianRequestLimitStore } from "../../src/obsidian/request-limit-store";
import { ObsidianScheduleStore } from "../../src/obsidian/schedule-store";
import { ObsidianWaitsStore } from "../../src/obsidian/waits-store";
import { selectStrings } from "../../src/ui/i18n/strings";
import { createKeyboardBar, type KeyboardBar } from "../../src/ui/keyboard-bar";
import { SeamsyncSettingTab } from "../../src/ui/settings-tab";
import type { SyncNowActions } from "../../src/ui/sync-now-row";
import { Plugin } from "../fakes/obsidian";
import { FakeApp } from "../fakes/obsidian-app";
import { FakeShownSync } from "./plugin-shown-sync";

const strings = selectStrings("en");

/**
 * The settings tab of a connected device named "Laptop", that knows the
 * default shared settings, not yet drawn nor read; the connection service
 * answers as `overrides` say, Apply calls `changeSettings` and Help
 * `openHelp`, and the tab holds `keyboardBar`, by default one whose switch
 * does nothing. The tab keeps this device's settings in `app`, and its Sync
 * now row follows and calls `sync`, by default a source no sync moves and
 * actions that do nothing.
 */
export function builtTab(
	overrides: Partial<ConnectionService> = {},
	changeSettings: (base: RemoteSettings, wanted: RemoteSettings) => Promise<void> = () => Promise.resolve(),
	openHelp: () => void = () => undefined,
	keyboardBar: KeyboardBar = createKeyboardBar({ setVisible: () => Promise.resolve() }),
	app: FakeApp = new FakeApp(),
	sync: SyncNowActions = { source: new FakeShownSync(), syncNow: () => undefined, cancel: () => undefined },
): SeamsyncSettingTab {
	const service: ConnectionService = {
		showStatus: () => Promise.resolve(),
		currentDevice: () => Promise.resolve({ id: "laptop-id", name: "Laptop" }),
		startAuthorization: () => Promise.reject(new Error("unused")),
		disconnect: () => Promise.resolve({ kind: "disconnected" }),
		renameDevice: () => Promise.resolve({ kind: "renamed" }),
		otherDevices: () => Promise.resolve([]),
		forgetDevice: () => Promise.resolve({ kind: "forgotten" }),
		sharedSettings: () => Promise.resolve(DEFAULT_REMOTE_SETTINGS),
		...overrides,
	};
	return new SeamsyncSettingTab(
		app as never,
		new Plugin(app, { id: "seamsync", version: "0.1.0" }) as never,
		service,
		strings,
		() => undefined,
		sync,
		changeSettings,
		openHelp,
		{
			requestLimit: new ObsidianRequestLimitStore(app as never),
			schedule: new ObsidianScheduleStore(app as never),
			waits: new ObsidianWaitsStore(app as never),
			deletionGuard: new ObsidianDeletionGuardStore(app as never),
		},
		new ObsidianConfigurationCategoriesStore(app as never),
		keyboardBar,
	);
}

/** The settings tab of `builtTab`, read and drawn into the document. */
export async function connectedTab(
	overrides: Partial<ConnectionService> = {},
	changeSettings: (base: RemoteSettings, wanted: RemoteSettings) => Promise<void> = () => Promise.resolve(),
	openHelp: () => void = () => undefined,
	keyboardBar?: KeyboardBar,
	app?: FakeApp,
): Promise<SeamsyncSettingTab> {
	const tab = builtTab(overrides, changeSettings, openHelp, keyboardBar, app);
	await tab.reload();
	document.body.appendChild(tab.containerEl);
	return tab;
}

/** The settings row named `name`; fails when there is none. */
export function row(name: string): HTMLElement {
	const found = [...document.querySelectorAll<HTMLElement>(".setting-item")].find(
		(candidate) => candidate.querySelector(".setting-item-name")?.textContent === name,
	);
	if (found === undefined) throw new Error(`no row ${name}`);
	return found;
}

/** Types `value` into the field of the row named `name`, as the user would. */
export function type(name: string, value: string): void {
	const field = row(name).querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input, textarea, select");
	if (field === null) throw new Error(`no field in ${name}`);
	field.value = value;
	field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? "change" : "input"));
}

/** Lets what a shown tab started asynchronously (the read `display` ends with) finish, so nothing leaks into the next test. */
export function settle(): Promise<void> {
	return new Promise((resolve) => window.setTimeout(resolve, 0));
}
