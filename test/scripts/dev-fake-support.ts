import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { onTestFinished, vi } from "vitest";
import { makeBuildDir } from "./build-support";

/** What scripts/dev-fake.mjs reads beside what every build of the plugin does. */
const SOURCES = ["scripts/dev-fake.mjs", "test/dropbox-server", "test/fakes", "test/support"];

/**
 * Resolves once `condition` holds; rejects if it does not within 10 s. A
 * condition that throws, as on a file not yet written, does not hold.
 */
export async function until(condition: () => boolean): Promise<void> {
	await vi.waitFor(
		() => {
			if (!condition()) throw new Error(`still not so: ${String(condition)}`);
		},
		{ timeout: 10_000, interval: 20 },
	);
}

/** What a test of one run may choose. */
export interface DevFakeOptions {
	/** Variables added to the environment, which has no app key. */
	readonly env?: Readonly<Record<string, string>>;
	/** Changes the throwaway copy of the repository before the command starts in it. */
	readonly prepare?: (dir: string) => void;
}

/** A signal a test may send. */
type Signal = "SIGINT" | "SIGTERM" | "SIGHUP" | "SIGKILL";

/** One run of scripts/dev-fake.mjs, in a throwaway copy of the repository; both are gone when the test ends. */
export interface DevFakeRun {
	/** The copy's root, where the command runs. */
	readonly dir: string;
	/** What it printed so far. */
	stdout(): string;
	stderr(): string;
	/** The text of dist/main.js. */
	bundle(): string;
	/** Sends `name` to the command and its child processes, as a terminal does on Ctrl+C. */
	signal(name: Signal): void;
	/** Resolves to the exit status once the command ended; null if a signal ended it. */
	readonly ended: Promise<number | null>;
}

/** Runs the command with `args`, without waiting for anything. */
export function runDevFake(args: readonly string[], { env = {}, prepare = () => undefined }: DevFakeOptions = {}): DevFakeRun {
	const { dir, remove } = makeBuildDir(SOURCES);
	onTestFinished(remove);
	prepare(dir);
	const inherited = { ...process.env };
	delete inherited.SEAMSYNC_DROPBOX_APP_KEY;
	// A process group of its own, so that a signal reaches esbuild's process too, as it does in a terminal.
	const child = spawn(process.execPath, ["scripts/dev-fake.mjs", ...args], {
		cwd: dir,
		env: { ...inherited, ...env },
		detached: true,
		stdio: ["ignore", "pipe", "pipe"],
	});
	const output = { stdout: "", stderr: "" };
	child.stdout.setEncoding("utf8").on("data", (text: string) => (output.stdout += text));
	child.stderr.setEncoding("utf8").on("data", (text: string) => (output.stderr += text));
	const ended = new Promise<number | null>((resolve, reject) => {
		child.once("error", reject);
		child.once("close", (status) => resolve(status));
	});
	const signal = (name: Signal): void => {
		// Once the command ended, the system may give its number to another process.
		if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) process.kill(-child.pid, name);
	};
	// Finishers run last first: the command ends before its folder is deleted.
	onTestFinished(async () => {
		signal("SIGKILL");
		await ended;
	});
	return {
		dir,
		stdout: () => output.stdout,
		stderr: () => output.stderr,
		bundle: () => readFileSync(join(dir, "dist/main.js"), "utf8"),
		signal,
		ended,
	};
}

/** Runs the command and waits until it says that all runs; `address` is the page's, as printed. */
export async function startDevFake(
	args: readonly string[],
	options?: DevFakeOptions,
): Promise<DevFakeRun & { readonly address: string }> {
	const run = runDevFake(args, options);
	const started = until(() => run.stdout().includes("Ctrl+C"));
	const endedFirst = run.ended.then(() => Promise.reject(new Error("the command ended")));
	await Promise.race([started, endedFirst]).catch((error: unknown) => {
		throw new Error(`not started (${String(error)}):\n${run.stdout()}${run.stderr()}`);
	});
	return { ...run, address: /http:\/\/[^\s/]+/.exec(run.stdout())?.[0] ?? "" };
}
