// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { selectStrings } from "../../src/ui/i18n/strings";
import { SyncWindow, type SyncWindowActions } from "../../src/ui/sync-window";
import { FakeApp } from "../fakes/obsidian-app";
import { FakeShownSync } from "../support/plugin-shown-sync";
import { buttonIn } from "../support/plugin-run";

const strings = selectStrings("en");

afterEach(() => document.body.replaceChildren());

/** The open Sync window over a source the test moves, with actions that only record. */
function openWindow() {
	const source = new FakeShownSync();
	const actions = {
		syncNow: vi.fn(),
		cancel: vi.fn(),
		connect: vi.fn(),
		openFile: vi.fn(),
		restore: vi.fn(),
		copyBugReport: vi.fn(),
		showOnboarding: vi.fn(),
	} satisfies SyncWindowActions;
	new SyncWindow(new FakeApp() as never, strings, source, actions, "conflicts").open();
	return { source, actions };
}

/** The header's buttons, from the left: each one's text and whether it is disabled. */
function headerButtons(): [string, boolean][] {
	return [...document.querySelectorAll<HTMLButtonElement>(".seamsync-sync-header button")].map((button) => [
		button.textContent,
		button.disabled,
	]);
}

describe("the Sync window's header while a sync runs", () => {
	it("shows Cancel left of a disabled Sync now, and cancels on a click", () => {
		const { source, actions } = openWindow();

		source.show({ state: "syncing" });

		expect(headerButtons()).toEqual([
			[strings.cancelSync, false],
			[strings.syncNow, true],
		]);
		buttonIn(document, strings.cancelSync).click();
		expect(actions.cancel).toHaveBeenCalledOnce();
		expect(actions.syncNow).not.toHaveBeenCalled();
	});

	it("disables both buttons while the sync is being cancelled", () => {
		const { source } = openWindow();
		source.show({ state: "syncing" });

		source.show({ state: "cancelling" });

		expect(headerButtons()).toEqual([
			[strings.cancelSync, true],
			[strings.syncNow, true],
		]);
	});

	it("drops Cancel once the sync ended, and Sync now, the same button, works again", () => {
		const { source, actions } = openWindow();
		const syncNow = buttonIn(document, strings.syncNow);
		source.show({ state: "syncing" });

		source.show({ state: "syncCancelled" });

		expect(headerButtons()).toEqual([[strings.syncNow, false]]);
		expect(buttonIn(document, strings.syncNow)).toBe(syncNow);
		syncNow.click();
		expect(actions.syncNow).toHaveBeenCalledOnce();
	});
});
