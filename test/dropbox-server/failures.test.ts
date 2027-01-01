import { connect } from "node:net";
import { describe, expect, it } from "vitest";
import { reported } from "../support/assertions";
import { bytes } from "../support/bytes";
import { expectFailure } from "../support/provider-failure";
import { readText } from "../support/provider-read";
import { send, type Answer } from "./http-client";
import { TestServer } from "./server-support";

describe("no network", () => {
	it("cuts every API request off before it is served, while the pages answer", async () => {
		const server = await TestServer.start();
		const provider = await server.connect();

		await server.turnOn("no network");
		await expectFailure(provider.createFolder("notes"), "transient");
		await server.turnOff("no network");

		expect((await provider.list()).entries).toEqual([]);
	});

	it("does not wait for the request's body", async () => {
		const server = await TestServer.start();
		await server.turnOn("no network");
		const { hostname, port } = new URL(server.address);

		const closed = new Promise<void>((resolve) => {
			const socket = connect(Number(port), hostname, () => {
				socket.write("POST /content/2/files/upload HTTP/1.1\r\nHost: dropbox\r\nContent-Length: 1000\r\n\r\npart");
			});
			socket.on("error", () => undefined);
			socket.on("close", () => resolve());
		});

		await closed;
	});
});

describe("lost response", () => {
	it("serves each request exactly once, and cuts it off instead of answering", async () => {
		const server = await TestServer.start();
		const provider = await server.connect();
		const before = await provider.write("a.md", bytes("before"));

		await server.turnOn("lost response");
		await expectFailure(provider.write("a.md", bytes("lost")), "transient");
		await server.turnOff("lost response");

		expect(await readText(provider, "a.md")).toBe("lost");
		// Revisions are numbered one after the other: the one between these two is the lost write's.
		const after = await provider.write("b.md", bytes("after"));
		expect(numberOf(after.revision) - numberOf(before.revision)).toBe(2);
	});
});

describe("rate limit", () => {
	it("asks to wait the seconds set on the page, 5 unless changed, and serves nothing", async () => {
		const server = await TestServer.start();
		const provider = await server.connect();

		await server.turnOn("rate limit");
		await expect(provider.createFolder("notes")).rejects.toMatchObject({ failure: { category: "throttled", retryAfterMs: 5000 } });
		await server.turnOff("rate limit");
		await server.turnOn("rate limit", "7");
		const answer = await send("POST", `${server.address}/api/2/files/list_folder`, { body: "{}" });
		await server.turnOff("rate limit");

		expect(answer.status).toBe(429);
		expect(answer.headers).toMatchObject({ "retry-after": "7", "content-type": "application/json" });
		expect(JSON.parse(answer.text)).toEqual({
			error_summary: "too_many_requests/",
			error: { reason: { ".tag": "too_many_requests" }, retry_after: 7 },
		});
		expect((await provider.list()).entries).toEqual([]);
	});
});

describe("server error", () => {
	it("answers 500 and serves nothing", async () => {
		const server = await TestServer.start();
		const provider = await server.connect();

		await server.turnOn("server error");
		await expect(provider.createFolder("notes")).rejects.toThrow("HTTP 500");
		await server.turnOff("server error");

		expect((await provider.list()).entries).toEqual([]);
		expect(server.logged).toEqual([]);
	});
});

describe("slow response", () => {
	it("holds every response back for the seconds set on the page, those of other failures too", async () => {
		const server = await TestServer.start();
		const provider = await server.connect();
		await server.turnOn("slow response", "0.3");

		expect(await milliseconds(provider.createFolder("notes"))).toBeGreaterThanOrEqual(290);
		await server.turnOn("server error");
		expect(await milliseconds(expectFailure(provider.createFolder("more"), "transient"))).toBeGreaterThanOrEqual(290);
		await server.turnOff("server error");
		await server.turnOff("slow response");

		// An hour late would outlast the test's timeout: the answer arrives only if the failure is off.
		await server.turnOn("slow response", "3600");
		await server.turnOff("slow response");
		await provider.createFolder("last");

		expect((await provider.list()).entries.map(({ path }) => path)).toEqual(["last", "notes"]);
	});
});

describe("refused write", () => {
	it.each([
		[undefined, "quotaExceeded"],
		["no_write_permission", "permanent"],
		["disallowed_name", "nameNotRepresentable"],
	] as const)("refuses every write for the reason set on the page (%s)", async (reason, category) => {
		const server = await TestServer.start();
		const provider = await server.connect();
		await provider.write("a.md", bytes("a"));

		await server.turnOn("refused write", reason);
		await expectFailure(provider.write("b.md", bytes("b")), category);
		await expectFailure(provider.createFolder("notes"), category);
		expect(await readText(provider, "a.md")).toBe("a");
		await server.turnOff("refused write");
		await provider.write("c.md", bytes("c"));

		expect((await provider.list()).entries.map(({ path }) => path)).toEqual(["a.md", "c.md"]);
	});
});

describe("what was issued before a failure was turned on", () => {
	it("is an access token that expired, until the failure is off", async () => {
		const server = await TestServer.start();
		const secret = await server.logIn();
		const early = await accessToken(server, secret);

		await server.turnOn("expired access token");
		const refused = await askAccount(server, early);
		const later = await askAccount(server, await accessToken(server, secret));
		await server.turnOff("expired access token");

		expect(refused.status).toBe(401);
		expect(JSON.parse(refused.text)).toEqual({ error_summary: "expired_access_token/", error: { ".tag": "expired_access_token" } });
		expect(later.status).toBe(200);
		expect((await askAccount(server, early)).status).toBe(200);
	});

	it("is a change cursor that was reset, until the failure is off", async () => {
		const server = await TestServer.start();
		const provider = await server.connect();
		const feed = reported(provider.capabilities.changeFeed);
		const { cursor: early = "" } = await provider.list();

		await server.turnOn("reset change cursor");
		await expectFailure(feed.changes(early), "cursorLost");
		const { cursor: later = "" } = await provider.list();
		expect((await feed.changes(later)).changes).toEqual([]);
		await server.turnOff("reset change cursor");

		expect((await feed.changes(early)).changes).toEqual([]);
	});

	it("is a login that was revoked, until the failure is off", async () => {
		const server = await TestServer.start();
		const early = await server.connect();

		await server.turnOn("revoked login");
		await expectFailure(early.list(), "auth");
		const later = await server.connect("boris");
		expect((await later.list()).entries).toEqual([]);
		await server.turnOff("revoked login");

		expect((await early.list()).entries).toEqual([]);
	});
});

/** An access token new to the login `secret`. */
async function accessToken(server: TestServer, secret: string): Promise<string> {
	const answer = await server.refreshToken(secret);
	return (JSON.parse(answer.text) as { access_token: string }).access_token;
}

/** The answer to the question whose account `token` opens. */
function askAccount({ address }: TestServer, token: string): Promise<Answer> {
	return send("POST", `${address}/api/2/users/get_current_account`, {
		headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
		body: "null",
	});
}

/** How long `operation` takes, in milliseconds. */
async function milliseconds(operation: Promise<unknown>): Promise<number> {
	const start = performance.now();
	await operation;
	return performance.now() - start;
}

describe("several failures at once", () => {
	it("count in this order: no network, rate limit, server error, lost response", async () => {
		const server = await TestServer.start();
		const provider = await server.connect();
		for (const name of ["lost response", "server error", "rate limit", "no network"]) await server.turnOn(name);

		await expect(provider.createFolder("a")).rejects.toThrow("no response");
		await server.turnOff("no network");
		await expect(provider.createFolder("b")).rejects.toThrow("HTTP 429");
		await server.turnOff("rate limit");
		await expect(provider.createFolder("c")).rejects.toThrow("HTTP 500");
		await server.turnOff("server error");
		await expect(provider.createFolder("d")).rejects.toThrow("no response");
		await server.turnOff("lost response");

		expect((await provider.list()).entries.map(({ path }) => path)).toEqual(["d"]);
	});
});

/** The number in a revision of the fake Dropbox, `rev` and a number. */
function numberOf(revision: string): number {
	return Number(revision.replace("rev", ""));
}
