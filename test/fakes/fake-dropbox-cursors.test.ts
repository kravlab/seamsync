import { describe, expect, it } from "vitest";
import { createDropboxConnector } from "../../src/providers/dropbox/provider";
import { bytes } from "../support/bytes";
import { reported } from "../support/assertions";
import { openDropboxRemote, testDropboxOptions } from "../support/dropbox-remote";

describe("a finished listing of the fake Dropbox", () => {
	it("ends at the cursor given before while nothing changed, and at a new one after a change", async () => {
		const { dropbox, provider } = await openDropboxRemote();
		await provider.write("a.md", bytes("a"));
		dropbox.listPageSize = 1;
		const feed = reported(provider.capabilities.changeFeed);
		const first = (await provider.list()).cursor ?? "";

		expect(await feed.changes(first)).toEqual({ changes: [], cursor: first });
		expect((await provider.list()).cursor).toBe(first);

		await provider.write("b.md", bytes("b"));
		const after = await feed.changes(first);
		expect(after.changes.map((change) => change.path)).toEqual(["b.md"]);
		expect(after.cursor).not.toBe(first);
		expect(await feed.changes(after.cursor)).toEqual({ changes: [], cursor: after.cursor });
	});

	it("ends at a cursor of its own for each folder", async () => {
		const { dropbox, account, clock, provider } = await openDropboxRemote();
		account.putFolder("/Other vault");
		const other = await createDropboxConnector(testDropboxOptions(dropbox, clock)).open(
			{ accountId: account.accountId, remoteRoot: "/Other vault", device: { id: "phone-id", name: "Phone" } },
			dropbox.issueRefreshToken(account),
			new AbortController().signal,
		);
		await provider.list();
		const cursor = (await other.list()).cursor ?? "";
		account.putFile("/Other vault/a.md", bytes("a"), "rev900");

		const { changes } = await reported(other.capabilities.changeFeed).changes(cursor);

		expect(changes.map((change) => change.path)).toEqual(["a.md"]);
	});
});
