import { describe, expect, it, vi } from "vitest";
import { createSyncEngine } from "../../src/engine/engine";
import type { ProviderConnector } from "../../src/engine/ports";
import { cancelWaitOf } from "../../src/engine/sync-waits";
import type { TestDevice } from "../fakes/test-device";
import { bytes } from "../support/bytes";
import { flushed, forgetStatuses, holdStep, mirrorContents, states, syncedPairWith } from "../support/cancel";
import { syncNow, withStartedEngine } from "../support/sync";

/** Sets `device`'s Cancel wait, in seconds. */
function setCancelWait(device: TestDevice, seconds: number): void {
	const wait = cancelWaitOf(seconds);
	if (wait === null) throw new Error("a Cancel wait the settings do not take");
	device.cancelWait = wait;
}

describe("a cancelled sync whose file under way never ends", () => {
	it("is abandoned once the Cancel wait is over, so the device pauses and the next sync runs", async () => {
		const { remote, laptop } = await syncedPairWith([]);
		await laptop.vault.write("a.md", bytes("a"));
		await laptop.vault.write("b.md", bytes("b"));
		const engine = createSyncEngine(laptop.ports);
		const upload = holdStep(laptop, "write");
		const cancelled = engine.sync();
		await upload.reached;

		engine.cancel();
		laptop.scheduler.advance(9_999);
		await flushed();
		expect(states(laptop)).toEqual(["syncing", "cancelling"]);
		laptop.scheduler.advance(1);
		await cancelled;
		expect(states(laptop)).toEqual(["syncing", "cancelling", "syncCancelled"]);
		expect(laptop.ui.notices).toEqual([]);

		await engine.sync();
		expect(states(laptop).slice(3)).toEqual(["syncing", "synced"]);
		expect(mirrorContents(remote)).toEqual({ "a.md": "a", "b.md": "b" });
	});

	it("waits as long as the Cancel wait was when the cancel started, also when asked to cancel again", async () => {
		const { laptop } = await syncedPairWith([]);
		await laptop.vault.write("a.md", bytes("a"));
		const engine = createSyncEngine(laptop.ports);
		const upload = holdStep(laptop, "write");
		const cancelled = engine.sync();
		await upload.reached;

		setCancelWait(laptop, 60);
		engine.cancel();
		setCancelWait(laptop, 2);
		laptop.scheduler.advance(59_999);
		engine.cancel();
		await flushed();
		expect(states(laptop)).toEqual(["syncing", "cancelling"]);
		laptop.scheduler.advance(1);
		await cancelled;

		expect(states(laptop)).toEqual(["syncing", "cancelling", "syncCancelled"]);
	});

	it("does not take the next sync with it when the cancelled one stopped in time", async () => {
		const { laptop } = await syncedPairWith([]);
		await laptop.vault.write("a.md", bytes("a"));
		const engine = createSyncEngine(laptop.ports);
		laptop.crash.atStep("list", "before", () => Promise.resolve(engine.cancel()));
		await engine.sync();
		const upload = holdStep(laptop, "write");
		const next = engine.sync();
		await upload.reached;

		laptop.scheduler.advance(laptop.cancelWait.ms);
		upload.release();
		await next;

		expect(states(laptop)).toEqual(["syncing", "cancelling", "syncCancelled", "syncing", "synced"]);
	});

	it("tells its provider to send nothing more, only once it is abandoned", async () => {
		const { laptop } = await syncedPairWith([]);
		await laptop.vault.write("a.md", bytes("a"));
		const signals: AbortSignal[] = [];
		const providers: ProviderConnector = {
			providerId: laptop.ports.providers.providerId,
			open: (_connection, _secret, signal) => {
				signals.push(signal);
				return Promise.resolve(laptop.provider);
			},
		};
		const engine = createSyncEngine({ ...laptop.ports, providers });
		const upload = holdStep(laptop, "write");
		const cancelled = engine.sync();
		await upload.reached;

		engine.cancel();
		expect(signals.map(({ aborted }) => aborted)).toEqual([false]);
		laptop.scheduler.advance(laptop.cancelWait.ms);
		await cancelled;
		expect(signals.map(({ aborted }) => aborted)).toEqual([true]);
	});

	it("does not keep later edits from starting the post-edit pause, though its vault write never settled", async () => {
		const { remote, laptop, phone } = await syncedPairWith(["a.md"]);
		await laptop.vault.write("a.md", bytes("edited"));
		await syncNow(laptop);
		await withStartedEngine(phone, async (engine) => {
			await laptop.vault.write("b.md", bytes("b"));
			await syncNow(laptop);
			const download = holdStep(phone, "vault write b.md");
			const cancelled = engine.sync();
			await download.reached;
			engine.cancel();
			phone.scheduler.advance(phone.cancelWait.ms);
			await cancelled;
			await engine.sync();
			forgetStatuses(phone);

			await phone.vault.write("a.md", bytes("edited on phone"));
			phone.scheduler.advance(phone.schedule.editPause.ms);

			await vi.waitFor(() => expect(states(phone)).toEqual(["syncing", "synced"]));
			expect(mirrorContents(remote)).toEqual({ "a.md": "edited on phone", "b.md": "b" });
		});
	});
});

describe("a bug in a cancelled sync", () => {
	/** A phone about to sync, whose provider's reads run `during` and then break. */
	async function phoneWithBug(during: () => void): Promise<{ phone: TestDevice; bug: Error }> {
		const { laptop, phone } = await syncedPairWith([]);
		await laptop.vault.write("a.md", bytes("a"));
		await syncNow(laptop);
		const bug = new Error("a bug");
		vi.spyOn(phone.provider, "read").mockImplementation(() => {
			during();
			return Promise.reject(bug);
		});
		return { phone, bug };
	}

	it("is still thrown to who asked for the sync, which still ends in the pause", async () => {
		const cancel: { run?: () => void } = {};
		const { phone, bug } = await phoneWithBug(() => cancel.run?.());
		const engine = createSyncEngine(phone.ports);
		cancel.run = () => engine.cancel();

		await expect(engine.sync()).rejects.toBe(bug);

		expect(states(phone)).toEqual(["syncing", "cancelling", "syncCancelled"]);
	});
});
