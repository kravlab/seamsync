// @vitest-environment jsdom
// The phone's ribbon menu through the whole plugin: Obsidian builds it from
// its own records, not from the ribbon icon's element, so the plugin's entry
// there, and the navigation bar's quick action, follow the state too.
import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { addMobileNavbar, ribbonOf } from "../fakes/fake-ribbon";
import { useDevices } from "../support/plugin-devices";
import { DEVICE_TEST_TIMEOUT_MS } from "../support/timeouts";

const newDevices = useDevices();

describe("the phone's ribbon menu", { timeout: DEVICE_TEST_TIMEOUT_MS }, () => {
	it("shows the state on the plugin's entry", async () => {
		const { dropbox, devices } = newDevices();
		const account = dropbox.addAccount("account-1");
		const phone = await devices.start("Phone vault", { phone: true, files: { "note.md": "hello" } });

		expect(ribbonOf(phone.app).menu()).toEqual([{ title: "Seamsync: Not connected", icon: "cloud-off" }]);
		await devices.connect(phone, account);
		await devices.startFirstSync(phone);

		expect(ribbonOf(phone.app).menu()).toEqual([{ title: "Seamsync: Synced", icon: "cloud" }]);
	});

	it("shows the state on the navigation bar, when the entry is its quick action", async () => {
		const { dropbox, devices } = newDevices();
		const account = dropbox.addAccount("account-1");
		const phone = await devices.start("Phone vault", { phone: true, files: { "note.md": "hello" } });
		const mobileNavbar = addMobileNavbar(phone.app);

		await devices.connect(phone, account);
		await devices.startFirstSync(phone);

		expect(mobileNavbar.drawnIcon).toBe("cloud");
	});

	it("leaves the entry with the plugin's name and the neutral icon once the plugin unloads", async () => {
		const { dropbox, devices } = newDevices();
		const account = dropbox.addAccount("account-1");
		const phone = await devices.start("Phone vault", { phone: true, files: { "note.md": "hello" } });
		await devices.connect(phone, account);
		await devices.startFirstSync(phone);

		phone.plugin.unload();

		expect(ribbonOf(phone.app).menu()).toEqual([{ title: "Seamsync", icon: "folder-sync" }]);
	});
});
