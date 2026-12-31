import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { send } from "./http-client";
import { TestServer } from "./server-support";

/** What the plugin asks the login page with. */
const AUTHORIZE_QUERY = "client_id=test-app-key&response_type=code&code_challenge=challenge&code_challenge_method=S256";

describe("a request for Dropbox's API", () => {
	it("gets the fake's own answer, on a connection used for nothing else", async () => {
		const server = await TestServer.start();

		const answer = await send("POST", `${server.address}/api/2/users/get_current_account`, {
			headers: { Authorization: "Bearer unknown", "Content-Type": "application/json" },
			body: "null",
		});

		expect(answer.status).toBe(401);
		expect(answer.text).toBe('{"error_summary":"invalid_access_token/","error":{".tag":"invalid_access_token"}}');
		expect(answer.headers).toMatchObject({ "content-type": "application/json", "content-length": "81", connection: "close" });
	});

	it("may name a character set after its content type, as phones do", async () => {
		const server = await TestServer.start();
		const secret = await server.logIn("anna");

		const token = await send("POST", `${server.address}/api/oauth2/token`, {
			headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
			body: `grant_type=refresh_token&client_id=test-app-key&refresh_token=${secret}`,
		});
		expect(token.status).toBe(200);
		const account = await send("POST", `${server.address}/api/2/users/get_current_account`, {
			headers: {
				Authorization: `Bearer ${(JSON.parse(token.text) as { access_token: string }).access_token}`,
				"Content-Type": "application/json; charset=utf-8",
			},
			body: "null",
		});

		expect(account.status).toBe(200);
		expect(JSON.parse(account.text)).toMatchObject({ account_id: "dbid:anna" });
	});

	it("is answered 405 unless it is a POST, once its whole body arrived", async () => {
		const server = await TestServer.start();

		const answer = await send("PUT", `${server.address}/content/2/files/upload`, { body: new ArrayBuffer(5_000_000) });

		expect(answer.status).toBe(405);
		expect(answer.headers).toMatchObject({ allow: "POST", connection: "close" });
	});

	it("is answered 500 when the disk refuses it, and only the log says why", async () => {
		const server = await TestServer.start();
		const secret = await server.logIn();
		breakStateFile(server.folder);

		const answer = await send("POST", `${server.address}/api/oauth2/token`, {
			headers: { "Content-Type": "application/x-www-form-urlencoded" },
			body: `grant_type=refresh_token&client_id=test-app-key&refresh_token=${secret}`,
		});

		expect(answer.status).toBe(500);
		expect(answer.text).toBe("the fake Dropbox failed; its log says why");
		expect(server.logged).toEqual([expect.stringMatching(/^POST \/api\/oauth2\/token: .*state\.json/)]);
	});
});

/** Puts a folder where the server keeps its state file, so that writing the file fails. */
function breakStateFile(folder: string): void {
	rmSync(join(folder, "state.json"));
	mkdirSync(join(folder, "state.json"));
	writeFileSync(join(folder, "state.json", "in-the-way"), "");
}

describe("a page", () => {
	it("that the disk refuses is answered 500, and only the log says why", async () => {
		const server = await TestServer.start();
		breakStateFile(server.folder);

		const answer = await send("POST", `${server.address}/www/oauth2/authorize?${AUTHORIZE_QUERY}`, { body: "account=dbid%3Aanna" });

		expect(answer.status).toBe(500);
		expect(answer.text).toBe("the fake Dropbox failed; its log says why");
		expect(server.logged).toEqual([expect.stringMatching(/^POST \/www\/oauth2\/authorize: .*state\.json/)]);
	});

	it.each([
		["GET", "/favicon.ico", 404],
		["GET", "/www/login", 404],
		["GET", "/api", 404],
		["DELETE", "/www/oauth2/authorize", 405],
	])("at an address that has none is an error: %s %s", async (method, path, status) => {
		const server = await TestServer.start();

		expect((await send(method, `${server.address}${path}`)).status).toBe(status);
	});
});
