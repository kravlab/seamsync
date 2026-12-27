// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { updateRibbonMenuEntry } from "../../src/obsidian/ribbon-menu-entry";
import { selectStrings } from "../../src/ui/i18n/strings";
import { StatusIndicator } from "../../src/ui/status-indicator";
import { addMobileNavbar, ribbonOf } from "../fakes/fake-ribbon";
import { Platform, Plugin } from "../fakes/obsidian";

describe("updateRibbonMenuEntry", () => {
	it("gives the record of the element the new title and icon, and no other record", () => {
		const app = {};
		const element = {} as HTMLElement;
		ribbonOf(app).add({ id: "other:Other", icon: "dice", title: "Other", buttonEl: {} as HTMLElement });
		ribbonOf(app).add({ id: "p:Name", icon: "folder-sync", title: "Name", buttonEl: element });

		updateRibbonMenuEntry(app, element, { icon: "cloud", title: "Name: Synced" });

		expect(ribbonOf(app).menu()).toEqual([
			{ title: "Other", icon: "dice" },
			{ title: "Name: Synced", icon: "cloud" },
		]);
	});

	it("does nothing when the app has no ribbon records of the known shape, or none for the element", () => {
		const element = {} as HTMLElement;
		const look = { icon: "cloud", title: "Name: Synced" };
		const other = { id: "other:Other", icon: "dice", title: "Other", hidden: false };
		const apps: unknown[] = [
			undefined,
			{},
			{ workspace: {} },
			{ workspace: { leftRibbon: {} } },
			{ workspace: { leftRibbon: { items: "none" } } },
			{ workspace: { leftRibbon: { items: [null, other] } } },
		];

		for (const app of apps) expect(() => updateRibbonMenuEntry(app, element, look), JSON.stringify(app)).not.toThrow();

		expect(other).toEqual({ id: "other:Other", icon: "dice", title: "Other", hidden: false });
	});

	it("has the phone's navigation bar draw its quick action again, after the record changed", () => {
		const element = {} as HTMLElement;
		const app = {};
		ribbonOf(app).add({ id: "p:Name", icon: "folder-sync", title: "Name", buttonEl: element });
		const mobileNavbar = addMobileNavbar(app);

		updateRibbonMenuEntry(app, element, { icon: "cloud", title: "Name: Synced" });

		expect(mobileNavbar.drawnIcon).toBe("cloud");
	});
});

describe("the status entry point in an Obsidian without these records", () => {
	it("leaves the menu entry with the plugin's name and the neutral icon, never with a state it cannot update", () => {
		Object.assign(Platform, { isPhone: true, isMobile: true, isDesktop: false });
		const app = {};
		// Named apart, as the fake's manifest type does not list the name Obsidian's manifests have.
		const manifest = { id: "seamsync", name: "Seamsync", version: "1.0.0" };
		const plugin = new Plugin(app, manifest);
		const addRibbonIcon = plugin.addRibbonIcon.bind(plugin);
		// Records that do not name their element, so the plugin's own cannot be found.
		plugin.addRibbonIcon = (icon, title, onClick) => {
			const element = addRibbonIcon(icon, title, onClick);
			delete ribbonOf(app).items[0]?.buttonEl;
			return element;
		};

		const indicator = new StatusIndicator(
			plugin as never,
			selectStrings("en"),
			() => {},
			(element, look) => updateRibbonMenuEntry(app, element, look),
		);
		indicator.showStatus({ state: "synced" });

		expect(ribbonOf(app).menu()).toEqual([{ title: "Seamsync", icon: "folder-sync" }]);
		expect(plugin.ribbonIcons[0]?.getAttribute("aria-label")).toBe("Synced");
	});
});
