import { describe, expect, it } from "vitest";
import { isSyncRunning, statusOf, type SyncStatus } from "../../src/engine/status";

describe("isSyncRunning", () => {
	it.each([
		[{ state: "syncing" }, true],
		[{ state: "cancelling" }, true],
		[{ state: "syncCancelled" }, false],
		[{ state: "synced" }, false],
	] as const)("tells whether a sync runs in %o", (status: SyncStatus, running) => {
		expect(isSyncRunning(status)).toBe(running);
	});
});

describe("sync status of a Connection", () => {
	it("is Not connected without a Connection", () => {
		expect(statusOf(null)).toEqual({ state: "notConnected" });
	});

	it("is Connected with a Connection", () => {
		const connection = { accountId: "account", remoteRoot: "My vault", device: { id: "id", name: "Laptop" } };
		expect(statusOf(connection)).toEqual({ state: "connected" });
	});
});
