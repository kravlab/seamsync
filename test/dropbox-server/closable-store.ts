/** A store that can stop: what a server needs to end without cutting off a write to the disk. */
import { serialQueue } from "./serial-queue";
import type { DropboxStore } from "./store";

/** A store that serves until it is closed. */
export interface ClosableStore extends DropboxStore {
	/**
	 * Lets the request or approval being served finish, its writes to the
	 * disk included; rejects those that wait behind it and all later ones.
	 */
	close(): Promise<void>;
}

/** Makes `store` closable; nothing else may ask it from then on. */
export function closable(store: DropboxStore): ClosableStore {
	let closed = false;
	/** The store has a queue of its own, but what waits in that one can no longer be stopped: it waits here instead. */
	const queue = serialQueue();
	/** Runs `task` after those before it, unless the store is closed by then. */
	const inTurn = <T>(task: () => Promise<T>): Promise<T> =>
		queue.inTurn(() => {
			if (closed) throw new Error("not served: the server is closing");
			return task();
		});
	return {
		dropbox: store.dropbox,
		accounts: store.accounts,
		serve: (request) => inTurn(() => store.serve(request)),
		approve: (authorizeUrl, accountId) => inTurn(() => store.approve(authorizeUrl, accountId)),
		close: async () => {
			closed = true;
			await queue.idle();
		},
	};
}
