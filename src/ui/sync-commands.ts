import type { Plugin } from "obsidian";
import type { SyncStatus } from "../engine/status";
import type { Strings } from "./i18n/strings";
import { syncControls } from "./sync-buttons";
import type { ShownSyncSource, SyncTab } from "./sync-window";

/** What the sync commands run. */
export interface SyncCommandActions {
	/** Opens the Sync window at `tab`. */
	readonly openSyncWindow: (tab: SyncTab) => void;
	/** Opens the connect window. */
	readonly connect: () => void;
	/** Starts a sync of this device. */
	readonly syncNow: () => void;
	/** Starts a Full reconcile. */
	readonly fullReconcile: () => void;
	/** Cancels the sync under way. */
	readonly cancel: () => void;
}

/**
 * Adds to `plugin` the commands that open the Sync window or one of its
 * tabs, and those offered only while what `source` shows makes them of
 * use: Reconnect while sync is paused for a new login, Sync now and Full
 * reconcile while no sync runs, and Cancel sync while one runs and is not
 * being cancelled yet (`syncControls`).
 */
export function addSyncCommands(plugin: Plugin, strings: Strings, source: ShownSyncSource, actions: SyncCommandActions): void {
	const { openSyncWindow, connect, syncNow, fullReconcile, cancel } = actions;
	/** Adds a command that runs `run`, offered only while `offered` holds for the status shown. */
	const addOffered = (id: string, name: string, offered: (status: SyncStatus) => boolean, run: () => void): void => {
		plugin.addCommand({
			id,
			name,
			checkCallback: (checking) => {
				if (!offered(source.shown().status)) return false;
				if (!checking) run();
				return true;
			},
		});
	};
	/** Whether no sync runs for `status`, so one can be started. */
	const idle = (status: SyncStatus): boolean => syncControls(status).syncNow;
	plugin.addCommand({ id: "open-sync-window", name: strings.openSyncWindow, callback: () => openSyncWindow("conflicts") });
	plugin.addCommand({ id: "show-conflicts", name: strings.showConflicts, callback: () => openSyncWindow("conflicts") });
	plugin.addCommand({ id: "show-skipped", name: strings.showSkipped, callback: () => openSyncWindow("skipped") });
	plugin.addCommand({ id: "show-activity", name: strings.showActivity, callback: () => openSyncWindow("activity") });
	plugin.addCommand({ id: "show-help", name: strings.showHelp, callback: () => openSyncWindow("help") });
	addOffered("reconnect", strings.reconnectCommand, ({ state }) => state === "reconnectNeeded", connect);
	addOffered("sync-now", strings.syncNow, idle, syncNow);
	addOffered("full-reconcile", strings.fullReconcile, idle, fullReconcile);
	addOffered("cancel-sync", strings.cancelSyncCommand, (status) => syncControls(status).cancel === "enabled", cancel);
}
