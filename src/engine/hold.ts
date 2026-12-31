/**
 * The holds of sync: what keeps it waiting until the user asks for one, and
 * the status shown meanwhile.
 */
import type { SyncStatus } from "./status";
import type { SyncHold } from "./sync-run";

/**
 * What holds sync until the user asks for one: a prompt of the sync itself
 * (`SyncHold`), or the collision prompt of a settings change, closed; or
 * the user cancelling a sync (`cancelled`).
 */
export type Hold = SyncHold | "settingsCollision" | "cancelled";

/** The status shown while sync is held by `hold`. */
export function heldStatus(hold: Hold): SyncStatus {
	switch (hold) {
		case "deletions":
			return { state: "deletionsOnHold" };
		case "firstSync":
			return { state: "firstSyncWaiting" };
		case "settingsCollision":
			return { state: "settingsCollision" };
		case "cancelled":
			return { state: "syncCancelled" };
	}
}
