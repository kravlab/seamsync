// The ribbon menu entry on the desktop, in Obsidian's mobile emulation as a
// phone: a real Obsidian builds the menu from its own records, never from the
// icon's element, so only here is it seen that the plugin updates them, in the
// menu and as the navigation bar's quick action. The run has no network, and
// the Connection stored has no login, so nothing leaves the machine.
import { expect, it } from "vitest";
import { useDesktopObsidian } from "../support/desktop-obsidian";
import { PAGE_HELPERS } from "../support/page";

const obsidian = useDesktopObsidian("ribbon-status", { phone: true });

/** The eval body that does the whole scenario and returns what the bar and the menu show. */
const scenario = `
	${PAGE_HELPERS}
	const entry = app.workspace.leftRibbon.items.find((item) => item.id.startsWith("seamsync:"));
	const barIcon = () => activeDocument.querySelector(".mobile-navbar-action-menu .clickable-icon svg");

	// Picked as the quick action before the state changes, so the bar changes only if the plugin has it drawn again.
	app.vault.setConfig("mobileQuickRibbonItem", entry.id);
	app.saveLocalStorage("seamsync-connection", {
		formatVersion: 1,
		connection: { accountId: "a", remoteRoot: "/r", device: { id: "d", name: "Phone" } },
	});
	app.commands.executeCommandById("seamsync:sync-now");
	await until(() => barIcon()?.classList.contains("lucide-log-in"), 5000, "the quick action's icon to ask for a login");

	// Without a quick action, the bar's button opens the menu.
	app.vault.setConfig("mobileQuickRibbonItem", "");
	activeDocument.querySelector(".mobile-navbar-action-menu .clickable-icon").click();
	const menu = await until(() => activeDocument.querySelector(".menu"), 5000, "the mobile menu");
	const titles = [...menu.querySelectorAll(".menu-item-title")].map((title) => title.textContent);
	menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
	return titles;`;

it("shows the plugin's state on the phone's quick action and in its menu", async () => {
	const titles = await obsidian().eval(scenario);

	expect(titles).not.toContain("Not connected");
	expect(titles).toContain("Seamsync: Reconnect needed");
});
