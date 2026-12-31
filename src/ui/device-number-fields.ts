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

/** Where this device's number settings are kept. */
export interface DeviceNumberStores {
	/** Keeps this device's post-edit pause and polling interval. */
	readonly schedule: ObsidianScheduleStore;
	/** Keeps this device's Cancel wait and Request timeout. */
	readonly waits: ObsidianWaitsStore;
	/** Keeps this device's Per-request limit. */
	readonly requestLimit: ObsidianRequestLimitStore;
	/** Keeps this device's Deletion guard thresholds. */
	readonly deletionGuard: ObsidianDeletionGuardStore;
}

/** What the number settings are shown with and kept in. */
export interface DeviceNumberFieldsOptions extends DeviceNumberStores {
	/** The UI strings in the user's language. */
	readonly strings: Strings;
}

/** The `save` of a NumberField: hands the typed value to `keep` when `parse` takes it; returns whether it did. */
function saveParsed<T>(parse: (typed: string) => T | null, keep: (value: T) => void): NumberField["save"] {
	return (typed) => {
		const value = parse(typed);
		if (value !== null) keep(value);
		return value !== null;
	};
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
			save: saveParsed(parseEditPause, (editPause) => schedule.save({ ...schedule.load(), editPause })),
		},
		{
			name: strings.settingsPollInterval,
			description: strings.settingsPollIntervalDescription,
			invalid: strings.settingsPollIntervalInvalid,
			current: () => schedule.load().pollInterval.seconds,
			save: saveParsed(parsePollInterval, (pollInterval) => schedule.save({ ...schedule.load(), pollInterval })),
		},
		{
			name: strings.settingsCancelWait,
			description: strings.settingsCancelWaitDescription,
			invalid: strings.settingsCancelWaitInvalid,
			current: () => waits.load().cancelWait.seconds,
			save: saveParsed(parseCancelWait, (cancelWait) => waits.save({ ...waits.load(), cancelWait })),
		},
		{
			name: strings.settingsRequestTimeout,
			description: strings.settingsRequestTimeoutDescription,
			invalid: strings.settingsRequestTimeoutInvalid,
			current: () => waits.load().requestTimeout.minutes,
			save: saveParsed(parseRequestTimeout, (requestTimeout) => waits.save({ ...waits.load(), requestTimeout })),
		},
		{
			name: strings.settingsRequestLimit,
			description: strings.settingsRequestLimitDescription,
			invalid: strings.settingsRequestLimitInvalid,
			current: () => requestLimit.load().mebibytes,
			save: saveParsed(parseRequestLimit, (limit) => requestLimit.save(limit)),
		},
		{
			name: strings.settingsGuardFiles,
			description: strings.settingsGuardFilesDescription,
			invalid: strings.settingsGuardFilesInvalid,
			current: () => deletionGuard.load().maxFiles,
			save: saveParsed(parseMaxDeletedFiles, (maxFiles) => deletionGuard.save({ ...deletionGuard.load(), maxFiles })),
		},
		{
			name: strings.settingsGuardPercent,
			description: strings.settingsGuardPercentDescription,
			invalid: strings.settingsGuardPercentInvalid,
			current: () => deletionGuard.load().maxPercent,
			save: saveParsed(parseMaxDeletedPercent, (maxPercent) => deletionGuard.save({ ...deletionGuard.load(), maxPercent })),
		},
	];
}
