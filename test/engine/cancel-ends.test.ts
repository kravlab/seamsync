import { describe, expect, it, vi } from "vitest";
import { createConnectionService } from "../../src/engine/connection";
import { createSyncEngine } from "../../src/engine/engine";
import { providerSecretId } from "../../src/engine/ports";
import type { ProviderFailure } from "../../src/engine/provider";
import { FakeService } from "../fakes/fake-service";
import { TEST_PROVIDER_ID, type TestDevice } from "../fakes/test-device";
import { bytes } from "../support/bytes";
import { flushed, holdStep, mirrorContents, states, syncedPairWith } from "../support/cancel";

/** An hour, longer than every wait and retry of the engine, in milliseconds. */
const HOUR_MS = 60 * 60 * 1_000;

describe("a cancelled sync that ends otherwise meanwhile", () => {
	it("still pauses the device when it finishes", async () => {
		const { remote, laptop } = await syncedPairWith([]);
		await laptop.vault.write("a.md", bytes("a"));
		const engine = createSyncEngine(laptop.ports);
		// The skipped files show once every file has moved.
		vi.spyOn(laptop.ui, "showSkipped").mockImplementationOnce(() => engine.cancel());

		await engine.sync();
		await engine.sync("automatic");

		expect(mirrorContents(remote)).toEqual({ "a.md": "a" });
		expect(states(laptop)).toEqual(["syncing", "cancelling", "syncCancelled", "syncCancelled"]);
	});

	it.each<ProviderFailure>([
		{ category: "transient" },
		{ category: "throttled", retryAfterMs: 1_000 },
		{ category: "auth" },
		{ category: "permanent" },
	])("still pauses the device when it fails as $category, without a retry, a notice or a pause for a new login", async (failure) => {
		const { laptop } = await syncedPairWith([]);
		await laptop.vault.write("a.md", bytes("a"));
		const engine = createSyncEngine(laptop.ports);
		laptop.crash.atStep("write", "before", () => Promise.resolve(engine.cancel()));
		laptop.provider.failNext("write", failure);

		await engine.sync();
		laptop.scheduler.advance(HOUR_MS);
		await flushed();

		expect(states(laptop)).toEqual(["syncing", "cancelling", "syncCancelled"]);
		expect(laptop.ui.notices).toEqual([]);
		expect(laptop.deviceStore.connection?.reconnectNeeded).toBeUndefined();
	});
});

describe("Disconnect and a sync being cancelled", () => {
	/** Disconnects `device`, as the user does in the settings. */
	async function disconnect(device: TestDevice): Promise<void> {
		await createConnectionService({ ...device.ports, connectStep: new FakeService().connectStep(), ui: device.ui }).disconnect();
	}

	/** Connects `device` again to its Remote, as a new login and Remote choice would. */
	function connectAgain(device: TestDevice): void {
		device.deviceStore.connection = { accountId: "account", remoteRoot: "", device: { id: "again", name: "Laptop" } };
		device.secretStore.setSecret(providerSecretId(TEST_PROVIDER_ID), "again-secret");
	}

	it("lifts the pause of a cancelled sync, so the next Connection syncs on its own", async () => {
		const { laptop } = await syncedPairWith([]);
		const engine = createSyncEngine(laptop.ports);
		laptop.crash.atStep("list", "before", () => Promise.resolve(engine.cancel()));
		await engine.sync();
		expect(laptop.ui.lastStatus).toEqual({ state: "syncCancelled" });

		await disconnect(laptop);
		connectAgain(laptop);
		await engine.sync("automatic");

		expect(laptop.ui.lastStatus).toEqual({ state: "synced" });
	});

	it("keeps the status Disconnect set when it comes during the cancel", async () => {
		const { laptop } = await syncedPairWith([]);
		await laptop.vault.write("a.md", bytes("a"));
		const engine = createSyncEngine(laptop.ports);
		const upload = holdStep(laptop, "write");
		const cancelled = engine.sync();
		await upload.reached;
		engine.cancel();

		await disconnect(laptop);
		laptop.scheduler.advance(laptop.cancelWait.ms);
		await cancelled;

		expect(states(laptop)).toEqual(["syncing", "cancelling", "notConnected"]);
	});

	it("leaves nothing to cancel, though the sync of the Connection left still ends", async () => {
		const { laptop } = await syncedPairWith([]);
		await laptop.vault.write("a.md", bytes("a"));
		const engine = createSyncEngine(laptop.ports);
		const upload = holdStep(laptop, "write");
		const synced = engine.sync();
		await upload.reached;

		await disconnect(laptop);
		engine.cancel();
		upload.release();
		await synced;

		expect(states(laptop)).toEqual(["syncing", "notConnected"]);
	});

	it.each([
		{ what: "before it lists the Remote", step: "read" },
		{ what: "while it moves a file", step: "write" },
	])("lets a new Connection made while the old sync, cancelled $what, still stops sync after it", async ({ step }) => {
		const { remote, laptop } = await syncedPairWith([]);
		await laptop.vault.write("a.md", bytes("a"));
		const engine = createSyncEngine(laptop.ports);
		const held = holdStep(laptop, step);
		const cancelled = engine.sync();
		await held.reached;
		engine.cancel();

		await disconnect(laptop);
		connectAgain(laptop);
		const connected = engine.sync("automatic");
		laptop.scheduler.advance(laptop.cancelWait.ms);
		await Promise.all([cancelled, connected]);

		expect(states(laptop)).toEqual(["syncing", "cancelling", "notConnected", "syncing", "synced"]);
		expect(mirrorContents(remote)).toEqual({ "a.md": "a" });
	});
});
