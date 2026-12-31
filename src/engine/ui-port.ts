/**
 * The UI port: the engine's calls into the UI (spec, "Architecture and
 * modules"). The shell supplies the real adapter, tests a fake.
 */
import type { SyncConflicts } from "./conflicts";
import type { DeletionAnswer, DeletionPrompt } from "./deletion-guard";
import type { FirstSyncAnswer, FirstSyncPreview } from "./first-sync";
import type { SyncNotice } from "./notices";
import type { SettingsCollisionAnswer, SettingsCollisionPrompt } from "./settings-change";
import type { SyncStatus } from "./status";
import type { SkippedFile } from "./sync-listing";

/**
 * The engine's calls into the UI. Prompts are awaited for the user's
 * answer; more arrive with the tickets that raise them. Aborting `closed`
 * closes a prompt as if the user closed it without an answer, and one
 * still waiting to open never opens.
 */
export interface UiPort {
	/** Shows the current sync status. */
	showStatus(status: SyncStatus): void;
	/** Tells the user `notice` once, without waiting for an answer. */
	showNotice(notice: SyncNotice): void;
	/**
	 * Shows the files the last sync left out for a reason the user is told
	 * (sync-listing.ts), each with its reason, ordered by path; it replaces
	 * the list shown before.
	 */
	showSkipped(files: readonly SkippedFile[]): void;
	/**
	 * Shows what is left in conflict on this device: files with Conflict
	 * blocks, Conflict copies, and the local versions kept on configuration
	 * conflicts, which the user can restore; it replaces the list shown
	 * before.
	 */
	showConflicts(conflicts: SyncConflicts): void;
	/**
	 * Asks the user what to do about the deletions the Deletion guard
	 * stopped, with the list to review, and resolves with the answer; null
	 * when the prompt was closed without one.
	 */
	askDeletions(prompt: DeletionPrompt, closed: AbortSignal): Promise<DeletionAnswer>;
	/**
	 * Shows what a First sync would do and resolves when the user starts it,
	 * with how to handle differing files, or null when the preview was
	 * closed without starting.
	 */
	askFirstSync(preview: FirstSyncPreview, closed: AbortSignal): Promise<FirstSyncAnswer>;
	/**
	 * Asks the user which value each setting in a collision of two changes
	 * of the shared Remote settings keeps, and resolves with the answer;
	 * null when the prompt was closed without one.
	 */
	askSettingsCollision(prompt: SettingsCollisionPrompt, closed: AbortSignal): Promise<SettingsCollisionAnswer>;
}

/** The UI port's prompts. */
type Prompt = "askDeletions" | "askFirstSync" | "askSettingsCollision";

/**
 * The UI port as one sync calls it: its prompts close by themselves when
 * the sync is cancelled (cancellable-ports.ts), so it hands them no signal.
 */
export type SyncUi = Omit<UiPort, Prompt> & {
	readonly [P in Prompt]: (asked: Parameters<UiPort[P]>[0]) => ReturnType<UiPort[P]>;
};
