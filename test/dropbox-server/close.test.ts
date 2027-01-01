import { readdirSync, readFileSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { createDropboxConnectStep } from "../../src/providers/dropbox/connect-step";
import { rejection } from "../support/assertions";
import { serverUrl } from "./addresses";
import { Page } from "./browser";
import { send } from "./http-client";
import { TestServer } from "./server-support";

describe("closing a server", () => {
	it("ends open connections and responses held back at once", async () => {
		const server = await TestServer.start();
		const provider = await server.connect();
		await server.turnOn("slow response", "3600");
		const heldBack = rejection(provider.createFolder("notes"));
		const idle = await openConnection(server.address, "");
		const halfSent = await openConnection(
			server.address,
			"POST /api/2/files/upload HTTP/1.1\r\nHost: dropbox\r\nContent-Length: 9\r\n\r\n",
		);
		await vi.waitFor(() => expect(readdirSync(join(server.folder, "accounts", "anna", "My vault"))).toEqual(["notes"]));

		await server.now.close();

		await Promise.all([heldBack, idle.closed, halfSent.closed]);
		await expect(send("GET", `${server.address}/`)).rejects.toThrow("ECONNREFUSED");
	});

	it("lets the request being served finish on disk, and serves none that waited behind it", async () => {
		const server = await TestServer.start();
		const provider = await server.connect();
		const attempt = await createDropboxConnectStep(server.device()).startAuthorization();
		const { code } = await (await Page.open(serverUrl(server.address, attempt.authorizeUrl))).press("anna");
		const digest = holdDigest();
		const served = rejection(attempt.complete(code));
		await digest.asked;
		const waiting = rejection(provider.createFolder("late"));
		// Once a request sent later is answered, the one before it has arrived too.
		await send("GET", `${server.address}/`);

		let closed = false;
		const closing = server.now.close().then(() => {
			closed = true;
		});
		await Promise.all([served, waiting]);
		expect(closed).toBe(false);
		digest.release();
		await closing;

		const state = JSON.parse(readFileSync(join(server.folder, "state.json"), "utf8")) as {
			codes: unknown[];
			refreshTokens: unknown[];
		};
		expect(state.codes).toEqual([]);
		expect(state.refreshTokens).toHaveLength(2);
		expect(readdirSync(join(server.folder, "accounts", "anna", "My vault"))).toEqual([]);
	});
});

/** Opens a connection to `address` and writes `text` on it; `closed` resolves once the server ends it. */
function openConnection(address: string, text: string): Promise<{ readonly closed: Promise<void> }> {
	const { hostname, port } = new URL(address);
	return new Promise((resolve) => {
		const socket = connect(Number(port), hostname, () => {
			socket.write(text);
			resolve({ closed });
		});
		const closed = new Promise<void>((ended) => socket.on("close", () => ended()));
		socket.on("error", () => undefined);
	});
}

/** Holds up the SHA-256 the fake Dropbox checks a login code with, so that the request with the code stays being served. */
function holdDigest(): { readonly asked: Promise<void>; readonly release: () => void } {
	const digest = crypto.subtle.digest.bind(crypto.subtle);
	let release = (): void => undefined;
	const released = new Promise<void>((resolve) => {
		release = resolve;
	});
	const asked = new Promise<void>((resolve) => {
		const spy = vi.spyOn(crypto.subtle, "digest").mockImplementation(async (algorithm, data) => {
			resolve();
			await released;
			return digest(algorithm, data);
		});
		onTestFinished(() => spy.mockRestore());
	});
	return { asked, release };
}
