// @vitest-environment jsdom
// The fake of Obsidian's left ribbon, which a phone shows as a menu.
import { describe, expect, it } from "vitest";
import { addMobileNavbar, FakeRibbon, ribbonOf } from "./fake-ribbon";
import { Plugin } from "./obsidian";

describe("Plugin.addRibbonIcon of the fake", () => {
	it("records the icon in the app's ribbon under the plugin's id and title, and removes it on unload", () => {
		const app = {};
		const plugin = new Plugin(app, { id: "test", version: "1.0.0" });

		const element = plugin.addRibbonIcon("dice", "Item", () => {});

		expect(ribbonOf(app).items).toEqual([expect.objectContaining({ id: "test:Item", buttonEl: element })]);
		expect(ribbonOf(app).menu()).toEqual([{ title: "Item", icon: "dice" }]);
		plugin.unload();
		expect(ribbonOf(app).items[0]).not.toHaveProperty("buttonEl");
	});
});

describe("FakeRibbon", () => {
	it("keeps one record per id, updating it when the same id is added again, and shows it in the menu", () => {
		const ribbon = new FakeRibbon();
		const run = (): void => {};

		ribbon.add({ id: "p:Item", icon: "dice", title: "Item", callback: run, buttonEl: {} as HTMLElement });
		ribbon.add({ id: "p:Item", icon: "cloud", title: "Item", callback: run, buttonEl: {} as HTMLElement });

		expect(ribbon.items).toHaveLength(1);
		expect(ribbon.menu()).toEqual([{ title: "Item", icon: "cloud" }]);
	});

	it("keeps the record of a removed entry, without its element and callback, still in the menu", () => {
		const ribbon = new FakeRibbon();
		ribbon.add({ id: "p:Item", icon: "dice", title: "Item", callback: () => {}, buttonEl: {} as HTMLElement });

		ribbon.remove("p:Item");

		expect(ribbon.items[0]).not.toHaveProperty("buttonEl");
		expect(ribbon.items[0]).not.toHaveProperty("callback");
		expect(ribbon.menu()).toEqual([{ title: "Item", icon: "dice" }]);
	});

	it("leaves an entry the user hid out of the menu", () => {
		const ribbon = new FakeRibbon();
		ribbon.add({ id: "p:Item", icon: "dice", title: "Item" });
		const record = ribbon.items[0];
		if (record === undefined) throw new Error("no record");

		record.hidden = true;

		expect(ribbon.menu()).toEqual([]);
	});
});

describe("addMobileNavbar", () => {
	it("keeps the icon the bar drew last until it is told to draw again", () => {
		const app = {};
		ribbonOf(app).add({ id: "p:Item", icon: "dice", title: "Item" });
		const navbar = addMobileNavbar(app);

		ribbonOf(app).add({ id: "p:Item", icon: "cloud", title: "Item" });

		expect(navbar.drawnIcon).toBe("dice");
		navbar.updateRibbonMenuItem();
		expect(navbar.drawnIcon).toBe("cloud");
	});
});
