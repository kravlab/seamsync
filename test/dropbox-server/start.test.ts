import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bytes } from "../support/bytes";
import { readText } from "../support/provider-read";
import { send } from "./http-client";
import { TestServer, temporaryFolder } from "./server-support";

describe("a started server", () => {
	it("answers at its address and says where the accounts' files are, creating its folder", async () => {
		const folder = join(temporaryFolder(), "new", "server");

		const server = await TestServer.start({ folder });

		expect(server.address).toMatch(/^http:\/\/127\.0\.0\.1:[1-9]\d*$/);
		expect((await send("GET", `${server.address}/none`)).status).toBe(404);
		expect(server.now.accounts).toEqual([
			{ id: "dbid:anna", name: "anna", folder: join(folder, "accounts", "anna") },
			{ id: "dbid:boris", name: "boris", folder: join(folder, "accounts", "boris") },
		]);
	});

	it("answers only at the address it was given", async ({ skip }) => {
		const loopback = "127.0.0.2";
		skip(!(await canListenOn(loopback)), `this computer has no ${loopback}`);

		const server = await TestServer.start({ host: loopback });

		expect(server.address).toMatch(/^http:\/\/127\.0\.0\.2:\d+$/);
		expect((await send("GET", `${server.address}/none`)).status).toBe(404);
		await expect(send("GET", `${server.address.replace("127.0.0.2", "127.0.0.1")}/none`)).rejects.toThrow("ECONNREFUSED");
	});

	it("puts an IPv6 address in brackets", async ({ skip }) => {
		skip(!(await canListenOn("::1")), "this computer has no IPv6");

		const server = await TestServer.start({ host: "::1" });

		expect(server.address).toMatch(/^http:\/\/\[::1\]:\d+$/);
		expect((await send("GET", `${server.address}/none`)).status).toBe(404);
	});

	it("goes on after a restart on the same folder: logins and files stay", async () => {
		const server = await TestServer.start();
		const provider = await server.connect();
		await provider.write("a.md", bytes("a"));

		await server.restart();

		expect(await readText(provider, "a.md")).toBe("a");
		await provider.write("b.md", bytes("b"));
		expect((await provider.list()).entries.map(({ path }) => path)).toEqual(["a.md", "b.md"]);
	});
});

/** Whether this computer has the address `host`. */
function canListenOn(host: string): Promise<boolean> {
	return new Promise((resolve) => {
		const probe = createServer();
		probe.on("error", () => resolve(false));
		probe.listen(0, host, () => probe.close(() => resolve(true)));
	});
}

describe("a server that cannot start", () => {
	it("because its port is in use says so, and leaves the folder as it is", async () => {
		const running = await TestServer.start();
		await (await running.connect()).write("a.md", bytes("a"));
		// What the store of a second server would take in at once.
		writeFileSync(join(running.folder, "accounts", "anna", "My vault", "by-hand.md"), "by hand");
		const state = readFileSync(join(running.folder, "state.json"), "utf8");
		const port = Number(new URL(running.address).port);
		const none = join(temporaryFolder(), "none");

		await expect(TestServer.start({ port, folder: running.folder })).rejects.toThrow(
			`port ${port} of 127.0.0.1 is in use; another fake Dropbox may be running`,
		);
		await expect(TestServer.start({ port, folder: none })).rejects.toThrow("is in use");

		expect(readFileSync(join(running.folder, "state.json"), "utf8")).toBe(state);
		expect(existsSync(none)).toBe(false);
	});

	it("because this computer does not have the address says so", async () => {
		const folder = join(temporaryFolder(), "none");

		await expect(TestServer.start({ host: "192.0.2.1", folder })).rejects.toThrow("192.0.2.1 is not an address of this computer");

		expect(existsSync(folder)).toBe(false);
	});

	it("because its store cannot open gives the store's error, and leaves the port free", async () => {
		const folder = temporaryFolder();
		writeFileSync(join(folder, "state.json"), "not JSON");
		const port = await freePort();

		await expect(TestServer.start({ port, folder })).rejects.toThrow("cannot go on from");

		expect(readdirSync(folder)).toEqual(["state.json"]);
		expect((await TestServer.start({ port })).address).toBe(`http://127.0.0.1:${port}`);
	});
});

/** A port of 127.0.0.1 nobody listens on. */
async function freePort(): Promise<number> {
	const server = await TestServer.start();
	const port = Number(new URL(server.address).port);
	await server.now.close();
	return port;
}
