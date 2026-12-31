/**
 * English strings of syncing: the sync status and what starts or cancels a
 * sync, part of `en`. Kept in a file named `en.ts` so the linter's
 * sentence-case rule checks them.
 */
export const syncEn = {
	/** Sync status of a device that has no Connection yet. */
	statusNotConnected: "Not connected",
	/** Sync status of a connected device that has not synced since the plugin started. */
	statusConnected: "Connected",
	/** Sync status while a sync runs. */
	statusSyncing: "Syncing…",
	/** Sync status after the user cancelled the sync under way, until it stops. */
	statusCancelling: "Cancelling…",
	/** Sync status after a sync finished. */
	statusSynced: "Synced",
	/** Sync status when the Remote could not be reached; sync retries on its own. */
	statusOffline: "Offline",
	/** Sync status after a sync stopped on a failure. */
	statusSyncFailed: "Sync failed",
	/** Sync status while sync is paused on this device until the user logs in again. */
	statusReconnectNeeded: "Reconnect needed",
	/** Sync status after the Deletion guard prompt was closed without a choice; sync waits for "Sync now". */
	statusDeletionsOnHold: "Paused (confirm deletions)",
	/** Sync status after the First sync preview was closed without starting; sync waits for "Sync now". */
	statusFirstSyncWaiting: "First sync waiting for you",
	/** Sync status after the shared settings collision prompt was closed without a choice; sync waits for "Sync now". */
	statusSettingsCollision: "Paused (choose shared settings)",
	/** Sync status after a cancelled sync ended; sync waits for "Sync now" or a restart of Obsidian. */
	statusSyncCancelled: "Paused (sync cancelled)",

	/** The command and button that sync this device at once. */
	syncNow: "Sync now",
	/** The command that lists the whole Remote instead of using the change feed. */
	fullReconcile: "Full reconcile",
	/** The button next to "Sync now" that cancels the sync under way. */
	cancelSync: "Cancel",
	/** The command that cancels the sync under way. */
	cancelSyncCommand: "Cancel sync",
} as const;

/** The shape every language's sync strings must have: the keys of `syncEn`. */
export type SyncStrings = { readonly [Key in keyof typeof syncEn]: string };
