import {
	providerSecretId,
	type ConfigurationConflictStore,
	type Connection,
	type DeviceStore,
	type KeptConfiguration,
	type EnginePorts,
	type ProviderConnector,
	type RemoteFeed,
	type SecretStore,
} from "../../src/engine/ports";
import { DEFAULT_CONFIGURATION_CATEGORIES, type ConfigurationCategories } from "../../src/engine/configuration";
import { createConnectionEpoch, type ConnectionEpoch } from "../../src/engine/connection-epoch";
import { DEFAULT_DELETION_GUARD, type DeletionGuardSettings } from "../../src/engine/deletion-guard";
import type { LocalVault, VaultPath } from "../../src/engine/local-vault";
import { DEFAULT_REMOTE_SETTINGS, METADATA_FOLDER, SETTINGS_PATH, encodeSettings } from "../../src/engine/remote-metadata";
import type { Provider } from "../../src/engine/provider";
import type { RemoteSettings } from "../../src/engine/remote-metadata";
import type { SettingsChange } from "../../src/engine/settings-change";
import { DEFAULT_SYNC_SCHEDULE, type SecondsSetting, type SyncSchedule } from "../../src/engine/sync-schedule";
import type { SnapshotEntry, SyncSnapshot } from "../../src/engine/sync-snapshot";
import { DEFAULT_SYNC_WAITS } from "../../src/engine/sync-waits";
import type { FakeProvider } from "./fake-provider";
import type { FakeRemote } from "./fake-remote";
import { FakeVault } from "./fake-vault";
import { CrashPoints } from "./crash-points";
import { ManualClock } from "./manual-clock";
import { ManualScheduler } from "./manual-scheduler";
import { RecordingUi } from "./recording-ui";

/** The provider id of a test device's ProviderConnector. */
export const TEST_PROVIDER_ID = "fake-service";

/** A Device store in memory, holding at most one Connection, its Sync snapshot and Bases. */
export class InMemoryDeviceStore implements DeviceStore {
	/** The Sync snapshot, by vault path. */
	readonly snapshot = new Map<VaultPath, SnapshotEntry>();
	/** The Base of each text file, by vault path. */
	readonly bases = new Map<VaultPath, ArrayBuffer>();
	/** The Remote change-feed state from the last completed sync, if any. */
	remoteFeed: RemoteFeed | null = null;
	/** Whether a First sync completed the snapshot. */
	snapshotComplete = false;
	/** The shared Remote settings the last sync read, if any. */
	knownSettings: RemoteSettings | null = null;
	/** The change of the shared Remote settings waiting for a sync, if any. */
	settingsChange: SettingsChange | null = null;

	/** @param connection this device's Connection, or null for none */
	constructor(public connection: Connection | null = null) {}

	loadConnection(): Promise<Connection | null> {
		return Promise.resolve(this.connection);
	}

	saveConnection(connection: Connection): Promise<void> {
		this.connection = connection;
		return Promise.resolve();
	}

	loadSnapshot(): Promise<SyncSnapshot> {
		return Promise.resolve(new Map(this.snapshot));
	}

	saveSnapshotEntry(path: VaultPath, entry: SnapshotEntry, base: ArrayBuffer | null): Promise<void> {
		this.snapshot.set(path, entry);
		if (base === null) this.bases.delete(path);
		else this.bases.set(path, base.slice(0));
		return Promise.resolve();
	}

	removeSnapshotEntry(path: VaultPath): Promise<void> {
		this.snapshot.delete(path);
		this.bases.delete(path);
		return Promise.resolve();
	}

	moveSnapshotEntry(from: VaultPath, to: VaultPath, entry: SnapshotEntry): Promise<void> {
		const base = this.bases.get(from);
		this.snapshot.delete(from);
		this.bases.delete(from);
		this.snapshot.set(to, entry);
		if (base === undefined) this.bases.delete(to);
		else this.bases.set(to, base);
		return Promise.resolve();
	}

	loadBase(path: VaultPath): Promise<ArrayBuffer | null> {
		return Promise.resolve(this.bases.get(path)?.slice(0) ?? null);
	}

	/**
	 * Loses the Sync snapshot, its Bases and the Remote feed state, as
	 * cleared site data or an unknown format version would, keeping the
	 * Connection.
	 */
	loseSnapshot(): void {
		this.snapshot.clear();
		this.bases.clear();
		this.remoteFeed = null;
		this.snapshotComplete = false;
	}

	hasSnapshot(): Promise<boolean> {
		return Promise.resolve(this.snapshotComplete);
	}

	markSnapshotComplete(): Promise<void> {
		this.snapshotComplete = true;
		return Promise.resolve();
	}

	loadRemoteFeed(): Promise<RemoteFeed | null> {
		return Promise.resolve(this.remoteFeed === null ? null : { ...this.remoteFeed, entries: [...this.remoteFeed.entries] });
	}

	saveRemoteFeed(feed: RemoteFeed | null): Promise<void> {
		this.remoteFeed = feed === null ? null : { ...feed, entries: [...feed.entries] };
		return Promise.resolve();
	}

	loadKnownSettings(): Promise<RemoteSettings | null> {
		return Promise.resolve(this.knownSettings);
	}

	saveKnownSettings(settings: RemoteSettings): Promise<void> {
		this.knownSettings = settings;
		return Promise.resolve();
	}

	loadSettingsChange(): Promise<SettingsChange | null> {
		return Promise.resolve(this.settingsChange);
	}

	saveSettingsChange(change: SettingsChange | null): Promise<void> {
		this.settingsChange = change;
		return Promise.resolve();
	}

	clear(): Promise<void> {
		this.connection = null;
		this.snapshot.clear();
		this.bases.clear();
		this.remoteFeed = null;
		this.snapshotComplete = false;
		this.knownSettings = null;
		this.settingsChange = null;
		return Promise.resolve();
	}
}

/** A configuration conflict store in memory; ids count up from `kept-1`. */
class InMemoryConfigurationConflicts implements ConfigurationConflictStore {
	/** Every kept version with its bytes, oldest first. */
	private readonly kept: { readonly version: KeptConfiguration; readonly data: ArrayBuffer }[] = [];
	private nextId = 1;

	keep(path: VaultPath, data: ArrayBuffer, keptAt: number): Promise<KeptConfiguration> {
		const version = { id: `kept-${this.nextId}`, path, keptAt };
		this.nextId += 1;
		this.kept.push({ version, data: data.slice(0) });
		return Promise.resolve(version);
	}

	/** Newest first: by time kept, the later kept first among the same time. */
	list(): Promise<readonly KeptConfiguration[]> {
		return Promise.resolve(
			this.kept
				.map(({ version }) => version)
				.reverse()
				.sort((a, b) => b.keptAt - a.keptAt),
		);
	}

	read(id: string): Promise<ArrayBuffer | null> {
		return Promise.resolve(this.kept.find(({ version }) => version.id === id)?.data.slice(0) ?? null);
	}

	remove(id: string): Promise<void> {
		const index = this.kept.findIndex(({ version }) => version.id === id);
		if (index !== -1) this.kept.splice(index, 1);
		return Promise.resolve();
	}
}

/** A Secret store in memory. */
export class InMemorySecretStore implements SecretStore {
	private readonly secrets = new Map<string, string>();

	getSecret(id: string): string | null {
		return this.secrets.get(id) ?? null;
	}

	setSecret(id: string, secret: string): void {
		this.secrets.set(id, secret);
	}

	deleteSecret(id: string): void {
		this.secrets.delete(id);
	}
}

/** One simulated device: its fakes and the ports built from them. */
export interface TestDevice {
	/**
	 * Where the device can crash: its provider's operations and the engine's
	 * vault writes and Device store saves, counted together.
	 */
	readonly crash: CrashPoints;
	/** The device's one Provider on the Remote, which tests steer (faults, crashes). */
	readonly provider: FakeProvider;
	readonly vault: FakeVault;
	readonly deviceStore: InMemoryDeviceStore;
	readonly secretStore: InMemorySecretStore;
	readonly configurationConflicts: InMemoryConfigurationConflicts;
	readonly clock: ManualClock;
	readonly scheduler: ManualScheduler;
	readonly ui: RecordingUi;
	/** The device's schedule settings; tests may replace it at any time. */
	schedule: SyncSchedule;
	/** The device's Cancel wait; tests may replace it at any time. */
	cancelWait: SecondsSetting;
	/** The device's Deletion guard thresholds; tests may replace them at any time. */
	deletionGuard: DeletionGuardSettings;
	/** The configuration categories the device syncs, none at first; tests may replace them at any time. */
	configurationCategories: ConfigurationCategories;
	/** This plugin's own folder in the device's configuration folder. */
	readonly pluginDir: string;
	/** The Connection epoch the engine reads; a connection service built for the device shares it. */
	readonly epoch: ConnectionEpoch;
	/** Every error the engine reported of a sync no caller waited for, oldest first. */
	readonly errors: unknown[];
	readonly ports: EnginePorts;
}

/** How a test device is set up. */
export interface TestDeviceOptions {
	/** The vault's configuration folder; FakeVault's default when absent. */
	readonly configDir?: string;
}

/**
 * Builds a device whose provider opens on `remote`, always as the same
 * FakeProvider, so faults a test injects reach the engine. Several devices
 * built on one FakeRemote sync the same Remote. The device has no
 * Connection; `connectTestDevice` gives it one. This plugin's folder is
 * `plugins/seamsync` in the configuration folder, as Obsidian installs it.
 */
export function createTestDevice(remote: FakeRemote, options: TestDeviceOptions = {}): TestDevice {
	const clock = new ManualClock();
	const vault = new FakeVault({ clock, ...(options.configDir === undefined ? {} : { configDir: options.configDir }) });
	const pluginId = "seamsync";
	const pluginDir = `${vault.configDir}/plugins/${pluginId}`;
	const deviceStore = new InMemoryDeviceStore();
	const secretStore = new InMemorySecretStore();
	const configurationConflicts = new InMemoryConfigurationConflicts();
	const scheduler = new ManualScheduler(clock);
	const ui = new RecordingUi();
	const crash = new CrashPoints();
	const epoch = createConnectionEpoch();
	const errors: unknown[] = [];
	const provider = remote.openProvider(crash);
	const providers: ProviderConnector = {
		providerId: TEST_PROVIDER_ID,
		open: (): Promise<Provider> => Promise.resolve(provider),
	};
	const device: TestDevice = {
		crash,
		provider,
		vault,
		deviceStore,
		secretStore,
		configurationConflicts,
		clock,
		scheduler,
		ui,
		schedule: DEFAULT_SYNC_SCHEDULE,
		cancelWait: DEFAULT_SYNC_WAITS.cancelWait,
		deletionGuard: DEFAULT_DELETION_GUARD,
		configurationCategories: DEFAULT_CONFIGURATION_CATEGORIES,
		pluginDir,
		epoch,
		errors,
		ports: {
			providers,
			vault: crashingVault(vault, crash),
			deviceStore: crashingDeviceStore(deviceStore, crash),
			secretStore,
			configurationConflicts: crashingConfigurationConflicts(configurationConflicts, crash),
			clock,
			scheduler,
			ui,
			schedule: () => device.schedule,
			cancelWait: () => device.cancelWait,
			deletionGuard: () => device.deletionGuard,
			configurationCategories: () => device.configurationCategories,
			pluginDir,
			pluginId,
			newDeviceId: () => crypto.randomUUID(),
			epoch,
			reportError: (error) => errors.push(error),
		},
	};
	return device;
}

/**
 * Builds a device on `remote` as `createTestDevice` does with `options`,
 * already connected as the device named `name`, with its login secret
 * stored. A Remote without shared settings gets the defaults, as
 * connecting writes them.
 */
export function connectTestDevice(remote: FakeRemote, name: string, options: TestDeviceOptions = {}): TestDevice {
	const device = createTestDevice(remote, options);
	if (remote.get(SETTINGS_PATH) === undefined) {
		remote.put(METADATA_FOLDER, { kind: "folder" });
		remote.put(SETTINGS_PATH, {
			kind: "file",
			data: encodeSettings(DEFAULT_REMOTE_SETTINGS),
			revision: remote.nextRevision(),
		});
	}
	device.deviceStore.connection = { accountId: "account", remoteRoot: "", device: { id: `${name}-id`, name } };
	device.secretStore.setSecret(providerSecretId(TEST_PROVIDER_ID), `${name}-secret`);
	return device;
}

/** `vault` as the engine sees it, each write, and each read once counted, a step the device can crash at. */
function crashingVault(vault: FakeVault, crash: CrashPoints): LocalVault {
	return {
		configDir: vault.configDir,
		list: () => crash.read("vault list", () => vault.list()),
		stat: (path) => crash.read(`vault stat ${path}`, () => vault.stat(path)),
		read: (path) => crash.read(`vault read ${path}`, () => vault.read(path)),
		write: (path, data) => crash.step(`vault write ${path}`, () => vault.write(path, data)),
		replace: (path, expected, data) => crash.step(`vault replace ${path}`, () => vault.replace(path, expected, data)),
		createFolder: (path) => crash.step(`vault createFolder ${path}`, () => vault.createFolder(path)),
		trash: (path) => crash.step(`vault trash ${path}`, () => vault.trash(path)),
		rename: (from, to) => crash.step(`vault rename ${from}`, () => vault.rename(from, to)),
		lastTypedAt: (path) => vault.lastTypedAt(path),
		onChange: (listener) => vault.onChange(listener),
	};
}

/** `store` as the engine sees it, each keep and removal, and each read once counted, a step the device can crash at. */
function crashingConfigurationConflicts(store: InMemoryConfigurationConflicts, crash: CrashPoints): ConfigurationConflictStore {
	return {
		keep: (path, data, keptAt) => crash.step(`keep configuration ${path}`, () => store.keep(path, data, keptAt)),
		list: () => crash.read("list kept configurations", () => store.list()),
		read: (id) => crash.read(`read kept configuration ${id}`, () => store.read(id)),
		remove: (id) => crash.step(`remove kept configuration ${id}`, () => store.remove(id)),
	};
}

/** `store` as the engine sees it, each save, and each load once counted, a step the device can crash at. */
function crashingDeviceStore(store: InMemoryDeviceStore, crash: CrashPoints): DeviceStore {
	return {
		loadConnection: () => store.loadConnection(),
		saveConnection: (connection) => crash.step("save Connection", () => store.saveConnection(connection)),
		loadSnapshot: () => crash.read("load snapshot", () => store.loadSnapshot()),
		saveSnapshotEntry: (path, entry, base) =>
			crash.step(`save snapshot entry ${path}`, () => store.saveSnapshotEntry(path, entry, base)),
		removeSnapshotEntry: (path) => crash.step(`remove snapshot entry ${path}`, () => store.removeSnapshotEntry(path)),
		moveSnapshotEntry: (from, to, entry) => crash.step(`move snapshot entry ${from}`, () => store.moveSnapshotEntry(from, to, entry)),
		loadBase: (path) => crash.read(`load Base ${path}`, () => store.loadBase(path)),
		hasSnapshot: () => crash.read("check for a snapshot", () => store.hasSnapshot()),
		markSnapshotComplete: () => crash.step("mark snapshot complete", () => store.markSnapshotComplete()),
		loadRemoteFeed: () => crash.read("load Remote feed", () => store.loadRemoteFeed()),
		saveRemoteFeed: (feed) => crash.step("save Remote feed", () => store.saveRemoteFeed(feed)),
		loadKnownSettings: () => crash.read("load known settings", () => store.loadKnownSettings()),
		saveKnownSettings: (settings) => crash.step("save known settings", () => store.saveKnownSettings(settings)),
		loadSettingsChange: () => crash.read("load settings change", () => store.loadSettingsChange()),
		saveSettingsChange: (change) => crash.step("save settings change", () => store.saveSettingsChange(change)),
		clear: () => crash.step("clear Device store", () => store.clear()),
	};
}
