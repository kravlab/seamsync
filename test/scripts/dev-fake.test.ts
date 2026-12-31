import { appendFileSync, existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { clearInterval, setInterval } from "node:timers";
import { describe, expect, it, vi } from "vitest";
import { send } from "../dropbox-server/http-client";
import { runDevFake, startDevFake, until } from "./dev-fake-support";

vi.setConfig({ testTimeout: 30_000 });

describe("scripts/dev-fake.mjs", () => {
	it("starts without an app key and prints the page's address and the folders of the files", async () => {
		const run = await startDevFake(["--port", "0"]);

		expect(run.address).toMatch(/^http:\/\/127\.0\.0\.1:[1-9]\d*$/);
		expect((await send("GET", `${run.address}/`)).status).toBe(200);
		expect(run.stdout()).toContain(join(run.dir, ".e2e/fake-dropbox/accounts/first"));
		expect(run.stdout()).toContain(join(run.dir, ".e2e/fake-dropbox/accounts/second"));
		expect(run.stdout()).toContain("Ctrl+C");
		expect(run.stdout()).not.toContain("no password");
	});

	it("builds a plugin that has the server's addresses and key instead of Dropbox's, whatever key is configured", async () => {
		const run = await startDevFake(["--port", "0"], {
			env: { SEAMSYNC_DROPBOX_APP_KEY: "dummy-app-key" },
			prepare: (dir) => writeFileSync(join(dir, ".env"), "SEAMSYNC_DROPBOX_APP_KEY=dummy-app-key\n"),
		});

		const code = run.bundle();
		expect(code).toContain(`"${run.address}/api/2/"`);
		expect(code).toContain(`"${run.address}/content/2/"`);
		expect(code).toContain(`"${run.address}/api/oauth2/token"`);
		expect(code).toContain(`"${run.address}/www/oauth2/authorize"`);
		expect(code).toContain('"fake-dropbox-app-key"');
		expect(code).not.toContain("dummy-app-key");
		expect(code).not.toContain("dropboxapi.com");
		expect(code).not.toContain("www.dropbox.com");
		expect(readdirSync(join(run.dir, "dist")).sort()).toEqual(["main.js", "manifest.json", "styles.css"]);
	});

	it("builds the plugin again when a source file changes, the one with the addresses included", async () => {
		const run = await startDevFake(["--port", "0"]);

		appendFileSync(join(run.dir, "src/main.ts"), '\nconsole.log("changed by the test");\n');
		await until(() => run.bundle().includes('"changed by the test"'));

		const addresses = join(run.dir, "src/providers/dropbox/addresses.ts");
		writeFileSync(
			addresses,
			readFileSync(addresses, "utf8").replace("https://api.dropboxapi.com/2/", "https://api.dropboxapi.com/3/"),
		);
		await until(() => run.bundle().includes(`"${run.address}/api/3/"`));
	});

	// Only Linux answers on every 127.x address without being set up for it.
	it.runIf(process.platform === "linux")("uses the address of --host for the server and the plugin, and warns about it", async () => {
		const run = await startDevFake(["--host", "127.0.0.2", "--port", "0"]);

		expect(run.address).toMatch(/^http:\/\/127\.0\.0\.2:[1-9]\d*$/);
		expect((await send("GET", `${run.address}/`)).status).toBe(200);
		expect(run.bundle()).toContain(`"${run.address}/api/2/"`);
		expect(run.stdout()).toContain("no password and no encryption");
	});

	it.each(["SIGINT", "SIGTERM", "SIGHUP"] as const)("stops the server and the build on %s, with status 0", async (signal) => {
		const run = await startDevFake(["--port", "0"]);

		run.signal(signal);

		expect(await run.ended).toBe(0);
		await expect(send("GET", `${run.address}/`)).rejects.toThrow("ECONNREFUSED");
	});

	it("goes on stopping, with status 0, when more signals follow the first", async () => {
		const run = await startDevFake(["--port", "0"]);

		// One right after the other would arrive together, before the command began to stop.
		const signals = setInterval(() => run.signal("SIGINT"), 1);
		const status = await run.ended;
		clearInterval(signals);

		expect(status).toBe(0);
	});

	it.each([
		{ args: ["--host", "0.0.0.0"], reason: "--host takes one IP address of this computer" },
		{ args: ["--host", "::"], reason: "--host takes one IP address of this computer" },
		{ args: ["--host", "0:0::0"], reason: "--host takes one IP address of this computer" },
		{ args: ["--host", "::ffff:0.0.0.0"], reason: "--host takes one IP address of this computer" },
		{ args: ["--host", "0"], reason: "--host takes one IP address of this computer" },
		{ args: ["--port", "65536"], reason: "--port takes a number from 0 to 65535" },
		{ args: ["--port", "http"], reason: "--port takes a number from 0 to 65535" },
		{ args: ["--address", "127.0.0.1"], reason: "Unknown option '--address'" },
	])("refuses $args with a usage message and status 1", async ({ args, reason }) => {
		const run = runDevFake(args);

		expect(await run.ended).toBe(1);
		expect(run.stderr()).toContain(reason);
		expect(run.stderr()).toContain("Usage: pnpm dev:fake [--host <address>] [--port <port>]");
		expect(run.stderr()).not.toMatch(/^\s+at /m);
		expect(existsSync(join(run.dir, ".e2e"))).toBe(false);
	});

	it("takes its options after a --, which pnpm hands over", async () => {
		const run = runDevFake(["--", "--port", "http"]);

		expect(await run.ended).toBe(1);
		expect(run.stderr()).toContain("--port takes a number from 0 to 65535");
	});

	it("ends with status 1 and the reason when the port is in use", async () => {
		const running = await startDevFake(["--port", "0"]);
		const port = new URL(running.address).port;

		const second = runDevFake(["--port", port]);

		expect(await second.ended).toBe(1);
		expect(second.stderr()).toBe(`port ${port} of 127.0.0.1 is in use; another fake Dropbox may be running\n`);
		expect((await send("GET", `${running.address}/`)).status).toBe(200);
	});

	it("ends with status 1 and the reason when --host is not an address of this computer", async () => {
		const run = runDevFake(["--host", "192.0.2.7", "--port", "0"]);

		expect(await run.ended).toBe(1);
		expect(run.stderr()).toBe("192.0.2.7 is not an address of this computer\n");
	});

	it("ends with status 1 and the reason when the build cannot start", async () => {
		const run = runDevFake(["--port", "0"], {
			prepare: (dir) => {
				const options = join(dir, "scripts/plugin-build.mjs");
				writeFileSync(options, readFileSync(options, "utf8").replace('format: "cjs"', 'format: "none"'));
			},
		});

		expect(await run.ended).toBe(1);
		expect(run.stderr()).toContain('Invalid value "none"');
		expect(run.stderr()).not.toMatch(/^\s+at /m);
	});

	it.each([
		{
			change: "one of another host",
			from: '"https://content.dropboxapi.com/2/"',
			to: '"https://content.example.com/2/"',
			error: "not an address of Dropbox: https://content.example.com/2/",
		},
		{
			change: "one inside a longer text",
			from: '"https://content.dropboxapi.com/2/"',
			to: '" https://content.dropboxapi.com/2/".trim()',
			error: "addresses.ts has an address that cannot be replaced with the fake server's",
		},
		{
			change: "nothing to replace",
			from: /https:/g,
			to: "http:",
			error: "addresses.ts has no address to replace with the fake server's",
		},
	])("does not build a plugin from addresses with $change", async ({ from, to, error }) => {
		const run = await startDevFake(["--port", "0"], {
			prepare: (dir) => {
				const addresses = join(dir, "src/providers/dropbox/addresses.ts");
				writeFileSync(addresses, readFileSync(addresses, "utf8").replace(from, to));
			},
		});

		await until(() => run.stderr().includes(error));
		expect(existsSync(join(run.dir, "dist/main.js"))).toBe(false);
	});

	it("leaves no plugin behind when the addresses moved to another file", async () => {
		const run = await startDevFake(["--port", "0"], {
			prepare: (dir) => {
				const provider = join(dir, "src/providers/dropbox");
				renameSync(join(provider, "addresses.ts"), join(provider, "urls.ts"));
				for (const file of ["client.ts", "connect-step.ts"].map((name) => join(provider, name))) {
					writeFileSync(file, readFileSync(file, "utf8").replace('"./addresses"', '"./urls"'));
				}
			},
		});

		await until(() => run.stderr().includes("the plugin no longer takes its addresses from src/providers/dropbox/addresses.ts"));
		expect(existsSync(join(run.dir, "dist/main.js"))).toBe(false);
	});
});
