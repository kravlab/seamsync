import { isRecord } from "./is-record";

/** What the ribbon menu shows of an entry. */
export interface RibbonMenuLook {
	/** The Lucide name of the entry's icon. */
	readonly icon: string;
	/** The entry's text. */
	readonly title: string;
}

/**
 * Updates the ribbon menu entry added with `element`, the element
 * `addRibbonIcon` returned. On a phone the ribbon is a menu built from
 * Obsidian's own records each time it opens, never from that element. This
 * is not part of Obsidian's plugin API: the records are in the untyped
 * `app.workspace.leftRibbon.items`. When the user made the entry the quick
 * action of the navigation bar, the bar draws its icon from the record only
 * when told to by the equally undocumented
 * `app.mobileNavbar.updateRibbonMenuItem()`.
 *
 * In an Obsidian without these internals, or with another shape of them,
 * this does nothing: the entry keeps what it was added with.
 *
 * @param app the app holding the ribbon
 * @param element the element of the entry to update
 * @param look the icon and title the entry gets
 */
export function updateRibbonMenuEntry(app: unknown, element: HTMLElement, look: RibbonMenuLook): void {
	const workspace = isRecord(app) ? app.workspace : undefined;
	const ribbon = isRecord(workspace) ? workspace.leftRibbon : undefined;
	const items: unknown = isRecord(ribbon) ? ribbon.items : undefined;
	if (!Array.isArray(items)) return;
	const entry: unknown = items.find((item: unknown) => isRecord(item) && item.buttonEl === element);
	if (!isRecord(entry)) return;
	Object.assign(entry, { icon: look.icon, title: look.title });
	const navbar = isRecord(app) ? app.mobileNavbar : undefined;
	const redraw = isRecord(navbar) ? navbar.updateRibbonMenuItem : undefined;
	if (typeof redraw === "function") Reflect.apply(redraw, navbar, []);
}
