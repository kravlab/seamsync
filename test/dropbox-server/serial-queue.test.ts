import { setImmediate } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import { serialQueue } from "./serial-queue";

describe("a serial queue", () => {
	it("runs the tasks one after the other, in the order given", async () => {
		const queue = serialQueue();
		const ran: string[] = [];
		let release: () => void = () => undefined;
		const gate = new Promise<void>((resolve) => (release = resolve));

		const first = queue.inTurn(async () => {
			await gate;
			ran.push("first");
			return 1;
		});
		const second = queue.inTurn(() => {
			ran.push("second");
			return 2;
		});
		release();

		expect(await Promise.all([first, second])).toEqual([1, 2]);
		expect(ran).toEqual(["first", "second"]);
	});

	it("still runs the task after one that failed", async () => {
		const queue = serialQueue();

		const failed = queue.inTurn(() => Promise.reject(new Error("broken")));
		const after = queue.inTurn(() => "ran");
		failed.catch(() => undefined);

		expect(await after).toBe("ran");
	});

	it("gives a task's failure to whoever gave the task", async () => {
		const queue = serialQueue();

		await expect(queue.inTurn(() => Promise.reject(new Error("broken")))).rejects.toThrow("broken");
	});

	it("is idle once every task given so far is done, failed or not", async () => {
		const queue = serialQueue();
		const ran: string[] = [];

		queue.inTurn(() => Promise.reject(new Error("broken"))).catch(() => undefined);
		void queue.inTurn(async () => {
			await setImmediate();
			ran.push("last");
		});
		await queue.idle();

		expect(ran).toEqual(["last"]);
	});
});
