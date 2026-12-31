/** What the tests of cancelling a sync share. */
import { FakeRemote, type FakeServiceOptions } from "../fakes/fake-remote";
import { connectTestDevice, type TestDevice } from "../fakes/test-device";
import { forgetNotices, mirror, remoteText, syncNow, vaultText, writeVaultFile } from "./sync";

/** A Remote with a laptop and a phone, both synced with it. */
export interface Pair {
	readonly remote: FakeRemote;
	readonly laptop: TestDevice;
	readonly phone: TestDevice;
}

/** A step of a device a test leaves without an answer. */
export interface HeldStep {
	/** Settles once the device takes the step. */
	readonly reached: Promise<void>;
	/** Lets the step go on: its late answer. */
	release(): void;
	/** Makes the step fail with `error`: its late failure. */
	fail(error: Error): void;
}

/**
 * Leaves the next step of `device` (CrashPoints) named `step`, or the
 * `step`th from now, without an answer, before or after it took effect.
 */
export function holdStep(device: TestDevice, step: number | string, when: "before" | "after" = "before"): HeldStep {
	let reach!: () => void;
	let release!: () => void;
	let fail!: (error: Error) => void;
	const reached = new Promise<void>((resolve) => (reach = resolve));
	const answer = new Promise<void>((resolve, reject) => {
		release = resolve;
		fail = reject;
	});
	device.crash.atStep(step, when, () => {
		reach();
		return answer;
	});
	return { reached, release, fail };
}

/** How many hashes `flushed` waits for, more than an engine step takes. */
const FLUSH_HASHES = 10;

/**
 * Lets every promise that can settle now do so, with what follows it: it
 * waits for hashes, the only thing the engine and its fakes wait for that
 * takes turns of the event loop.
 */
export async function flushed(): Promise<void> {
	for (let hash = 0; hash < FLUSH_HASHES; hash += 1) await crypto.subtle.digest("SHA-256", new ArrayBuffer(0));
}

/** Drops the statuses `device` showed so far, such as those of a test's setup. */
export function forgetStatuses(device: TestDevice): void {
	device.ui.statuses.length = 0;
}

/** The states `device` showed, oldest first. */
export function states(device: TestDevice): string[] {
	return device.ui.statuses.map(({ state }) => state);
}

/**
 * A laptop and a phone that both hold the files `paths`, each with its own
 * path as text, synced through a service with `service`; what they showed
 * is forgotten.
 */
export async function syncedPairWith(paths: readonly string[], service: FakeServiceOptions = {}): Promise<Pair> {
	const remote = new FakeRemote(service);
	const laptop = connectTestDevice(remote, "Laptop");
	const phone = connectTestDevice(remote, "Phone");
	for (const path of paths) await writeVaultFile(laptop, path, path);
	await syncNow(laptop);
	await syncNow(phone);
	forgetNotices(laptop, phone);
	forgetStatuses(laptop);
	forgetStatuses(phone);
	return { remote, laptop, phone };
}

/** What `device`'s vault holds: each file's text by path, null for a folder. */
export async function vaultContents(device: TestDevice): Promise<Record<string, string | null>> {
	const contents: Record<string, string | null> = {};
	for (const { path, kind } of await device.vault.list()) contents[path] = kind === "file" ? await vaultText(device, path) : null;
	return contents;
}

/** What `remote` mirrors, as `vaultContents` gives it. */
export function mirrorContents(remote: FakeRemote): Record<string, string | null> {
	const contents: Record<string, string | null> = {};
	for (const { path, kind } of mirror(remote)) contents[path] = kind === "file" ? remoteText(remote, path) : null;
	return contents;
}
