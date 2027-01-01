import type { Provider } from "../../src/engine/provider";
import { DEFAULT_SYNC_WAITS } from "../../src/engine/sync-waits";
import type { HttpClient, HttpRequest } from "../../src/providers/dropbox/http";
import type { DropboxOptions, DropboxTransfers } from "../../src/providers/dropbox/options";
import { createDropboxConnector } from "../../src/providers/dropbox/provider";
import { DEFAULT_REQUEST_LIMIT, type RequestLimit } from "../../src/engine/request-limit";
import { FakeDropbox } from "../fakes/fake-dropbox";
import type { FakeDropboxAccount } from "../fakes/fake-dropbox-account";
import { ManualClock } from "../fakes/manual-clock";
import { ManualScheduler } from "../fakes/manual-scheduler";

/** A fake Dropbox with one account, its Remote "/My vault", and the Provider opened on it. */
export interface DropboxRemote {
	readonly dropbox: FakeDropbox;
	readonly account: FakeDropboxAccount;
	readonly provider: Provider;
	/** Every pause the Provider asked for, in ms, oldest first; none is really waited. */
	readonly waits: readonly number[];
	/** This device's time, which access tokens expire by. */
	readonly clock: ManualClock;
	/** Runs the Request timeout's timers, on `clock`. */
	readonly scheduler: WatchedScheduler;
	/** What the Provider sends its requests through. */
	readonly http: HoldingHttp;
	/** Abandons the sync the Provider was opened for. */
	readonly abandon: () => void;
}

/** How to open the Provider; anything left out is as a new device has it. */
export interface DropboxRemoteOptions {
	/** The per-request limit in bytes; the setting's default if left out. */
	readonly requestLimitBytes?: number;
	/** Called as each pause begins. */
	readonly onWait?: () => void;
}

/** A request left without an answer until the test gives one. */
interface HeldRequest {
	/** Serves it now, however long its sender waited. */
	answer(): void;
	/** Fails it, as a lost network does. */
	fail(): void;
}

/** A `requestUrl` in front of a fake Dropbox that can leave a request without an answer. */
export interface HoldingHttp {
	readonly send: HttpClient;
	/** Every request sent through it, answered or not, oldest first. */
	readonly sent: readonly HttpRequest[];
	/** Leaves the next request to `route` without an answer; resolves once that request is sent. */
	hold(route: string): Promise<HeldRequest>;
}

/** Puts a HoldingHttp in front of `dropbox`. */
export function holdingHttp(dropbox: FakeDropbox): HoldingHttp {
	const sent: HttpRequest[] = [];
	const holds: { readonly route: string; readonly arrived: (held: HeldRequest) => void }[] = [];
	return {
		sent,
		send: (request) => {
			sent.push(request);
			const index = holds.findIndex(({ route }) => request.url.endsWith(`/${route}`));
			const [hold] = index === -1 ? [] : holds.splice(index, 1);
			if (hold === undefined) return dropbox.requestUrl(request);
			return new Promise((resolve, reject) => {
				hold.arrived({
					answer: () => resolve(dropbox.requestUrl(request)),
					fail: () => reject(new Error("connection lost")),
				});
			});
		},
		hold: (route) => new Promise((arrived) => holds.push({ route, arrived })),
	};
}

/** A ManualScheduler that also tells how many tasks are still scheduled. */
export class WatchedScheduler extends ManualScheduler {
	private live = 0;

	/** How many tasks have neither run nor been cancelled. */
	get pending(): number {
		return this.live;
	}

	/** Schedules as ManualScheduler does, counting the task until it runs or is cancelled. */
	override schedule(delayMs: number, task: () => void): () => void {
		let done = false;
		const finish = () => {
			if (!done) this.live -= 1;
			done = true;
		};
		this.live += 1;
		const cancel = super.schedule(delayMs, () => {
			finish();
			task();
		});
		return () => {
			finish();
			cancel();
		};
	}
}

/**
 * What the Dropbox connector and connect step are built from in tests,
 * over `dropbox`; anything in `changes` replaces the default.
 */
export function testDropboxOptions(dropbox: FakeDropbox, clock: ManualClock, changes: Partial<DropboxOptions> = {}): DropboxOptions {
	return testDeviceOptions(dropbox.requestUrl, clock, changes);
}

/**
 * As `testDropboxOptions`, for a device whose requests go through `http`,
 * whatever answers them.
 */
export function testDeviceOptions(http: HttpClient, clock: ManualClock, changes: Partial<DropboxOptions> = {}): DropboxOptions {
	return {
		appKey: "test-app-key",
		http,
		clock,
		transfers: testTransfers(),
		scheduler: new ManualScheduler(clock),
		requestTimeout: () => DEFAULT_SYNC_WAITS.requestTimeout,
		...changes,
	};
}

/**
 * A Per-request limit of `bytes`, which the setting itself would not take
 * unless a whole number of MiB: tests keep their files small.
 */
export function testRequestLimit(bytes: number): RequestLimit {
	return { mebibytes: bytes / (1024 * 1024), bytes };
}

/**
 * Transfer options for tests: the Per-request limit in bytes (the
 * setting's default if left out), and pauses recorded in `waits` instead
 * of waited.
 */
export function testTransfers(requestLimitBytes?: number, waits: number[] = []): DropboxTransfers {
	const limit = requestLimitBytes === undefined ? DEFAULT_REQUEST_LIMIT : testRequestLimit(requestLimitBytes);
	return {
		requestLimit: () => limit,
		wait: (ms) => {
			waits.push(ms);
			return Promise.resolve();
		},
	};
}

/** Opens the Dropbox Provider on the Remote "/My vault" of a new fake account, as a connected device would. */
export async function openDropboxRemote(options: DropboxRemoteOptions = {}): Promise<DropboxRemote> {
	const clock = new ManualClock();
	const dropbox = new FakeDropbox("test-app-key", clock);
	const account = dropbox.addAccount("dbid:account-1");
	account.putFolder("/My vault");
	const waits: number[] = [];
	const recorded = testTransfers(options.requestLimitBytes, waits);
	const transfers: DropboxTransfers = {
		...recorded,
		wait: (ms) => {
			options.onWait?.();
			return recorded.wait(ms);
		},
	};
	const scheduler = new WatchedScheduler(clock);
	const http = holdingHttp(dropbox);
	const connector = createDropboxConnector(testDropboxOptions(dropbox, clock, { http: http.send, transfers, scheduler }));
	const sync = new AbortController();
	const provider = await connector.open(
		{ accountId: account.accountId, remoteRoot: "/My vault", device: { id: "laptop-id", name: "Laptop" } },
		dropbox.issueRefreshToken(account),
		sync.signal,
	);
	return { dropbox, account, provider, waits, clock, scheduler, http, abandon: () => sync.abort() };
}

/** The Per-request limit `listed` opens the Remote with, in bytes. */
export const LIMIT = 1000;

/** A Remote that has listed once, so it holds an access token and the next request is the one a test is about. */
export async function listed(): Promise<DropboxRemote> {
	const remote = await openDropboxRemote({ requestLimitBytes: LIMIT });
	await remote.provider.list();
	return remote;
}
