/**
 * The sync engine: all sync logic, provider-agnostic, reaching the outside
 * world only through its ports (spec, "Architecture and modules", "Sync
 * triggers and lifecycle"). The shell builds one per device with
 * `createSyncEngine`; what it asks of one is in sync-engine.ts. It decides
 * when a sync runs, waits, is held or is cancelled; runSync (sync-run.ts)
 * does the sync itself, under a guard of its own (sync-cancel.ts).
 */
import {
	cancellableConflictStore,
	cancellableDeviceStore,
	cancellableProvider,
	cancellableUi,
	cancellableVault,
} from "./cancellable-ports";
import { ConnectionChanged, boundToEpoch } from "./connection-epoch";
import { detailField } from "./failure-detail";
import { ownWritesTo } from "./own-writes";
import type { VaultRename } from "./renames";
import { providerSecretId, type Connection, type EnginePorts } from "./ports";
import { ProviderError, isSyncable } from "./provider";
import { pauseForReconnect } from "./reconnect-pause";
import { beginFirstSync, updateDeviceRecord } from "./first-sync";
import { conflictsOf } from "./conflicts";
import { readRemoteSettings, type RemoteSettings } from "./remote-metadata";
import { applySettingsChange, sameSettings } from "./settings-change";
import { statusOf, type SyncFailureCause, type SyncStatus } from "./status";
import { SyncCancelled, createSyncCancel, type SyncCancel } from "./sync-cancel";
import type { StartedEngine, SyncEngine, SyncSource } from "./sync-engine";
import { runSync } from "./sync-run";
import type { SyncSnapshot } from "./sync-snapshot";
import { heldStatus, type Hold } from "./hold";
import { timerOn } from "./timer";

/** First backoff wait after a transient failure, in milliseconds. */
const INITIAL_BACKOFF_MS = 5_000;

/** Longest backoff wait between transient retries, in milliseconds (5 min). */
const MAX_BACKOFF_MS = 5 * 60 * 1_000;

/** What a trigger asks for: a sync, or a Full reconcile, which lists the Remote in full. */
type SyncKind = "sync" | "reconcile";

/** A sync under way and what follows it. */
interface Run {
	/** Settles when this sync and its follow-ups are done. */
	done: Promise<void>;
	/** What this sync is; a reconcile request before it lists the Remote upgrades it. */
	kind: SyncKind;
	/**
	 * Whether it has begun to list the vault and the Remote: a trigger
	 * before that joins it, one after needs a follow-up.
	 */
	listing: boolean;
	/** The sync to run after this one, a Full reconcile if any trigger asked for one. */
	followUp: SyncKind | undefined;
	/** Cancels this sync, while it shows Syncing… or is being cancelled. */
	cancel: SyncCancel | undefined;
}

/** Sync failed for `cause`, on `error`, with its detail when it has one to tell. */
function failedOn(cause: SyncFailureCause, error: unknown): SyncStatus {
	return { state: "syncFailed", cause, ...detailField(error) };
}

/** Builds a sync engine over `ports`. */
export function createSyncEngine(ports: EnginePorts): SyncEngine {
	const {
		deviceStore,
		secretStore,
		configurationConflicts,
		providers,
		vault,
		clock,
		scheduler,
		ui,
		schedule,
		cancelWait,
		deletionGuard,
		configurationCategories,
		pluginDir,
		pluginId,
		newDeviceId,
		epoch,
		reportError,
	} = ports;
	/** The sync running now, if any. */
	let running: Run | undefined;
	/** The Connection epoch the hold and the rename hints belong to; Disconnect moves past it. */
	let stateEpoch = epoch.current();
	/** The vault writes of the sync started last; their change hints are not edits. */
	let ownWrites = ownWritesTo(vault);
	let backoffAttempt = 0;
	/** What holds sync until the user asks for one, if anything. */
	let held: Hold | undefined;
	/** How many syncs the user has asked for; a hold is not set over a request made while its prompt was open. */
	let userRequests = 0;
	/**
	 * The user's renames in the vault since the last completed sync, in
	 * order: hints for finding renames, in memory only.
	 */
	const renameHints: VaultRename[] = [];
	/** How many conflicts reports have started, so a late one does not replace a newer one. */
	let conflictReports = 0;
	/** The kept configuration versions the user chose to restore, in order, for the next sync to write back. */
	const restores: string[] = [];
	let stopped = false;
	const isStopped = (): boolean => stopped;
	const editPause = timerOn(scheduler, isStopped);
	const poll = timerOn(scheduler, isStopped);
	const retry = timerOn(scheduler, isStopped);
	/** Ends the Cancel wait of the sync being cancelled. */
	const abandonment = timerOn(scheduler, isStopped);

	/**
	 * Shows the conflicts `snapshot` records, the stored Sync snapshot when
	 * none is given, with the kept configuration versions. A report that
	 * finishes after one started later is stale and not shown, nor is one
	 * that finishes once `stillShown` says its Connection was disconnected.
	 */
	async function showConflicts(snapshot?: SyncSnapshot, stillShown: () => boolean = () => true): Promise<void> {
		conflictReports += 1;
		const report = conflictReports;
		const [shown, kept] = await Promise.all([snapshot ?? deviceStore.loadSnapshot(), configurationConflicts.list()]);
		if (report === conflictReports && stillShown()) ui.showConflicts(conflictsOf(shown, kept));
	}

	/** Schedules the next periodic poll. */
	function scheduleNextPoll(): void {
		poll.schedule(schedule().pollInterval.ms, () => {
			scheduleNextPoll();
			syncOnItsOwn();
		});
	}

	/**
	 * Drops what the engine kept in memory for a Connection since
	 * disconnected: a hold, which the next Connection must not inherit; the
	 * restores asked for, of versions kept under that Connection; the
	 * backoff of its failures; and the rename hints, which name paths of
	 * the Remote left. The hints can do no harm anyway, since Disconnect
	 * cleared the Sync snapshot they are matched against: dropping them is
	 * defensive only.
	 */
	function forgetDisconnected(): void {
		if (epoch.isCurrent(stateEpoch)) return;
		stateEpoch = epoch.current();
		held = undefined;
		restores.length = 0;
		backoffAttempt = 0;
		renameHints.length = 0;
	}

	/**
	 * One sync of `run`, from reading the Connection to the final status. It
	 * belongs to the Connection epoch it starts in. Once it shows Syncing…
	 * it runs under a cancel of its own; however a cancelled sync ends, the
	 * engine then holds sync until the user asks for one, unless Disconnect
	 * ended the Connection meanwhile and with it everything that belongs to
	 * it.
	 */
	async function syncOnce(run: Run): Promise<void> {
		forgetDisconnected();
		const runEpoch = epoch.current();
		const connection = await deviceStore.loadConnection();
		if (connection === null) {
			ui.showStatus({ state: "notConnected" });
			return;
		}
		if (connection.reconnectNeeded === true) {
			ui.showStatus({ state: "reconnectNeeded" });
			return;
		}
		if (held !== undefined) {
			ui.showStatus(heldStatus(held));
			return;
		}
		const cancel = createSyncCancel(reportError);
		run.cancel = cancel;
		ui.showStatus({ state: "syncing" });
		try {
			await cancel.settled(syncConnected(run, connection, cancel, runEpoch));
		} finally {
			run.cancel = undefined;
			abandonment.cancel();
			if (cancel.requested.aborted && epoch.isCurrent(runEpoch)) {
				held = "cancelled";
				run.followUp = undefined;
				ui.showStatus(heldStatus(held));
			}
		}
	}

	/**
	 * The sync of `run` over `connection`, from logging in to the final
	 * status. Its ports go through `cancel` (cancellable-ports.ts), and its
	 * writes to this device's state through a store bound to `runEpoch`, the
	 * Connection epoch it started in; both are checked after each wait that
	 * ends in something kept in memory and after each prompt answered. Once
	 * it is cancelled, or Disconnect has moved past the epoch, it ends
	 * showing nothing more, since the cancel or Disconnect sets what to
	 * show; a bug is still thrown.
	 */
	async function syncConnected(run: Run, connection: Connection, cancel: SyncCancel, runEpoch: number): Promise<void> {
		/** Whether the epoch is still the one this sync started in. */
		const inRunEpoch = (): boolean => epoch.isCurrent(runEpoch);
		/** Throws once Disconnect or the cancel ended this sync. */
		const check = (): void => {
			if (!inRunEpoch()) throw new ConnectionChanged();
			cancel.check();
		};
		const store = cancellableDeviceStore(boundToEpoch(deviceStore, epoch, runEpoch), cancel);
		const syncUi = cancellableUi(ui, cancel);
		/** Pauses sync until the user logs in again, after the login with `refused`: one step, finished once begun. */
		const pauseFor = async (refused: string | null): Promise<void> => {
			const reconnect = { deviceStore: store, secretStore, providerId: providers.providerId, ui: syncUi };
			for (const login of cancel.each([refused])) if (await pauseForReconnect(login, reconnect)) run.followUp ??= "sync";
		};
		ownWrites = ownWritesTo(vault);
		const userRequestsBefore = userRequests;
		// Renames reported from now on are for the next sync.
		const hints = [...renameHints];
		/** The secret this sync logs in with, for telling a refused login from one replaced meanwhile. */
		let secret: string | null = null;
		try {
			const login = secretStore.getSecret(providerSecretId(providers.providerId));
			secret = login;
			// A Connection without its secret cannot reach the Remote; only a new login restores it.
			if (login === null) return await pauseFor(login);
			const provider = cancellableProvider(await cancel.call(() => providers.open(connection, login, cancel.abandoned)), cancel);
			if (!isSyncable(provider)) {
				syncUi.showStatus({ state: "syncFailed", cause: "unsupportedProvider" });
				return;
			}
			// Shared settings this device cannot read could classify files differently from other devices.
			const stored = await readRemoteSettings(provider);
			if (stored === null) {
				syncUi.showStatus({ state: "syncFailed", cause: "unreadableSettings" });
				return;
			}
			run.listing = true;
			// A settings change asked for from now on is for the follow-up sync.
			const applied = await applySettingsChange(provider, store, syncUi, stored, check);
			if (applied.kind === "unreadable") {
				syncUi.showStatus({ state: "syncFailed", cause: "unreadableSettings" });
				return;
			}
			if (applied.kind === "held") {
				// A sync the user asked for meanwhile runs next and asks again.
				if (userRequests === userRequestsBefore) held = "settingsCollision";
				syncUi.showStatus(heldStatus("settingsCollision"));
				return;
			}
			const { settings } = applied;
			// Restores asked for from now on are for the follow-up sync.
			const restoring = [...restores];
			const isFirstSync = !(await store.hasSnapshot());
			const result = await runSync({
				provider,
				vault: cancellableVault(ownWrites.vault, cancel),
				deviceStore: store,
				configurationConflicts: cancellableConflictStore(configurationConflicts, cancel),
				settings,
				device: connection.device,
				clock,
				ui: syncUi,
				reconcile: run.kind === "reconcile",
				editPauseMs: schedule().editPause.ms,
				guard: deletionGuard(),
				configuration: { layout: { configDir: vault.configDir, pluginDir, pluginId }, categories: configurationCategories() },
				renameHints: hints,
				restores: restoring,
				steps: { each: cancel.each, check },
				...(isFirstSync ? { firstSync: { begin: () => beginFirstSync(store, provider, newDeviceId, clock) } } : {}),
			});
			check();
			backoffAttempt = 0;
			restores.splice(0, restoring.length);
			syncUi.showSkipped(result.skipped);
			await cancel.call(() => showConflicts(result.snapshot, () => inRunEpoch() && !cancel.abandoned.aborted));
			check();
			if (result.held !== undefined) {
				// A sync the user asked for meanwhile runs next and asks again.
				if (userRequests === userRequestsBefore) held = result.held;
				syncUi.showStatus(heldStatus(result.held));
				return;
			}
			if (result.firstSync !== undefined) {
				await store.markSnapshotComplete();
				syncUi.showNotice({ kind: "firstSyncDone", ...result.firstSync });
			}
			await updateDeviceRecord(store, provider);
			check();
			renameHints.splice(0, hints.length);
			syncUi.showStatus({ state: "synced" });
			if (result.nextPostEditPauseMs !== undefined) {
				editPause.schedule(result.nextPostEditPauseMs, () => syncOnItsOwn());
			}
		} catch (error) {
			if (error instanceof ConnectionChanged || error instanceof SyncCancelled) throw error;
			if (!(error instanceof ProviderError)) {
				if (inRunEpoch()) syncUi.showStatus(failedOn("bug", error));
				throw error;
			}
			check();
			if (error.failure.category === "auth") return pauseFor(secret);
			if (error.failure.category === "transient") {
				syncUi.showStatus({ state: "offline" });
				const delayMs = Math.min(MAX_BACKOFF_MS, INITIAL_BACKOFF_MS * 2 ** backoffAttempt);
				backoffAttempt += 1;
				retry.schedule(delayMs, () => syncOnItsOwn());
				return;
			}
			syncUi.showStatus(failedOn(error.failure.category, error));
			if (error.failure.category === "throttled") {
				retry.schedule(error.failure.retryAfterMs, () => syncOnItsOwn());
			}
		}
	}

	/**
	 * Starts an automatic sync that no caller waits for: a bug it hits,
	 * shown as Sync failed already, goes to `reportError`, not into an
	 * unhandled rejection.
	 */
	function syncOnItsOwn(): void {
		trigger("sync").catch((error: unknown) => reportError(error));
	}

	/**
	 * Starts a sync of `kind`, or joins the one running: before it lists,
	 * it simply becomes `kind` if that is a reconcile; after, every trigger
	 * collapses into one follow-up sync, a Full reconcile if any of them
	 * asked for one. A sync of a Connection since disconnected is never
	 * joined, only followed. A trigger from the `user` lifts the hold; one
	 * while the sync is being cancelled comes to nothing, since the cancel
	 * drops the follow-up and sets its own hold.
	 */
	function trigger(kind: SyncKind, source: SyncSource = "automatic"): Promise<void> {
		if (source === "user") {
			held = undefined;
			userRequests += 1;
		}
		retry.cancel();
		editPause.cancel();
		if (running !== undefined) {
			if (!running.listing && epoch.isCurrent(stateEpoch)) {
				if (kind === "reconcile") running.kind = kind;
			} else if (running.followUp !== "reconcile") {
				running.followUp = kind;
			}
			return running.done;
		}
		const run: Run = { done: Promise.resolve(), kind, listing: false, followUp: undefined, cancel: undefined };
		running = run;
		run.done = (async () => {
			try {
				for (;;) {
					await syncOnce(run);
					if (run.followUp === undefined) return;
					run.kind = run.followUp;
					run.followUp = undefined;
					run.listing = false;
				}
			} finally {
				running = undefined;
			}
		})();
		return run.done;
	}

	return {
		start(): StartedEngine {
			stopped = false;
			const unsubscribeVault = vault.onChange((hint) => {
				if (hint.kind === "renamed" && !ownWrites.isOwnRename(hint.oldPath, hint.path)) {
					renameHints.push({ from: hint.oldPath, to: hint.path });
				}
				if (!ownWrites.underWay()) editPause.schedule(schedule().editPause.ms, () => syncOnItsOwn());
			});
			scheduleNextPoll();
			const stop = (): void => {
				stopped = true;
				unsubscribeVault();
				editPause.cancel();
				poll.cancel();
				retry.cancel();
				abandonment.cancel();
			};
			const opened = (async () => {
				const connection = await deviceStore.loadConnection();
				ui.showStatus(statusOf(connection));
				if (connection === null) return;
				// What is known from earlier syncs shows at once, without holding up this sync, which may not finish.
				const outcomes = await Promise.allSettled([showConflicts(), stopped ? Promise.resolve() : trigger("sync")]);
				for (const outcome of outcomes) if (outcome.status === "rejected") throw outcome.reason;
			})();
			return { stop, opened };
		},

		sync(source: SyncSource = "user"): Promise<void> {
			return trigger("sync", source);
		},

		reconcile(): Promise<void> {
			return trigger("reconcile", "user");
		},

		cancel(): void {
			const cancel = running?.cancel;
			if (cancel === undefined || cancel.requested.aborted || !epoch.isCurrent(stateEpoch)) return;
			cancel.request();
			abandonment.schedule(cancelWait().ms, cancel.abandon);
			ui.showStatus({ state: "cancelling" });
		},

		restoreConfiguration(id: string): Promise<void> {
			restores.push(id);
			return trigger("sync", "user");
		},

		async changeSettings(base: RemoteSettings, wanted: RemoteSettings): Promise<void> {
			const alreadyPaused = held === "cancelled";
			const pending = await deviceStore.loadSettingsChange();
			const joined = pending !== null && sameSettings(base, pending.wanted);
			await deviceStore.saveSettingsChange({ base: joined ? pending.base : base, wanted });
			// A cancel under way at the call, or one since, paused sync: the change waits for the next.
			if (held === "cancelled" && !alreadyPaused) return;
			return trigger("sync", "user");
		},
	};
}
