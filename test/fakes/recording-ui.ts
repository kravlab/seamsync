/**
 * The UI fake: records what the engine and the connection service showed and
 * answers prompts as a test scripts them.
 */
import type { SyncConflicts } from "../../src/engine/conflicts";
import type { ActivityEvent, ActivityUi } from "../../src/engine/activity-log";
import type { ConnectFailure, ConnectionUi, RevokeFailure } from "../../src/engine/connection";
import type { DeletionAnswer, DeletionPrompt } from "../../src/engine/deletion-guard";
import type { FirstSyncAnswer, FirstSyncPreview } from "../../src/engine/first-sync";
import type { SyncNotice } from "../../src/engine/notices";
import type { SettingsCollisionAnswer, SettingsCollisionPrompt } from "../../src/engine/settings-change";
import type { SyncStatus } from "../../src/engine/status";
import type { SkippedFile } from "../../src/engine/sync-listing";

/**
 * A UI port that records what the engine and the connection service
 * showed, and answers prompts as scripted; it records the activity log's
 * events and the failures reported while connecting too.
 */
export class RecordingUi implements ActivityUi, ConnectionUi {
	/** Every status shown, oldest first. */
	readonly statuses: SyncStatus[] = [];
	/** Every notice shown, oldest first. */
	readonly notices: SyncNotice[] = [];
	/** Every Deletion guard prompt asked, oldest first. */
	readonly prompts: DeletionPrompt[] = [];
	/** The answers to give the next Deletion guard prompts, in order; a prompt with none left fails the sync. */
	readonly answers: DeletionAnswer[] = [];
	/** Runs when the next prompt is asked, before it is answered, e.g. the user asking for a sync meanwhile. */
	onAsk: (() => void) | undefined;
	/** Every First sync preview shown, oldest first. */
	readonly previews: FirstSyncPreview[] = [];
	/** The answers to give the next previews, in order; with none left, the sync starts with differing files merged. */
	readonly firstSyncAnswers: FirstSyncAnswer[] = [];
	/** Every settings collision prompt asked, oldest first. */
	readonly settingsCollisions: SettingsCollisionPrompt[] = [];
	/** The answers to give the next settings collision prompts, in order; a prompt with none left fails the sync. */
	readonly settingsCollisionAnswers: SettingsCollisionAnswer[] = [];
	/** Every skipped-files list shown, oldest first. */
	readonly skippedLists: (readonly SkippedFile[])[] = [];
	/** Every conflicts list shown, oldest first. */
	readonly conflictLists: SyncConflicts[] = [];
	/** Every activity log shown, oldest first. */
	readonly activityLogs: (readonly ActivityEvent[])[] = [];
	/** Every failure while connecting reported, oldest first. */
	readonly connectFailures: ConnectFailure[] = [];
	/** Every revoke on disconnect that failed, oldest first. */
	readonly revokeFailures: RevokeFailure[] = [];

	/** The status shown last, or undefined if none was. */
	get lastStatus(): SyncStatus | undefined {
		return this.statuses[this.statuses.length - 1];
	}

	showStatus(status: SyncStatus): void {
		this.statuses.push(status);
	}

	/** The skipped-files list shown last, or undefined if none was. */
	get lastSkipped(): readonly SkippedFile[] | undefined {
		return this.skippedLists[this.skippedLists.length - 1];
	}

	/** Records `files` instead of showing them. */
	showSkipped(files: readonly SkippedFile[]): void {
		this.skippedLists.push(files);
	}

	/** The conflicts list shown last, or undefined if none was. */
	get lastConflicts(): SyncConflicts | undefined {
		return this.conflictLists[this.conflictLists.length - 1];
	}

	/** Records `conflicts` instead of showing them. */
	showConflicts(conflicts: SyncConflicts): void {
		this.conflictLists.push(conflicts);
	}

	/** Records `notice` instead of showing it. */
	showNotice(notice: SyncNotice): void {
		this.notices.push(notice);
	}

	/** The activity log shown last, or undefined if none was. */
	get lastActivity(): readonly ActivityEvent[] | undefined {
		return this.activityLogs[this.activityLogs.length - 1];
	}

	/** Records `events` instead of showing them. */
	showActivity(events: readonly ActivityEvent[]): void {
		this.activityLogs.push(events);
	}

	/** Records `prompt` and gives the next scripted answer; an unscripted prompt is a test failure. */
	askDeletions(prompt: DeletionPrompt): Promise<DeletionAnswer> {
		this.prompts.push(prompt);
		this.onAsk?.();
		if (this.answers.length === 0) return Promise.reject(new Error("unexpected Deletion guard prompt"));
		return Promise.resolve(this.answers.shift() ?? null);
	}

	/** Records `preview` and gives the next scripted answer, or starts with differing files merged. */
	askFirstSync(preview: FirstSyncPreview): Promise<FirstSyncAnswer> {
		this.previews.push(preview);
		const answer = this.firstSyncAnswers.length > 0 ? this.firstSyncAnswers.shift() : { differing: "merge" as const };
		return Promise.resolve(answer ?? null);
	}

	/** Records `prompt` and gives the next scripted answer; an unscripted prompt is a test failure. */
	askSettingsCollision(prompt: SettingsCollisionPrompt): Promise<SettingsCollisionAnswer> {
		this.settingsCollisions.push(prompt);
		this.onAsk?.();
		if (this.settingsCollisionAnswers.length === 0) return Promise.reject(new Error("unexpected settings collision prompt"));
		return Promise.resolve(this.settingsCollisionAnswers.shift() ?? null);
	}

	/** Records `failure` instead of passing it on. */
	reportConnectFailure(failure: ConnectFailure): void {
		this.connectFailures.push(failure);
	}

	/** Records `failure` instead of passing it on. */
	reportRevokeFailure(failure: RevokeFailure): void {
		this.revokeFailures.push(failure);
	}
}
