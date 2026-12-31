/**
 * The cancel of one sync (glossary, "Cancelled sync", "Cancel wait"): the
 * guard every sync runs under, separate from the Connection epoch, which
 * only Disconnect moves. It knows two moments:
 * - requested: the user cancelled the sync. No further step starts, but
 *   the item under way in `each`, a file being moved, goes on to its end;
 * - abandoned: the Cancel wait is over. Nothing goes on at all, and what
 *   a call still brings is ignored.
 *
 * The ports a sync reaches go through it (cancellable-ports.ts), and the
 * engine waits for the sync through `settled`.
 */
import { ConnectionChanged } from "./connection-epoch";
import { ProviderError } from "./provider";

/** Thrown in a cancelled sync in place of its next step, so it ends without a word. */
export class SyncCancelled extends Error {
	constructor() {
		super("the sync was cancelled");
		this.name = "SyncCancelled";
	}
}

/** What the steps of a sync check themselves; everything else is guarded by its ports. */
export interface SyncSteps {
	/** Throws once the sync must not go on. */
	readonly check: () => void;
	/**
	 * `items`, for a loop that finishes each one it starts: throws
	 * `SyncCancelled` before the next item once the sync is cancelled, and
	 * lets the calls of the item under way pass until it is done.
	 */
	readonly each: <T>(items: Iterable<T>) => Iterable<T>;
}

/** The cancel of one sync, held by the engine and by the ports the sync calls. */
export interface SyncCancel extends SyncSteps {
	/** Aborted once the sync is cancelled. */
	readonly requested: AbortSignal;
	/** Aborted once the sync is abandoned. */
	readonly abandoned: AbortSignal;
	/** Cancels the sync. */
	readonly request: () => void;
	/** Abandons the cancelled sync: the Cancel wait is over. */
	readonly abandon: () => void;
	/**
	 * Runs `work`, one asynchronous call of the sync into a port. Once the
	 * sync is cancelled it is refused with `SyncCancelled`, unless an item
	 * of `each` or the step of `whole` is under way; once abandoned it
	 * always is, and a call that settles only then rejects with
	 * `SyncCancelled`, whatever it brings.
	 */
	readonly call: <T>(work: () => Promise<T>) => Promise<T>;
	/**
	 * Asks the user through `prompt`, which gets the signal to close at, and
	 * resolves with the answer. On the cancel it rejects with
	 * `SyncCancelled` at once, without waiting for the prompt to close.
	 */
	readonly ask: <T>(prompt: (closed: AbortSignal) => Promise<T>) => Promise<T>;
	/**
	 * Runs `work`, one step of several calls that is finished once begun, as
	 * an item of `each` is: refused with `SyncCancelled` once the sync is
	 * cancelled, but a cancel that comes midway lets its calls pass.
	 */
	readonly whole: <T>(work: () => Promise<T>) => Promise<T>;
	/**
	 * Settles as `work`, the whole sync, does, or at once when the sync is
	 * abandoned; one stopped by its cancel or by Disconnect, with
	 * `SyncCancelled` or `ConnectionChanged`, has simply ended. `work` can
	 * still fail after the abandonment: a bug is reported then, a failure of
	 * the provider means nothing any more.
	 */
	readonly settled: (work: Promise<void>) => Promise<void>;
}

/**
 * The guard of a new sync.
 *
 * @param reportError takes a bug an abandoned sync hits, which no caller waits for
 */
export function createSyncCancel(reportError: (error: unknown) => void): SyncCancel {
	const cancellation = new AbortController();
	const requested = cancellation.signal;
	const abandonment = new AbortController();
	const abandoned = abandonment.signal;
	/** Whether an item of `each`, or the step of `whole`, is under way. */
	let itemUnderWay = false;

	/** Throws `SyncCancelled` once the sync is cancelled. */
	function check(): void {
		if (requested.aborted) throw new SyncCancelled();
	}

	/** Settles as `work` does, but for the failures `settled` takes for a sync that ended. */
	async function ended(work: Promise<void>): Promise<void> {
		try {
			await work;
		} catch (error) {
			if (error instanceof SyncCancelled || error instanceof ConnectionChanged) return;
			if (!abandoned.aborted) throw error;
			if (!(error instanceof ProviderError)) reportError(error);
		}
	}

	return {
		requested,
		abandoned,
		request() {
			cancellation.abort();
		},
		abandon() {
			abandonment.abort();
		},
		check,
		*each(items) {
			try {
				for (const item of items) {
					check();
					itemUnderWay = true;
					yield item;
					itemUnderWay = false;
				}
			} finally {
				itemUnderWay = false;
			}
		},
		async call(work) {
			if (abandoned.aborted) throw new SyncCancelled();
			if (!itemUnderWay) check();
			try {
				const answer = await work();
				if (!abandoned.aborted) return answer;
			} catch (error) {
				if (!abandoned.aborted) throw error;
			}
			throw new SyncCancelled();
		},
		async ask(prompt) {
			check();
			return new Promise((resolve, reject) => {
				requested.addEventListener("abort", () => reject(new SyncCancelled()), { once: true });
				prompt(requested).then(resolve, reject);
			});
		},
		async whole(work) {
			check();
			itemUnderWay = true;
			try {
				return await work();
			} finally {
				itemUnderWay = false;
			}
		},
		settled(work) {
			const givenUp = new Promise<void>((resolve) => abandoned.addEventListener("abort", () => resolve(), { once: true }));
			return Promise.race([ended(work), givenUp]);
		},
	};
}
