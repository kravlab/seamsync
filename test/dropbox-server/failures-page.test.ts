import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Page } from "./browser";
import { send } from "./http-client";
import { TestServer } from "./server-support";

describe("the failures page", () => {
	it("shows each account's folder, and every failure off after a start", async () => {
		const server = await TestServer.start();

		const page = await Page.open(`${server.address}/`);

		expect(page.status).toBe(200);
		expect(page.text).toContain(`anna: ${join(server.folder, "accounts", "anna")}`);
		expect(page.text).toContain(`boris: ${join(server.folder, "accounts", "boris")}`);
		expect(page.buttons).toEqual([
			"Turn on: no network",
			"Turn on: lost response",
			"Turn on: slow response",
			"Turn on: refused write",
			"Turn on: rate limit",
			"Turn on: server error",
			"Turn on: expired access token",
			"Turn on: reset change cursor",
			"Turn on: revoked login",
		]);
	});

	it("says what a failure that is on was set to", async () => {
		const server = await TestServer.start();

		await server.turnOn("slow response", "0.5");

		expect((await Page.open(`${server.address}/`)).text).toContain("Now on (seconds later: 0.5)");
	});

	it.each([
		"failure=earthquake&turn=on",
		"failure=earthquake&turn=off",
		"turn=on",
		"failure=no-network",
		"failure=no-network&turn=maybe",
		"failure=rate-limit&turn=on",
		"failure=rate-limit&turn=on&value=0",
		"failure=rate-limit&turn=on&value=1.5",
		"failure=rate-limit&turn=on&value=3601",
		"failure=rate-limit&turn=on&value=soon",
		"failure=slow-response&turn=on&value=-1",
		"failure=slow-response&turn=on&value=3600.5",
		"failure=refused-write&turn=on&value=conflict",
	])("refuses a wrong form and changes nothing: %s", async (body) => {
		const server = await TestServer.start();
		await server.turnOn("rate limit", "7");
		const before = await Page.open(`${server.address}/`);

		const refused = await send("POST", `${server.address}/`, { body });

		expect(refused.status).toBe(400);
		expect((await Page.open(`${server.address}/`)).html).toBe(before.html);
	});
});
