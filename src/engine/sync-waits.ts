/**
 * The two waits of a sync (spec, "Settings"): how long a cancelled sync may
 * take to finish the file under way (the Cancel wait), and how long one
 * request to a provider may stay without an answer (the Request timeout). Both
 * are per-device settings, the first in whole seconds, the second in whole
 * minutes.
 */
import { durationOf, type SecondsSetting } from "./sync-schedule";
import { isWholeNumberIn, parseWholeNumber } from "./whole-number";

/** One minute in milliseconds. */
const MINUTE_MS = 60 * 1000;

/** The Cancel wait a device starts with, in seconds. */
const DEFAULT_CANCEL_WAIT_SECONDS = 10;

/** The shortest Cancel wait the setting takes, in seconds. */
const MIN_CANCEL_WAIT_SECONDS = 1;

/** The longest Cancel wait the setting takes, in seconds. */
const MAX_CANCEL_WAIT_SECONDS = 600;

/** The Request timeout a device starts with, in minutes. */
const DEFAULT_REQUEST_TIMEOUT_MINUTES = 10;

/** The shortest Request timeout the setting takes, in minutes. */
const MIN_REQUEST_TIMEOUT_MINUTES = 1;

/** The longest Request timeout the setting takes, in minutes. */
const MAX_REQUEST_TIMEOUT_MINUTES = 60;

/** A Request timeout, in the setting's unit and in milliseconds. */
export interface RequestTimeout {
	/** The timeout as the user sets it: a whole number of minutes. */
	readonly minutes: number;
	/** The same duration in milliseconds. */
	readonly ms: number;
}

/** This device's waits of a sync. */
export interface SyncWaits {
	/** How long a cancelled sync may take to finish the file under way: 1 to 600 s. */
	readonly cancelWait: SecondsSetting;
	/** How long one request to a provider may stay without an answer: 1 to 60 min. */
	readonly requestTimeout: RequestTimeout;
}

/** The waits a device has until its user sets one. */
export const DEFAULT_SYNC_WAITS: SyncWaits = {
	cancelWait: durationOf(DEFAULT_CANCEL_WAIT_SECONDS),
	requestTimeout: timeoutOf(DEFAULT_REQUEST_TIMEOUT_MINUTES),
};

/** The Cancel wait of `seconds` s, or null when the setting does not take it. */
export function cancelWaitOf(seconds: number): SecondsSetting | null {
	return isWholeNumberIn(seconds, MIN_CANCEL_WAIT_SECONDS, MAX_CANCEL_WAIT_SECONDS) ? durationOf(seconds) : null;
}

/** The Request timeout of `minutes` min, or null when the setting does not take it. */
export function requestTimeoutOf(minutes: number): RequestTimeout | null {
	return isWholeNumberIn(minutes, MIN_REQUEST_TIMEOUT_MINUTES, MAX_REQUEST_TIMEOUT_MINUTES) ? timeoutOf(minutes) : null;
}

/** The Cancel wait the user typed, or null when it is not one. */
export function parseCancelWait(typed: string): SecondsSetting | null {
	const seconds = parseWholeNumber(typed, MIN_CANCEL_WAIT_SECONDS, MAX_CANCEL_WAIT_SECONDS);
	return seconds === null ? null : durationOf(seconds);
}

/** The Request timeout the user typed, or null when it is not one. */
export function parseRequestTimeout(typed: string): RequestTimeout | null {
	const minutes = parseWholeNumber(typed, MIN_REQUEST_TIMEOUT_MINUTES, MAX_REQUEST_TIMEOUT_MINUTES);
	return minutes === null ? null : timeoutOf(minutes);
}

/** The Request timeout of `minutes` min, unchecked. */
function timeoutOf(minutes: number): RequestTimeout {
	return { minutes, ms: minutes * MINUTE_MS };
}
