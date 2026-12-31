import { describe, expect, it } from "vitest";
import { createDropboxConnectStep } from "../../src/providers/dropbox/connect-step";
import { routeErrorOf } from "../../src/providers/dropbox/errors";
import { reported } from "../support/assertions";
import { bytes } from "../support/bytes";
import { listed, openDropboxRemote, testDropboxOptions } from "../support/dropbox-remote";
import { expectFailure } from "../support/provider-failure";
import type { FakeDropbox } from "./fake-dropbox";

/** The `Authorization` header of the last request `dropbox` received. */
function lastAuthorization(dropbox: FakeDropbox): string {
	return dropbox.requests[dropbox.requests.length - 1]?.headers?.Authorization ?? "";
}

/** What `dropbox` answers to a request with this `Authorization` header: its status, and its error's tag if it is one. */
async function askedWith(dropbox: FakeDropbox, authorization: string): Promise<{ status: number; tag: string | undefined }> {
	const response = await dropbox.serve({
		url: "https://api.dropboxapi.com/2/users/get_current_account",
		method: "POST",
		contentType: "application/json",
		headers: { Authorization: authorization },
		body: "null",
		throw: false,
	});
	return { status: response.status, tag: routeErrorOf(response)?.[".tag"] };
}

describe("cursors a fake Dropbox is told to refuse", () => {
	it("are reset until told otherwise, and those given since work", async () => {
		const { dropbox, provider } = await openDropboxRemote();
		const feed = reported(provider.capabilities.changeFeed);
		const before = (await provider.list()).cursor ?? "";

		dropbox.refuseIssued("cursors", true);

		await expectFailure(feed.changes(before), "cursorLost");
		const since = (await provider.list()).cursor ?? "";
		expect(await feed.changes(since)).toEqual({ changes: [], cursor: since });

		dropbox.refuseIssued("cursors", true);
		expect(await feed.changes(since)).toEqual({ changes: [], cursor: since });

		dropbox.refuseIssued("cursors", false);
		await provider.write("a.md", bytes("a"));
		expect((await feed.changes(before)).changes.map((change) => change.path)).toEqual(["a.md"]);
	});
});

describe("access tokens a fake Dropbox is told to refuse", () => {
	it("are expired until told otherwise, and those given since work", async () => {
		const { dropbox, provider } = await listed();
		const before = lastAuthorization(dropbox);

		dropbox.refuseIssued("accessTokens", true);

		expect(await askedWith(dropbox, before)).toEqual({ status: 401, tag: "expired_access_token" });
		await provider.list();
		const since = lastAuthorization(dropbox);
		dropbox.refuseIssued("accessTokens", true);
		expect(await askedWith(dropbox, since)).toEqual({ status: 200, tag: undefined });

		dropbox.refuseIssued("accessTokens", false);
		expect(await askedWith(dropbox, before)).toEqual({ status: 200, tag: undefined });
	});
});

describe("logins a fake Dropbox is told to refuse", () => {
	it("are revoked until told otherwise, but not a code unused so far nor a login since", async () => {
		const { dropbox, account, clock, provider } = await listed();
		const authorization = lastAuthorization(dropbox);
		const connectStep = createDropboxConnectStep(testDropboxOptions(dropbox, clock));
		const attempt = await connectStep.startAuthorization();
		const code = dropbox.approve(attempt.authorizeUrl, account);

		dropbox.refuseIssued("logins", true);

		expect(await askedWith(dropbox, authorization)).toEqual({ status: 401, tag: "invalid_access_token" });
		await expectFailure(provider.list(), "auth");
		const { secret } = await attempt.complete(code);
		expect(await connectStep.access(secret).listRoots(".seamsync")).toHaveLength(1);

		dropbox.refuseIssued("logins", false);
		expect((await provider.list()).entries).toEqual([]);
	});

	it("get no new access token", async () => {
		const { dropbox, account, clock } = await listed();
		const secret = dropbox.issueRefreshToken(account);
		dropbox.refuseIssued("logins", true);

		await expectFailure(createDropboxConnectStep(testDropboxOptions(dropbox, clock)).access(secret).listRoots(".seamsync"), "auth");

		expect(JSON.parse(dropbox.responses[dropbox.responses.length - 1]?.text ?? "")).toMatchObject({ error: "invalid_grant" });
	});
});
