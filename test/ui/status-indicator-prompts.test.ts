// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_REMOTE_SETTINGS } from "../../src/engine/remote-metadata";
import { selectStrings } from "../../src/ui/i18n/strings";
import { StatusIndicator } from "../../src/ui/status-indicator";
import { Plugin } from "../fakes/obsidian";

const strings = selectStrings("en");

afterEach(() => {
	document.body.replaceChildren();
});

/** A status indicator of a plugin just loaded. */
function indicator(): StatusIndicator {
	const plugin = new Plugin({}, { id: "seamsync", name: "Seamsync", version: "1.0.0" } as never);
	return new StatusIndicator(
		plugin as never,
		strings,
		() => {},
		() => {},
	);
}

/** Every button shown, by its text. */
function buttons(): (string | null)[] {
	return [...document.body.querySelectorAll("button")].map((button) => button.textContent);
}

/** Lets a prompt that can open now do so. */
const opened = (): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, 0));

/** Each prompt of a sync, asked through the indicator. */
const PROMPTS: readonly { what: string; ask: (ui: StatusIndicator, closed: AbortSignal) => Promise<unknown> }[] = [
	{
		what: "the Deletion guard's prompt",
		ask: (ui, closed) => ui.askDeletions({ reason: "threshold", toRemote: ["a.md"], toVault: [] }, closed),
	},
	{
		what: "the First sync preview",
		ask: (ui, closed) => ui.askFirstSync({ toDownload: ["a.md"], toUpload: [], identical: [], differing: [] }, closed),
	},
	{
		what: "the settings collision prompt",
		ask: (ui, closed) =>
			ui.askSettingsCollision({ collisions: ["ignoreList"], mine: DEFAULT_REMOTE_SETTINGS, remote: DEFAULT_REMOTE_SETTINGS }, closed),
	},
];

describe("a prompt of a sync that is cancelled", () => {
	it.each(PROMPTS)("closes $what without an answer", async ({ ask }) => {
		const cancel = new AbortController();
		const answer = ask(indicator(), cancel.signal);
		await opened();
		expect(buttons()).not.toEqual([]);

		cancel.abort();

		expect(await answer).toBeNull();
		expect(buttons()).toEqual([]);
	});

	it.each(PROMPTS)("never opens $what once cancelled", async ({ ask }) => {
		const cancel = new AbortController();
		cancel.abort();

		expect(await ask(indicator(), cancel.signal)).toBeNull();

		expect(buttons()).toEqual([]);
	});

	it("never opens a First sync preview that waited for the onboarding", async () => {
		const ui = indicator();
		const cancel = new AbortController();
		const onboarding = ui.showOnboarding();
		const answer = ui.askFirstSync({ toDownload: ["a.md"], toUpload: [], identical: [], differing: [] }, cancel.signal);
		await opened();
		expect(buttons()).toEqual([strings.onboardingDone]);

		cancel.abort();
		document.body.querySelector("button")?.click();
		await onboarding;

		expect(await answer).toBeNull();
		await opened();
		expect(buttons()).toEqual([]);
	});
});
