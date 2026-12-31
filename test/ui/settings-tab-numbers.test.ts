// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { ObsidianDeletionGuardStore } from "../../src/obsidian/deletion-guard-store";
import { ObsidianRequestLimitStore } from "../../src/obsidian/request-limit-store";
import { ObsidianScheduleStore } from "../../src/obsidian/schedule-store";
import { selectStrings } from "../../src/ui/i18n/strings";
import { FakeApp } from "../fakes/obsidian-app";
import { connectedTab, row, type } from "../support/settings-tab";

const strings = selectStrings("en");

afterEach(() => document.body.replaceChildren());

describe("the settings tab's other number settings", () => {
	it("stores each typed value, and keeps it and says why when the next one typed is not one", async () => {
		const app = new FakeApp();
		await connectedTab({}, undefined, undefined, undefined, app);
		const rows: [string, string, string][] = [
			[strings.settingsEditPause, "10", strings.settingsEditPauseInvalid],
			[strings.settingsPollInterval, "120", strings.settingsPollIntervalInvalid],
			[strings.settingsRequestLimit, "8", strings.settingsRequestLimitInvalid],
			[strings.settingsGuardFiles, "50", strings.settingsGuardFilesInvalid],
			[strings.settingsGuardPercent, "40", strings.settingsGuardPercentInvalid],
		];
		for (const [name, value] of rows) type(name, value);

		for (const [name] of rows) type(name, "none");

		for (const [name, , invalid] of rows) expect(row(name).textContent).toContain(invalid);
		expect(new ObsidianScheduleStore(app as never).load()).toMatchObject({
			editPause: { seconds: 10 },
			pollInterval: { seconds: 120 },
		});
		expect(new ObsidianRequestLimitStore(app as never).load().mebibytes).toBe(8);
		expect(new ObsidianDeletionGuardStore(app as never).load()).toEqual({ maxFiles: 50, maxPercent: 40 });
	});
});
