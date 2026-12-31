import { describe, expect, it } from "vitest";
import { routeError, status } from "../fakes/fake-dropbox";
import { patterned } from "../support/bytes";
import { openDropboxRemote, type DropboxRemote } from "../support/dropbox-remote";
import { expectFailure } from "../support/provider-failure";

/** The Per-request limit these tests open the Remote with, in bytes. */
const LIMIT = 1000;

/** A Remote that has listed once, so it holds an access token and the next request is the one a test is about. */
async function listed(): Promise<DropboxRemote> {
	const remote = await openDropboxRemote({ requestLimitBytes: LIMIT });
	await remote.provider.list();
	return remote;
}

describe("Dropbox provider of an abandoned sync", () => {
	it("sends no request and does not retry", async () => {
		const { provider, http, waits, abandon } = await listed();
		const sent = http.sent.length;

		abandon();

		await expectFailure(provider.write("scan.pdf", patterned(2 * LIMIT)), "permanent");
		expect(http.sent).toHaveLength(sent);
		expect(waits).toEqual([]);
	});

	it.each<[string, string, (remote: DropboxRemote) => Promise<unknown>]>([
		[
			"the next part of an upload session",
			"files/upload_session/start",
			({ provider }) => provider.write("a.pdf", patterned(3 * LIMIT)),
		],
		["the finish of a session", "files/upload_session/append_v2", ({ provider }) => provider.write("a.pdf", patterned(3 * LIMIT))],
		["the next part of a download", "files/download", ({ provider }) => provider.read("large.pdf")],
		["the next page of a listing", "files/list_folder", ({ provider }) => provider.list()],
		[
			"a token refresh",
			"files/create_folder_v2",
			({ dropbox, provider }) => {
				dropbox.expireAccessTokens();
				return provider.createFolder("notes");
			},
		],
	])("does not send %s once abandoned during the request before", async (_, during, operation) => {
		const remote = await listed();
		remote.account.putFile("/My vault/large.pdf", patterned(3 * LIMIT), "rev1");
		remote.account.putFile("/My vault/small.md", patterned(1), "rev2");
		remote.dropbox.listPageSize = 1;
		let sentThen = 0;
		remote.dropbox.onRequest = (request) => {
			if (!request.url.endsWith(`/${during}`)) return;
			sentThen = remote.http.sent.length;
			remote.abandon();
		};

		await expectFailure(operation(remote), "permanent");

		expect(sentThen).toBeGreaterThan(0);
		expect(remote.http.sent).toHaveLength(sentThen);
	});

	it.each([
		["a part the service failed", "files/upload_session/start", status(503, "unavailable")],
		[
			"a finish told to slow down",
			"files/upload_session/finish",
			routeError("too_many_write_operations/", { ".tag": "too_many_write_operations" }),
		],
	])("does not send %s again once abandoned during the pause", async (_, route, refusal) => {
		let abandoned = 0;
		const remote: DropboxRemote = await openDropboxRemote({
			requestLimitBytes: LIMIT,
			onWait: () => {
				abandoned = remote.http.sent.length;
				remote.abandon();
			},
		});
		remote.dropbox.onRequest = (request) => {
			if (request.url.endsWith(`/${route}`)) remote.dropbox.interceptions.push(refusal);
		};

		await expectFailure(remote.provider.write("a.pdf", patterned(2 * LIMIT)), "permanent");

		expect(abandoned).toBeGreaterThan(0);
		expect(remote.http.sent).toHaveLength(abandoned);
		expect(remote.waits).toHaveLength(1);
	});
});
