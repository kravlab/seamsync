/** A queue that runs one task at a time. */
export interface SerialQueue {
	/** Runs `task` after those given before it; resolves to its result. */
	readonly inTurn: <T>(task: () => Promise<T> | T) => Promise<T>;
	/** Resolves once every task given so far is done, failed or not. */
	idle(): Promise<unknown>;
}

/** An empty queue. */
export function serialQueue(): SerialQueue {
	let last: Promise<unknown> = Promise.resolve();
	return {
		inTurn: <T>(task: () => Promise<T> | T): Promise<T> => {
			const done = last.then(task);
			last = done.catch(() => undefined);
			return done;
		},
		idle: () => last,
	};
}
