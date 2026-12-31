/**
 * The settings tab's "Sync now" row, which while a sync runs also cancels
 * it. It follows the status in place, without the tab being drawn again,
 * which would drop typed text and focus.
 */
import type { Strings } from "./i18n/strings";
import type { CustomField } from "./settings-fields";
import { syncButtons } from "./sync-buttons";
import type { ShownSyncSource } from "./sync-window";

/** What the row follows and does. */
export interface SyncNowActions {
	/** The status the row follows. */
	readonly source: ShownSyncSource;
	/** Starts a sync of this device. */
	readonly syncNow: () => void;
	/** Cancels the sync under way. */
	readonly cancel: () => void;
}

/** The row, and how the tab lets go of it. */
export interface SyncNowRow extends CustomField {
	/** Stops every row drawn so far from following the status. */
	readonly stop: () => void;
}

/**
 * The "Sync now" row. Each time it is drawn it shows the status of
 * `source` and follows it, until the cleanup its `render` returns, which
 * Obsidian 1.13 and later run before tearing the row down, or `stop`, for
 * the drawing paths and moments that run none.
 */
export function syncNowRow(strings: Strings, { source, syncNow, cancel }: SyncNowActions): SyncNowRow {
	/** Ends the following of each row drawn and not torn down yet. */
	const following = new Set<() => void>();
	return {
		name: strings.syncNow,
		description: strings.settingsSyncNow,
		render: (row) => {
			/** Ends this row's following of the status; does nothing until the button is drawn. */
			let unfollow = (): void => undefined;
			row.addButton((button) => {
				button.setButtonText(strings.syncNow).onClick(syncNow);
				const show = syncButtons(button.buttonEl, strings.cancelSync, cancel);
				/** Shows the status of `source` as it is now. */
				const update = (): void => show(source.shown().status);
				const unsubscribe = source.onChange(update);
				unfollow = () => {
					following.delete(unfollow);
					unsubscribe();
				};
				following.add(unfollow);
				update();
			});
			return unfollow;
		},
		stop: () => {
			for (const unfollow of following) unfollow();
		},
	};
}
