/** A `ShownSyncSource` whose status a test sets by hand. */
import { NO_CONFLICTS } from "../../src/engine/conflicts";
import type { SyncStatus } from "../../src/engine/status";
import type { ShownSync, ShownSyncSource } from "../../src/ui/sync-window";

/** What the plugin's windows and commands read and follow, moved by `show`; it starts as `connected`. */
export class FakeShownSync implements ShownSyncSource {
	private status: SyncStatus = { state: "connected" };
	private readonly listeners = new Set<() => void>();

	/** How many listeners follow the changes now. */
	get listening(): number {
		return this.listeners.size;
	}

	shown(): ShownSync {
		return { status: this.status, conflicts: NO_CONFLICTS, skipped: [], activity: [] };
	}

	onChange(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	/** Shows `status`, as the engine reports it, and tells every listener. */
	show(status: SyncStatus): void {
		this.status = status;
		for (const listener of this.listeners) listener();
	}
}
