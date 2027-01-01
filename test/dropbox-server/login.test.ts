import { describe, expect, it } from "vitest";
import { createDropboxConnectStep } from "../../src/providers/dropbox/connect-step";
import { bytes } from "../support/bytes";
import { expectFailure } from "../support/provider-failure";
import { serverUrl } from "./addresses";
import { Page } from "./browser";
import { send } from "./http-client";
import { TestServer } from "./server-support";

describe("the login page", () => {
	it("gives each account a login code that connects a device to it", async () => {
		const server = await TestServer.start();
		const connectStep = createDropboxConnectStep(server.device());

		const accountIds: string[] = [];
		for (const name of ["anna", "boris"]) {
			const attempt = await connectStep.startAuthorization();
			const page = await Page.open(serverUrl(server.address, attempt.authorizeUrl));
			expect(page.buttons).toEqual(["anna", "boris"]);
			const approved = await page.press(name);
			accountIds.push((await attempt.complete(approved.code)).accountId);
		}

		expect(accountIds).toEqual(["dbid:anna", "dbid:boris"]);
	});

	it("gives a login code that works only once", async () => {
		const server = await TestServer.start();
		const attempt = await createDropboxConnectStep(server.device()).startAuthorization();
		const { code } = await (await Page.open(serverUrl(server.address, attempt.authorizeUrl))).press("anna");

		await attempt.complete(code);

		await expectFailure(attempt.complete(code), "auth");
	});

	it("leads to accounts that do not see each other's files", async () => {
		const server = await TestServer.start();
		const anna = await server.connect("anna");
		const boris = await server.connect("boris");

		await anna.write("a.md", bytes("anna's"));
		await boris.write("b.md", bytes("boris's"));

		expect((await anna.list()).entries.map(({ path }) => path)).toEqual(["a.md"]);
		expect((await boris.list()).entries.map(({ path }) => path)).toEqual(["b.md"]);
	});

	it("shows HTML in the address or in an account's name as text", async () => {
		const server = await TestServer.start({ accounts: [{ id: `dbid:"><u>`, name: "<i>anna & 'co'" }] });

		const page = await Page.open(`${server.address}/www/oauth2/authorize?client_id=%3Cb%3Ekey%22%26amp%3B`);

		expect(page.text).toContain('App key: <b>key"&amp;');
		expect(page.buttons).toEqual(["<i>anna & 'co'"]);
		expect(page.html).not.toMatch(/<[biu]>/);
	});

	it.each([
		["another app key", "test-app-key", "other-key", "wrong client_id"],
		["no S256 challenge", "code_challenge_method=S256", "code_challenge_method=plain", "not S256"],
	])("says why it refuses an address with %s", async (_, part, replacement, reason) => {
		const server = await TestServer.start();
		const { authorizeUrl } = await createDropboxConnectStep(server.device()).startAuthorization();

		const page = await Page.open(serverUrl(server.address, authorizeUrl.replace(part, replacement)));
		const refused = await page.press("anna");

		expect(refused.status).toBe(400);
		expect(refused.text).toContain(reason);
	});

	it("refuses an account the server does not have", async () => {
		const server = await TestServer.start();
		const { authorizeUrl } = await createDropboxConnectStep(server.device()).startAuthorization();

		const answer = await send("POST", serverUrl(server.address, authorizeUrl), { body: "account=dbid%3A%3Cb%3E" });

		expect(answer.status).toBe(400);
		expect(answer.text).toContain("no account dbid:&#60;b&#62;");
	});
});
