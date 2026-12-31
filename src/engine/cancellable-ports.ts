/**
 * The ports as one sync reaches them (sync-cancel.ts): every asynchronous
 * call goes through the sync's `cancel`, so a cancelled sync starts no
 * further step, and an abandoned one changes nothing more, whatever its
 * calls still bring. What a port tells at once, without a step of the
 * sync, passes: settings, capabilities, the time of the last keystroke.
 */
import type { LocalVault } from "./local-vault";
import type { ConfigurationConflictStore, DeviceStore } from "./ports";
import type { Provider } from "./provider";
import type { SyncCancel } from "./sync-cancel";
import type { SyncUi, UiPort } from "./ui-port";

/** `store` for the sync `cancel` guards. */
export function cancellableDeviceStore(store: DeviceStore, { call }: SyncCancel): DeviceStore {
	return {
		loadConnection: () => call(() => store.loadConnection()),
		saveConnection: (connection) => call(() => store.saveConnection(connection)),
		loadSnapshot: () => call(() => store.loadSnapshot()),
		saveSnapshotEntry: (path, entry, base) => call(() => store.saveSnapshotEntry(path, entry, base)),
		removeSnapshotEntry: (path) => call(() => store.removeSnapshotEntry(path)),
		moveSnapshotEntry: (from, to, entry) => call(() => store.moveSnapshotEntry(from, to, entry)),
		loadBase: (path) => call(() => store.loadBase(path)),
		hasSnapshot: () => call(() => store.hasSnapshot()),
		markSnapshotComplete: () => call(() => store.markSnapshotComplete()),
		loadRemoteFeed: () => call(() => store.loadRemoteFeed()),
		saveRemoteFeed: (feed) => call(() => store.saveRemoteFeed(feed)),
		loadKnownSettings: () => call(() => store.loadKnownSettings()),
		saveKnownSettings: (settings) => call(() => store.saveKnownSettings(settings)),
		loadSettingsChange: () => call(() => store.loadSettingsChange()),
		saveSettingsChange: (change) => call(() => store.saveSettingsChange(change)),
		clear: () => call(() => store.clear()),
	};
}

/** `store` for the sync `cancel` guards. */
export function cancellableConflictStore(store: ConfigurationConflictStore, { call }: SyncCancel): ConfigurationConflictStore {
	return {
		keep: (path, data, keptAt) => call(() => store.keep(path, data, keptAt)),
		list: () => call(() => store.list()),
		read: (id) => call(() => store.read(id)),
		remove: (id) => call(() => store.remove(id)),
	};
}

/** `vault` for the sync `cancel` guards. */
export function cancellableVault(vault: LocalVault, { call }: SyncCancel): LocalVault {
	return {
		configDir: vault.configDir,
		list: () => call(() => vault.list()),
		stat: (path) => call(() => vault.stat(path)),
		read: (path) => call(() => vault.read(path)),
		write: (path, data) => call(() => vault.write(path, data)),
		replace: (path, expected, data) => call(() => vault.replace(path, expected, data)),
		createFolder: (path) => call(() => vault.createFolder(path)),
		trash: (path) => call(() => vault.trash(path)),
		rename: (from, to) => call(() => vault.rename(from, to)),
		lastTypedAt: (path) => vault.lastTypedAt(path),
		onChange: (listener) => vault.onChange(listener),
	};
}

/** `provider` for the sync `cancel` guards, the methods of its Capabilities included. */
export function cancellableProvider(provider: Provider, { call }: SyncCancel): Provider {
	const { conditionalWrite, changeFeed, fileMove, folderMove } = provider.capabilities;
	return {
		capabilities: {
			conditionalWrite,
			...(changeFeed === undefined ? {} : { changeFeed: { changes: (cursor) => call(() => changeFeed.changes(cursor)) } }),
			...(fileMove === undefined ? {} : { fileMove: { moveFile: (from, to) => call(() => fileMove.moveFile(from, to)) } }),
			...(folderMove === undefined ? {} : { folderMove: { moveFolder: (from, to) => call(() => folderMove.moveFolder(from, to)) } }),
		},
		nameRules: provider.nameRules,
		maxFileSize: provider.maxFileSize,
		list: () => call(() => provider.list()),
		read: (path) => call(() => provider.read(path)),
		write: (path, data, precondition) => call(() => provider.write(path, data, precondition)),
		delete: (path, precondition) => call(() => provider.delete(path, precondition)),
		createFolder: (path) => call(() => provider.createFolder(path)),
	};
}

/**
 * `ui` for the sync `cancel` guards. Once the sync is cancelled the engine
 * shows the statuses, so the sync's own show nothing, and its prompt open
 * then closes unanswered. Notices and lists tell what the item under way
 * did, so they show until the sync is abandoned.
 */
export function cancellableUi(ui: UiPort, { requested, abandoned, ask }: SyncCancel): SyncUi {
	return {
		showStatus(status) {
			if (!requested.aborted) ui.showStatus(status);
		},
		showNotice(notice) {
			if (!abandoned.aborted) ui.showNotice(notice);
		},
		showSkipped(files) {
			if (!abandoned.aborted) ui.showSkipped(files);
		},
		showConflicts(conflicts) {
			if (!abandoned.aborted) ui.showConflicts(conflicts);
		},
		askDeletions: (prompt) => ask((closed) => ui.askDeletions(prompt, closed)),
		askFirstSync: (preview) => ask((closed) => ui.askFirstSync(preview, closed)),
		askSettingsCollision: (prompt) => ask((closed) => ui.askSettingsCollision(prompt, closed)),
	};
}
