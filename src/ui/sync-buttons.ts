/**
 * The one rule for asking for a sync and cancelling it, for the Sync
 * window's header, the settings tab's row and the commands, and the two
 * buttons it gives.
 */
import { isSyncRunning, type SyncStatus } from "../engine/status";

/** What the user can ask for under a sync status. */
export interface SyncControls {
	/** Whether a sync can be asked for ("Sync now", "Full reconcile"). */
	readonly syncNow: boolean;
	/** Cancelling: not there while no sync runs, disabled once the one that runs is being cancelled. */
	readonly cancel: "absent" | "enabled" | "disabled";
}

/** What `status` lets the user ask for. */
export function syncControls(status: SyncStatus): SyncControls {
	if (!isSyncRunning(status)) return { syncNow: true, cancel: "absent" };
	return { syncNow: false, cancel: status.state === "cancelling" ? "disabled" : "enabled" };
}

/**
 * Keeps the button `syncNow`, already in place, and a button labelled
 * `label` that runs `cancel` to its left, as `syncControls` says. The
 * returned function shows a status: it changes the buttons in place, adding
 * or removing the second one, so the first keeps its element and focus.
 */
export function syncButtons(syncNow: HTMLButtonElement, label: string, cancel: () => void): (status: SyncStatus) => void {
	let cancelButton: HTMLButtonElement | undefined;
	return (status) => {
		const controls = syncControls(status);
		syncNow.disabled = !controls.syncNow;
		if (controls.cancel === "absent") {
			cancelButton?.remove();
			cancelButton = undefined;
			return;
		}
		if (cancelButton === undefined) {
			cancelButton = createEl("button", { text: label });
			cancelButton.addEventListener("click", cancel);
			syncNow.before(cancelButton);
		}
		cancelButton.disabled = controls.cancel === "disabled";
	};
}
