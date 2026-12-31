/** A store that can stop: what a server needs to end without cutting off a write to the disk. */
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
	/** Settles once every task given to `inTurn` so far is done, failed or not. */
	let idle: Promise<unknown> = Promise.resolve();
	/** Runs `task` after those before it. The store has a queue of its own, but what waits in that one can no longer be stopped. */
	const inTurn = <T>(task: () => Promise<T>): Promise<T> => {
		const done = idle.then(() => {
			if (closed) throw new Error("not served: the server is closing");
			return task();
		});
		idle = done.catch(() => undefined);
		return done;
	};
	return {
		dropbox: store.dropbox,
		accounts: store.accounts,
		serve: (request) => inTurn(() => store.serve(request)),
		approve: (authorizeUrl, accountId) => inTurn(() => store.approve(authorizeUrl, accountId)),
		close: async () => {
			closed = true;
			await idle;
		},
	};
}
