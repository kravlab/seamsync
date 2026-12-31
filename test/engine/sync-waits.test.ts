import { describe, expect, it } from "vitest";
import { DEFAULT_SYNC_WAITS, parseCancelWait, parseRequestTimeout } from "../../src/engine/sync-waits";

describe("sync wait settings", () => {
	it("starts with a 10 s Cancel wait and a 10 min Request timeout", () => {
		expect(DEFAULT_SYNC_WAITS).toEqual({
			cancelWait: { seconds: 10, ms: 10_000 },
			requestTimeout: { minutes: 10, ms: 600_000 },
		});
	});

	it("takes a typed Cancel wait in whole seconds from 1 to 600", () => {
		expect(parseCancelWait("1")).toEqual({ seconds: 1, ms: 1000 });
		expect(parseCancelWait(" 600 ")).toEqual({ seconds: 600, ms: 600_000 });
	});

	it("refuses a typed Cancel wait outside 1 to 600 s or not a whole number", () => {
		for (const typed of ["0", "601", "", "abc", "1.5", "-2", "2s"]) {
			expect(parseCancelWait(typed), typed).toBeNull();
		}
	});

	it("takes a typed Request timeout in whole minutes from 1 to 60", () => {
		expect(parseRequestTimeout("1")).toEqual({ minutes: 1, ms: 60_000 });
		expect(parseRequestTimeout(" 60 ")).toEqual({ minutes: 60, ms: 3_600_000 });
	});

	it("refuses a typed Request timeout outside 1 to 60 min or not a whole number", () => {
		for (const typed of ["0", "61", "", "abc", "1.5", "-2", "2m"]) {
			expect(parseRequestTimeout(typed), typed).toBeNull();
		}
	});
});
