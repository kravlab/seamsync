/**
 * What the shell asks of the sync engine (spec, "Sync triggers and
 * lifecycle"); `createSyncEngine` (engine.ts) builds one.
 */
import type { RemoteSettings } from "./remote-metadata";

/**
 * Who asked for a sync: the `user` ("Sync now", "Full reconcile"), or an
 * `automatic` trigger (vault open, the post-edit pause, polling, the app
 * becoming visible or going online). Only the user lifts a hold: one of
 * the Deletion guard, of another prompt, or of a cancelled sync.
 */
export type SyncSource = "user" | "automatic";

/** A started engine, as `start` returns it. */
export interface StartedEngine {
	/** Unsubscribes from the vault and cancels every timer; the shell calls it when the plugin unloads. */
	readonly stop: () => void;
	/** Settles once the Connection's status is shown and, when connected, the vault-open sync has run. */
	readonly opened: Promise<void>;
}

/** One device's sync engine. */
export interface SyncEngine {
	/**
	 * Starts the engine once the vault is open (`workspace.onLayoutReady`):
	 * subscribes at once to vault change hints, for the post-edit pause and
	 * as rename hints (renames.ts), and schedules periodic polling, then
	 * shows this device's Connection status and, when connected, the
	 * conflicts its Sync snapshot records, and runs the vault-open sync.
	 */
	start(): StartedEngine;
	/**
	 * Syncs this device once, showing Syncing… and then Synced, Offline on
	 * a `transient` failure, or Sync failed on another provider failure or
	 * a provider that cannot be synced (`isSyncable`). A device without a
	 * Connection only shows Not connected.
	 *
	 * An `auth` failure, or a Connection without its secret, pauses sync on
	 * this device until the user logs in again: the pause is stored with
	 * the Connection, told once with a notice, and every sync meanwhile
	 * only shows Reconnect needed, reaching nothing. Any triggers that fire while a
	 * sync is running collapse into one follow-up sync immediately after it
	 * finishes; one that fires while a sync is being cancelled does nothing
	 * (`cancel`). Errors that are not provider failures are bugs: the status
	 * shows Sync failed and the error is thrown.
	 *
	 * When the Deletion guard's prompt was closed without an answer, sync
	 * is held: it shows Deletions waiting for you and does nothing more
	 * until a sync from the `user` ("Sync now", the default `source`),
	 * which asks again. The hold lives in memory only, and ends with the
	 * Connection: after Disconnect (the Connection epoch), the next sync
	 * asks afresh. A settings change waiting on this device is brought to
	 * the Remote first (`changeSettings`); its collision prompt, closed
	 * without an answer, holds sync the same way, showing the settings
	 * collision, and so does a cancelled sync.
	 */
	sync(source?: SyncSource): Promise<void>;
	/**
	 * Syncs this device once, listing the Remote in full instead of using
	 * its change feed ("Full reconcile").
	 */
	reconcile(): Promise<void>;
	/**
	 * Cancels the sync under way, whatever started it; while none shows
	 * Syncing…, or it is being cancelled already, does nothing.
	 *
	 * It shows Cancelling… and closes the sync's prompt, if one is open, as
	 * unanswered. The sync finishes and records the file under way and
	 * starts no further step; one that has not stopped within the Cancel
	 * wait is abandoned, whatever it is waiting for: it changes nothing
	 * more on this device and blocks no later sync, though a request already
	 * sent may still reach the Remote and a write already handed to the
	 * vault may still finish. However the sync ends, also when it finishes
	 * or fails meanwhile, sync is then held, showing Paused (sync
	 * cancelled), until the user asks for one; a bug is still thrown.
	 *
	 * The follow-up queued is dropped, and nothing asked for meanwhile
	 * starts a sync, but the choices behind them are kept for the next one:
	 * a settings change (`changeSettings`), a restore
	 * (`restoreConfiguration`), a configuration category turned on.
	 * Disconnect ends the cancel and its hold with the Connection.
	 */
	cancel(): void;
	/**
	 * "Restore local" of a configuration conflict: asks for a sync from the
	 * user that, before it lists anything, writes the kept version `id`
	 * back over its configuration file, creating its folders where missing,
	 * and takes it off the list; the sync then uploads it as an edit made
	 * here and shows the list left. Applied inside the sync, the restore
	 * never overlaps one under way: it waits for the next. An id no longer
	 * kept does nothing; one asked for while sync cannot run, or is being
	 * cancelled, waits, in memory, for the next sync that does.
	 */
	restoreConfiguration(id: string): Promise<void>;
	/**
	 * "Apply to all devices": asks for a sync from the user that brings the
	 * shared Remote settings to `wanted`, edited from `base`, the settings
	 * the user saw, on the Remote (settings-change.ts). Only what differs
	 * from `base` is this device's change, so a setting another device
	 * changed since stays. The change is stored on this device first, so it
	 * outlives a restart and a sync that cannot run; when a sync is being
	 * cancelled at the call, or is cancelled before the change is stored,
	 * it waits for the next sync instead of asking for one. Edited from the
	 * change still waiting, it joins that one, keeping the settings it was
	 * made from.
	 */
	changeSettings(base: RemoteSettings, wanted: RemoteSettings): Promise<void>;
}
