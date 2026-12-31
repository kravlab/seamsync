/** The rows of the settings tab for this device's number settings. */
import { parseMaxDeletedFiles, parseMaxDeletedPercent } from "../engine/deletion-guard";
import { parseRequestLimit } from "../engine/request-limit";
import { parseEditPause, parsePollInterval } from "../engine/sync-schedule";
import { parseCancelWait, parseRequestTimeout } from "../engine/sync-waits";
import type { ObsidianDeletionGuardStore } from "../obsidian/deletion-guard-store";
import type { ObsidianRequestLimitStore } from "../obsidian/request-limit-store";
import type { ObsidianScheduleStore } from "../obsidian/schedule-store";
import type { ObsidianWaitsStore } from "../obsidian/waits-store";
import type { Strings } from "./i18n/strings";
import type { NumberField } from "./settings-fields";

/** What the number settings are shown with and kept in. */
export interface DeviceNumberFieldsOptions {
	/** The UI strings in the user's language. */
	readonly strings: Strings;
	/** Keeps this device's post-edit pause and polling interval. */
	readonly schedule: ObsidianScheduleStore;
	/** Keeps this device's Cancel wait and Request timeout. */
	readonly waits: ObsidianWaitsStore;
	/** Keeps this device's Per-request limit. */
	readonly requestLimit: ObsidianRequestLimitStore;
	/** Keeps this device's Deletion guard thresholds. */
	readonly deletionGuard: ObsidianDeletionGuardStore;
}

/**
 * This device's number settings: the post-edit pause, the polling
 * interval, the Cancel wait, the Request timeout, the Per-request limit and
 * the Deletion guard's N and P.
 */
export function deviceNumberFields(options: DeviceNumberFieldsOptions): NumberField[] {
	const { strings, schedule, waits, requestLimit, deletionGuard } = options;
	return [
		{
			name: strings.settingsEditPause,
			description: strings.settingsEditPauseDescription,
			invalid: strings.settingsEditPauseInvalid,
			current: () => schedule.load().editPause.seconds,
			save: (typed) => {
				const editPause = parseEditPause(typed);
				if (editPause !== null) schedule.save({ ...schedule.load(), editPause });
				return editPause !== null;
			},
		},
		{
			name: strings.settingsPollInterval,
			description: strings.settingsPollIntervalDescription,
			invalid: strings.settingsPollIntervalInvalid,
			current: () => schedule.load().pollInterval.seconds,
			save: (typed) => {
				const pollInterval = parsePollInterval(typed);
				if (pollInterval !== null) schedule.save({ ...schedule.load(), pollInterval });
				return pollInterval !== null;
			},
		},
		{
			name: strings.settingsCancelWait,
			description: strings.settingsCancelWaitDescription,
			invalid: strings.settingsCancelWaitInvalid,
			current: () => waits.load().cancelWait.seconds,
			save: (typed) => {
				const cancelWait = parseCancelWait(typed);
				if (cancelWait !== null) waits.save({ ...waits.load(), cancelWait });
				return cancelWait !== null;
			},
		},
		{
			name: strings.settingsRequestTimeout,
			description: strings.settingsRequestTimeoutDescription,
			invalid: strings.settingsRequestTimeoutInvalid,
			current: () => waits.load().requestTimeout.minutes,
			save: (typed) => {
				const requestTimeout = parseRequestTimeout(typed);
				if (requestTimeout !== null) waits.save({ ...waits.load(), requestTimeout });
				return requestTimeout !== null;
			},
		},
		{
			name: strings.settingsRequestLimit,
			description: strings.settingsRequestLimitDescription,
			invalid: strings.settingsRequestLimitInvalid,
			current: () => requestLimit.load().mebibytes,
			save: (typed) => {
				const limit = parseRequestLimit(typed);
				if (limit !== null) requestLimit.save(limit);
				return limit !== null;
			},
		},
		{
			name: strings.settingsGuardFiles,
			description: strings.settingsGuardFilesDescription,
			invalid: strings.settingsGuardFilesInvalid,
			current: () => deletionGuard.load().maxFiles,
			save: (typed) => {
				const maxFiles = parseMaxDeletedFiles(typed);
				if (maxFiles !== null) deletionGuard.save({ ...deletionGuard.load(), maxFiles });
				return maxFiles !== null;
			},
		},
		{
			name: strings.settingsGuardPercent,
			description: strings.settingsGuardPercentDescription,
			invalid: strings.settingsGuardPercentInvalid,
			current: () => deletionGuard.load().maxPercent,
			save: (typed) => {
				const maxPercent = parseMaxDeletedPercent(typed);
				if (maxPercent !== null) deletionGuard.save({ ...deletionGuard.load(), maxPercent });
				return maxPercent !== null;
			},
		},
	];
}
