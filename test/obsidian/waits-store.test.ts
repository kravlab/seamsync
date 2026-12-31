import { describe, expect, it } from "vitest";
import { parseCancelWait, parseRequestTimeout } from "../../src/engine/sync-waits";
import { storableSyncWaits, storedSyncWaits } from "../../src/obsidian/waits-store";

describe("stored sync waits", () => {
	it("reads missing stored waits as the 10 s and 10 min defaults", () => {
		expect(storedSyncWaits(null)).toEqual({
			cancelWait: { seconds: 10, ms: 10_000 },
			requestTimeout: { minutes: 10, ms: 600_000 },
		});
	});

	it("reads back the waits it stored", () => {
		const cancelWait = parseCancelWait("30")!;
		const requestTimeout = parseRequestTimeout("5")!;
		const stored = storableSyncWaits({ cancelWait, requestTimeout });
		expect(stored).toEqual({ formatVersion: 1, cancelWaitSeconds: 30, requestTimeoutMinutes: 5 });
		expect(storedSyncWaits(stored)).toEqual({
			cancelWait: { seconds: 30, ms: 30_000 },
			requestTimeout: { minutes: 5, ms: 300_000 },
		});
	});

	it("reads stored waits of another format version, out of range or malformed as the defaults", () => {
		const stored = [
			{ formatVersion: 2, cancelWaitSeconds: 30, requestTimeoutMinutes: 5 },
			{ formatVersion: 1, cancelWaitSeconds: 0, requestTimeoutMinutes: 5 },
			{ formatVersion: 1, cancelWaitSeconds: 30, requestTimeoutMinutes: 61 },
			{ formatVersion: 1, cancelWaitSeconds: "30", requestTimeoutMinutes: 5 },
			{ formatVersion: 1 },
			"5",
		];
		for (const value of stored) {
			expect(storedSyncWaits(value), JSON.stringify(value)).toEqual({
				cancelWait: { seconds: 10, ms: 10_000 },
				requestTimeout: { minutes: 10, ms: 600_000 },
			});
		}
	});
});
