import { describe, expect, it } from "vitest";
import { ConnectionChanged } from "../../src/engine/connection-epoch";
import { ProviderError } from "../../src/engine/provider";
import { SyncCancelled, createSyncCancel, type SyncCancel } from "../../src/engine/sync-cancel";
import { rejection } from "../support/assertions";

/** The guard of a sync no bug of which is expected once it is abandoned. */
function newCancel(): SyncCancel {
	return createSyncCancel((error) => {
		throw error;
	});
}

describe("the calls of a sync that can be cancelled", () => {
	it("pass until the cancel, and none starts after it", async () => {
		const cancel = newCancel();
		const started: string[] = [];
		const step = (name: string) =>
			cancel.call(() => {
				started.push(name);
				return Promise.resolve(name);
			});

		expect(await step("before")).toBe("before");
		cancel.request();

		await expect(step("after")).rejects.toBeInstanceOf(SyncCancelled);
		expect(started).toEqual(["before"]);
	});
});

describe("the calls of an abandoned sync", () => {
	/** A call of an item under way that settles only as the returned functions say. */
	function pendingCall(cancel: SyncCancel) {
		let resolve!: (value: string) => void;
		let reject!: (error: Error) => void;
		const answer = new Promise<string>((onResolve, onReject) => {
			resolve = onResolve;
			reject = onReject;
		});
		return { outcome: rejection(cancel.call(() => answer)), resolve, reject };
	}

	it("end as cancelled when they settle late, whatever they bring", async () => {
		const cancel = newCancel();
		const answered = pendingCall(cancel);
		const failed = pendingCall(cancel);

		cancel.request();
		cancel.abandon();
		answered.resolve("late");
		failed.reject(new Error("late failure"));

		expect(await answered.outcome).toBeInstanceOf(SyncCancelled);
		expect(await failed.outcome).toBeInstanceOf(SyncCancelled);
	});
});

describe("a prompt of a sync that can be cancelled", () => {
	it("gives its answer, and ends as cancelled at once on the cancel, told to close, its late answer ignored", async () => {
		const cancel = newCancel();
		expect(await cancel.ask(() => Promise.resolve("apply"))).toBe("apply");
		let shown: AbortSignal | undefined;
		let reject!: (error: Error) => void;
		const asked = rejection(
			cancel.ask((closed) => {
				shown = closed;
				return new Promise((_resolve, onReject) => (reject = onReject));
			}),
		);
		expect(shown?.aborted).toBe(false);

		cancel.request();

		expect(shown?.aborted).toBe(true);
		expect(await asked).toBeInstanceOf(SyncCancelled);
		reject(new Error("closing the prompt failed"));
		await expect(cancel.ask(() => Promise.resolve("apply"))).rejects.toBeInstanceOf(SyncCancelled);
	});
});

describe("the end of a sync that can be cancelled", () => {
	it("is that of its work while it is not abandoned, one stopped by the cancel or Disconnect without an error", async () => {
		const cancel = newCancel();
		const bug = new Error("a bug");

		await expect(cancel.settled(Promise.reject(bug))).rejects.toBe(bug);
		await expect(cancel.settled(Promise.resolve())).resolves.toBeUndefined();
		await expect(cancel.settled(Promise.reject(new SyncCancelled()))).resolves.toBeUndefined();
		await expect(cancel.settled(Promise.reject(new ConnectionChanged()))).resolves.toBeUndefined();
	});

	it("comes at once when it is abandoned, only a bug met later being reported", async () => {
		const reported: unknown[] = [];
		/** A sync abandoned before its work rejects with `late`. */
		async function abandonedWith(late: Error): Promise<void> {
			const cancel = createSyncCancel((error) => reported.push(error));
			let reject!: (error: Error) => void;
			const ended = cancel.settled(new Promise((_resolve, onReject) => (reject = onReject)));
			cancel.abandon();
			await ended;
			reject(late);
			await Promise.resolve();
		}
		const bug = new Error("a bug");

		await abandonedWith(new SyncCancelled());
		await abandonedWith(new ConnectionChanged());
		await abandonedWith(new ProviderError({ category: "transient" }, "no answer"));
		await abandonedWith(bug);

		expect(reported).toEqual([bug]);
	});
});

describe("the items of a sync that can be cancelled", () => {
	it("stop after the one under way, whose calls still pass", async () => {
		const cancel = newCancel();
		const done: string[] = [];

		const loop = async (): Promise<void> => {
			for (const item of cancel.each(["a.md", "b.md"])) {
				await cancel.call(() => Promise.resolve(cancel.request()));
				await cancel.call(() => Promise.resolve(done.push(item)));
			}
		};

		await expect(loop()).rejects.toBeInstanceOf(SyncCancelled);
		expect(done).toEqual(["a.md"]);
	});
});

describe("a step of a sync that is finished once begun", () => {
	it("does not begin after the cancel", async () => {
		const cancel = newCancel();
		let begun = false;
		cancel.request();

		await expect(cancel.whole(() => Promise.resolve((begun = true)))).rejects.toBeInstanceOf(SyncCancelled);
		expect(begun).toBe(false);
	});

	it("has its calls pass after a cancel that comes midway", async () => {
		const cancel = newCancel();

		const answer = cancel.whole(async () => {
			await cancel.call(() => Promise.resolve(cancel.request()));
			return cancel.call(() => Promise.resolve("done"));
		});

		expect(await answer).toBe("done");
	});

	it.each([
		["is done", () => Promise.resolve()],
		["failed", () => Promise.reject(new Error("a bug"))],
	])("lets no call pass after the cancel once it %s", async (_how, work) => {
		const cancel = newCancel();
		await Promise.allSettled([cancel.whole(work)]);

		cancel.request();

		await expect(cancel.call(() => Promise.resolve("next"))).rejects.toBeInstanceOf(SyncCancelled);
	});
});
