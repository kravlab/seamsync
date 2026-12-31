/**
 * The engine's timers: one pending task at a time over the Scheduler port,
 * scheduling nothing once the engine is stopped.
 */
import type { Scheduler } from "./ports";

/** One pending task at a time on `scheduler`: scheduling again replaces it. */
export interface Timer {
	/** Runs `task` after `delayMs`, cancelling the task pending, if any. */
	schedule(delayMs: number, task: () => void): void;
	/** Cancels the pending task, if any. */
	cancel(): void;
}

/** A Timer over `scheduler` that schedules nothing once `isStopped` says so. */
export function timerOn(scheduler: Scheduler, isStopped: () => boolean): Timer {
	let cancelPending: (() => void) | undefined;
	return {
		schedule(delayMs, task) {
			cancelPending?.();
			cancelPending = undefined;
			if (isStopped()) return;
			cancelPending = scheduler.schedule(delayMs, () => {
				cancelPending = undefined;
				task();
			});
		},
		cancel() {
			cancelPending?.();
			cancelPending = undefined;
		},
	};
}
