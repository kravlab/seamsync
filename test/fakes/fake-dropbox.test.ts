import { describe, expect, it } from "vitest";
import { createDropboxConnectStep } from "../../src/providers/dropbox/connect-step";
import { testDropboxOptions } from "../support/dropbox-remote";
import { FakeDropbox } from "./fake-dropbox";
import { status } from "./fake-dropbox-answers";
import { ManualClock } from "./manual-clock";

describe("a fake Dropbox answering a server's requests", () => {
	it("serves a request without recording it and without the answers a test prepared", async () => {
		const clock = new ManualClock();
		const dropbox = new FakeDropbox("test-app-key", clock);
		const account = dropbox.addAccount("dbid:account-1");
		account.putFolder("/My vault");
		dropbox.interceptions.push(status(503, "unavailable"));
		const connectStep = createDropboxConnectStep(testDropboxOptions(dropbox, clock, { http: (request) => dropbox.serve(request) }));

		const roots = await connectStep.access(dropbox.issueRefreshToken(account)).listRoots(".seamsync");

		expect(roots.map((root) => root.name)).toEqual(["My vault"]);
		expect(dropbox.requests).toEqual([]);
		expect(dropbox.responses).toEqual([]);
		expect(dropbox.interceptions).toHaveLength(1);
	});
});
