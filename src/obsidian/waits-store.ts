import type { App } from "obsidian";
import { DEFAULT_SYNC_WAITS, cancelWaitOf, requestTimeoutOf, type SyncWaits } from "../engine/sync-waits";

/** The localStorage key of this vault's sync wait settings. */
const WAITS_KEY = "seamsync-waits";

/** The format version of the stored waits. */
const WAITS_FORMAT_VERSION = 1;

/** The waits as a device stores them. */
interface StoredSyncWaits {
	/** The record's format; another version reads as the defaults. */
	readonly formatVersion: typeof WAITS_FORMAT_VERSION;
	/** The Cancel wait in seconds. */
	readonly cancelWaitSeconds: number;
	/** The Request timeout in minutes. */
	readonly requestTimeoutMinutes: number;
}

/**
 * This device's sync wait settings (Cancel wait and Request timeout), in
 * Obsidian's per-vault localStorage: never in `data.json` or the vault, and
 * apart from the Connection, so a disconnect keeps them.
 */
export class ObsidianWaitsStore {
	/** @param app the Obsidian app whose localStorage holds the waits */
	constructor(private readonly app: App) {}

	/** The stored waits, or the defaults when none are stored or they are unreadable. */
	load(): SyncWaits {
		return storedSyncWaits(this.app.loadLocalStorage(WAITS_KEY));
	}

	/** Stores `waits`. */
	save(waits: SyncWaits): void {
		this.app.saveLocalStorage(WAITS_KEY, storableSyncWaits(waits));
	}
}

/**
 * The waits in a stored record, as `App.loadLocalStorage` returns it; the
 * defaults when the record is missing, of another format version, or holds
 * a value the settings do not take.
 */
export function storedSyncWaits(stored: unknown): SyncWaits {
	const record = stored as Partial<StoredSyncWaits> | null;
	if (typeof record !== "object" || record?.formatVersion !== WAITS_FORMAT_VERSION) {
		return DEFAULT_SYNC_WAITS;
	}
	const cancelWait = typeof record.cancelWaitSeconds === "number" ? cancelWaitOf(record.cancelWaitSeconds) : null;
	const requestTimeout = typeof record.requestTimeoutMinutes === "number" ? requestTimeoutOf(record.requestTimeoutMinutes) : null;
	if (cancelWait === null || requestTimeout === null) return DEFAULT_SYNC_WAITS;
	return { cancelWait, requestTimeout };
}

/** The record `App.saveLocalStorage` keeps for `waits`. */
export function storableSyncWaits(waits: SyncWaits): StoredSyncWaits {
	return {
		formatVersion: WAITS_FORMAT_VERSION,
		cancelWaitSeconds: waits.cancelWait.seconds,
		requestTimeoutMinutes: waits.requestTimeout.minutes,
	};
}
