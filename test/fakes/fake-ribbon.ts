/**
 * A fake of Obsidian's left ribbon as a phone uses it: a menu built from
 * the records of `app.workspace.leftRibbon.items` each time it opens. This
 * is not part of Obsidian's plugin API; it behaves as seen in a real
 * Obsidian 1.14.4 and 1.16.2.
 */

/** One record of the ribbon, which the phone's menu is built from. */
export interface RibbonRecord {
	/** `<plugin id>:<title given when added>`. */
	readonly id: string;
	/** The icon the menu shows. */
	icon: string;
	/** The title the menu shows. */
	title: string;
	/** What choosing the entry runs; deleted on removal. */
	callback?: (event: MouseEvent) => unknown;
	/** Whether the user hid the entry. */
	hidden: boolean;
	/** The ribbon's own button, which a phone never shows; deleted on removal. */
	buttonEl?: HTMLElement;
}

/** The left ribbon's records. */
export class FakeRibbon {
	/** Every record ever added, in the order first added. */
	readonly items: RibbonRecord[] = [];

	/** Adds `added`, or updates the record of the same id, which keeps its place. */
	add(added: Omit<RibbonRecord, "hidden">): void {
		const record = this.items.find((item) => item.id === added.id);
		if (record === undefined) this.items.push({ ...added, hidden: false });
		else Object.assign(record, added);
	}

	/**
	 * Removes the entry `id` as a plugin's unload does: its button and
	 * callback go, the record stays.
	 */
	remove(id: string): void {
		const record = this.items.find((item) => item.id === id);
		delete record?.callback;
		delete record?.buttonEl;
	}

	/** What a phone's menu shows now. */
	menu(): { title: string; icon: string }[] {
		return this.items.filter((item) => !item.hidden).map(({ title, icon }) => ({ title, icon }));
	}
}

/** The part of an app that holds the ribbon. */
interface RibbonApp {
	workspace?: { leftRibbon?: FakeRibbon };
}

/** The ribbon of `app`, made on first use, so no fake app has to make one. */
export function ribbonOf(app: unknown): FakeRibbon {
	const host = app as RibbonApp;
	host.workspace ??= {};
	return (host.workspace.leftRibbon ??= new FakeRibbon());
}

/** A fake of the phone's navigation bar, showing the ribbon entry made its quick action. */
export interface FakeNavbar {
	/** The icon the bar drew last. */
	drawnIcon: string;
	/** Draws the icon of the ribbon's first record again. */
	updateRibbonMenuItem(): void;
}

/**
 * Gives `app` a navigation bar whose quick action is the first record of
 * its ribbon. As in Obsidian, the bar keeps the icon it drew last, until it
 * is told to draw again; it starts with that record's icon, if there is one.
 */
export function addMobileNavbar(app: object): FakeNavbar {
	const icon = (): string => ribbonOf(app).items[0]?.icon ?? "";
	const mobileNavbar: FakeNavbar = {
		drawnIcon: icon(),
		updateRibbonMenuItem(): void {
			this.drawnIcon = icon();
		},
	};
	Object.assign(app, { mobileNavbar });
	return mobileNavbar;
}

/** What `keepRibbonIcon` needs of the plugin adding an icon. */
interface RibbonOwner {
	readonly app: unknown;
	readonly manifest: { readonly id: string };
	readonly ribbonIcons: HTMLElement[];
	register(cleanup: () => void): void;
}

/**
 * Keeps a ribbon icon `plugin` added: among the plugin's `ribbonIcons` and
 * as a record of the app's ribbon. A click on the element runs its
 * callback. On unload the element is removed, and the record loses its
 * element and callback. Returns the element.
 */
export function keepRibbonIcon(plugin: RibbonOwner, added: Required<Omit<RibbonRecord, "id" | "hidden">>): HTMLElement {
	const ribbon = ribbonOf(plugin.app);
	const id = `${plugin.manifest.id}:${added.title}`;
	ribbon.add({ id, ...added });
	added.buttonEl.addEventListener("click", (event) => void added.callback(event));
	plugin.ribbonIcons.push(added.buttonEl);
	plugin.register(() => {
		added.buttonEl.remove();
		ribbon.remove(id);
	});
	return added.buttonEl;
}
