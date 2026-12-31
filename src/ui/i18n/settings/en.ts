/**
 * English strings of the settings tab, the keys starting with `settings`,
 * part of `en`. Kept in a file named `en.ts` so the linter's sentence-case
 * rule checks them.
 */
export const settingsEn = {
	/** Settings row naming the provider the device connects to. */
	settingsDropbox: "Dropbox",
	/** Settings row description while the device is not connected. */
	settingsNotConnected: "This device is not connected.",
	/** Settings row description while connected; `{device}` is the device name. */
	settingsConnectedAs: "Connected as {device}.",
	/** Settings row description of Sync now. */
	settingsSyncNow: "Upload this device's new and changed files, then download those from other devices.",
	/** Settings row of this device's post-edit pause. */
	settingsEditPause: "Post-edit pause (seconds)",
	/** Settings row description of the post-edit pause. */
	settingsEditPauseDescription: "How long to wait after an edit before syncing, from 1 to 60 seconds.",
	/** The typed post-edit pause is not one. */
	settingsEditPauseInvalid: "Enter a whole number from 1 to 60.",
	/** Settings row of this device's polling interval. */
	settingsPollInterval: "Polling interval (seconds)",
	/** Settings row description of the polling interval. */
	settingsPollIntervalDescription: "How often to check for changes from other devices, from 10 to 3600 seconds.",
	/** The typed polling interval is not one. */
	settingsPollIntervalInvalid: "Enter a whole number from 10 to 3600.",
	/** Settings row of this device's Cancel wait. */
	settingsCancelWait: "Cancel wait (seconds)",
	/** Settings row description of the Cancel wait. */
	settingsCancelWaitDescription:
		"How long a cancelled sync may take to finish the file under way before it is abandoned, from 1 to 600 seconds.",
	/** The typed Cancel wait is not one. */
	settingsCancelWaitInvalid: "Enter a whole number from 1 to 600.",
	/** Settings row of this device's Request timeout. */
	settingsRequestTimeout: "Request timeout (minutes)",
	/** Settings row description of the Request timeout. */
	settingsRequestTimeoutDescription:
		"How long to wait for Dropbox to answer one request before this device goes offline, from 1 to 60 minutes.",
	/** The typed Request timeout is not one. */
	settingsRequestTimeoutInvalid: "Enter a whole number from 1 to 60.",
	/** Settings row of this device's Per-request limit. */
	settingsRequestLimit: "Per-request limit (MiB)",
	/** Settings row description of the Per-request limit. */
	settingsRequestLimitDescription:
		"Larger files move in parts of this size, from 1 to 19 MiB. Lower it if the app closes while syncing large files.",
	/** The typed Per-request limit is not one. */
	settingsRequestLimitInvalid: "Enter a whole number from 1 to 19.",
	/** Settings row of this device's Deletion guard file count N. */
	settingsGuardFiles: "Deletion guard: files",
	/** Settings row description of the Deletion guard file count. */
	settingsGuardFilesDescription: "Ask before a sync deletes more than this many files on one side, from 1 to 100000.",
	/** The typed Deletion guard file count is not one. */
	settingsGuardFilesInvalid: "Enter a whole number from 1 to 100000.",
	/** Settings row of this device's Deletion guard percentage P. */
	settingsGuardPercent: "Deletion guard: percent",
	/** Settings row description of the Deletion guard percentage. */
	settingsGuardPercentDescription:
		"Ask before a sync deletes more than this share of the synced files on one side, from 1 to 100 percent.",
	/** The typed Deletion guard percentage is not one. */
	settingsGuardPercentInvalid: "Enter a whole number from 1 to 100.",
	/** Settings heading of the shared Remote settings, the same on every device. */
	settingsSharedHeading: "All devices",
	/** Shown instead of the shared settings before this device synced once. */
	settingsSharedUnknown: "Sync this device once to see the shared settings.",
	/** Settings row of the name policy. */
	settingsNamePolicy: "Names Dropbox cannot store",
	settingsNamePolicyDescription:
		"Skip such files and list them, or store them under names with look-alike characters. It changes only while Dropbox holds no file it would name differently.",
	/** Settings row of the text-extension list. */
	settingsTextExtensions: "Text files",
	settingsTextExtensionsDescription:
		"Extensions of files merged line by line, separated by commas. Other changed files get conflict copies.",
	/** Settings row of the ignore list. */
	settingsIgnoreList: "Ignore list",
	settingsIgnoreListDescription: "Paths that never sync, one pattern per line, as in a .gitignore file.",
	/** Settings row of the size ceiling. */
	settingsSizeCeiling: "Size limit (MiB)",
	settingsSizeCeilingDescription: "Larger files are skipped and listed.",
	/** The typed size ceiling is not one. */
	settingsSizeCeilingInvalid: "Enter a whole number, at least 1.",
	/** Settings button writing the shared settings for every device. */
	settingsApplyShared: "Apply to all devices",
	settingsApplySharedDescription: "These settings are the same on every device. Applying them writes them to Dropbox and syncs.",
	/** Settings heading of the other devices on the Remote. */
	settingsDevicesHeading: "Other devices",
	/** Settings row description of another device, the row named after it. */
	settingsDeviceDescription: "Forget a device only when it will never sync again.",
	/** Shown when no other device is registered. */
	settingsNoOtherDevices: "No other devices are registered.",
	/** Shown when the other devices could not be read. */
	settingsDevicesUnavailable: "The devices could not be read from Dropbox.",
	/** Settings heading of the configuration categories. */
	settingsConfigurationHeading: "Configuration folder",
	/** Settings: the settings and hotkeys category. */
	settingsCategorySettings: "Sync settings and hotkeys",
	settingsCategorySettingsDescription:
		"This device's main settings, hotkeys and core plugin settings. The workspace layout never syncs. Settings that arrive apply after a restart.",
	/** Settings: the themes and snippets category. */
	settingsCategoryThemes: "Sync themes and snippets",
	settingsCategoryThemesDescription: "Themes, CSS snippets and the appearance settings that choose them.",
	/** Settings: the plugins category, with the secrets warning. */
	settingsCategoryPlugins: "Sync plugins",
	settingsCategoryPluginsDescription:
		"Other plugins with their settings and the list of enabled plugins. Warning: other plugins' settings may hold secrets such as API keys or passwords, and they are copied to Dropbox.",
	/** Settings row opening help. */
	settingsHelp: "Help",
	settingsHelpDescription: "How to avoid conflicts, and what the plugin does with them.",
} as const;

/** The shape every language's settings strings must have: the keys of `settingsEn`. */
export type SettingsStrings = { readonly [Key in keyof typeof settingsEn]: string };
