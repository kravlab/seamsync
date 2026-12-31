// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { ObsidianWaitsStore } from "../../src/obsidian/waits-store";
import { selectStrings } from "../../src/ui/i18n/strings";
import { FakeApp } from "../fakes/obsidian-app";
import { connectedTab, row, type } from "../support/settings-tab";

const strings = selectStrings("en");

afterEach(() => document.body.replaceChildren());

describe("the settings tab's sync waits", () => {
	it("stores a typed Cancel wait and Request timeout", async () => {
		const app = new FakeApp();
		await connectedTab({}, undefined, undefined, undefined, app);

		type(strings.settingsCancelWait, "30");
		type(strings.settingsRequestTimeout, "5");

		expect(new ObsidianWaitsStore(app as never).load()).toEqual({
			cancelWait: { seconds: 30, ms: 30_000 },
			requestTimeout: { minutes: 5, ms: 300_000 },
		});
	});

	it("refuses a value the setting does not take, says why and keeps the stored one", async () => {
		const app = new FakeApp();
		await connectedTab({}, undefined, undefined, undefined, app);
		type(strings.settingsCancelWait, "30");
		type(strings.settingsRequestTimeout, "5");

		type(strings.settingsCancelWait, "601");
		type(strings.settingsRequestTimeout, "0");

		expect(row(strings.settingsCancelWait).textContent).toContain(strings.settingsCancelWaitInvalid);
		expect(row(strings.settingsRequestTimeout).textContent).toContain(strings.settingsRequestTimeoutInvalid);
		expect(new ObsidianWaitsStore(app as never).load()).toEqual({
			cancelWait: { seconds: 30, ms: 30_000 },
			requestTimeout: { minutes: 5, ms: 300_000 },
		});
	});
});
