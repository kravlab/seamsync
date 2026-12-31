// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { SyncStatus } from "../../src/engine/status";
import { selectStrings } from "../../src/ui/i18n/strings";
import { addSyncCommands, type SyncCommandActions } from "../../src/ui/sync-commands";
import { Plugin } from "../fakes/obsidian";
import { FakeApp } from "../fakes/obsidian-app";
import { runCommand } from "../support/plugin-run";
import { FakeShownSync } from "../support/plugin-shown-sync";

const strings = selectStrings("en");

/** The commands that ask for a sync or cancel one. */
const SYNC_COMMANDS = ["sync-now", "full-reconcile", "cancel-sync"];

/** The commands of a plugin following a source the test moves, with actions that only record. */
function added() {
	const source = new FakeShownSync();
	const actions = {
		openSyncWindow: vi.fn(),
		connect: vi.fn(),
		syncNow: vi.fn(),
		fullReconcile: vi.fn(),
		cancel: vi.fn(),
	} satisfies SyncCommandActions;
	const plugin = new Plugin(new FakeApp(), { id: "seamsync", version: "0.1.0" });
	addSyncCommands(plugin as never, strings, source, actions);
	/** Which of the sync commands the palette offers now, asked as Obsidian asks. */
	const offered = (): string[] =>
		plugin.commands
			.filter(({ id, checkCallback }) => SYNC_COMMANDS.includes(id) && (checkCallback === undefined || checkCallback(true) === true))
			.map(({ id }) => id);
	return { source, actions, plugin, offered };
}

/** The statuses under which no sync runs. */
const IDLE: SyncStatus[] = [
	{ state: "notConnected" },
	{ state: "connected" },
	{ state: "synced" },
	{ state: "offline" },
	{ state: "syncCancelled" },
	{ state: "reconnectNeeded" },
];

describe("the sync commands", () => {
	it("offer Sync now and Full reconcile, not Cancel sync, while no sync runs", () => {
		const { source, offered } = added();

		for (const status of IDLE) {
			source.show(status);
			expect(offered(), status.state).toEqual(["sync-now", "full-reconcile"]);
		}
	});

	it("offer only Cancel sync while a sync runs, and it cancels", () => {
		const { source, actions, plugin, offered } = added();

		source.show({ state: "syncing" });

		expect(offered()).toEqual(["cancel-sync"]);
		expect(actions.cancel).not.toHaveBeenCalled();
		runCommand(plugin, "cancel-sync");
		expect(actions.cancel).toHaveBeenCalledOnce();
		expect(plugin.commands.find(({ id }) => id === "cancel-sync")?.name).toBe(strings.cancelSyncCommand);
	});

	it("offer none of the three while the sync is being cancelled", () => {
		const { source, offered } = added();

		source.show({ state: "cancelling" });

		expect(offered()).toEqual([]);
	});
});
