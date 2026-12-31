import { describe, expect, it } from "vitest";
import { DEFAULT_SYNC_WAITS, requestTimeoutOf, type RequestTimeout } from "../../src/engine/sync-waits";
import type { HttpRequest, HttpResponse } from "../../src/providers/dropbox/http";
import { createDropboxConnectStep } from "../../src/providers/dropbox/connect-step";
import { withRequestTimeout } from "../../src/providers/dropbox/request-timeout";
import { FakeDropbox } from "../fakes/fake-dropbox";
import { ManualClock } from "../fakes/manual-clock";
import { ManualScheduler } from "../fakes/manual-scheduler";
import { bytes, patterned } from "../support/bytes";
import { holdingHttp, openDropboxRemote, testDropboxOptions, WatchedScheduler, type DropboxRemote } from "../support/dropbox-remote";
import { expectFailure } from "../support/provider-failure";

/** One minute in ms. */
const MINUTE = 60_000;

/** The Request timeout of `minutes` min. */
function timeout(minutes: number): RequestTimeout {
	const found = requestTimeoutOf(minutes);
	if (found === null) throw new Error(`the setting does not take ${minutes} min`);
	return found;
}

/** A request like any the client sends. */
const REQUEST: HttpRequest = { url: "https://example.com/2/files/get_metadata", method: "POST", throw: false };

/** Lets every promise callback that is due run: resolves on the next task, without a timer. */
function settle(): Promise<void> {
	return new Promise((resolve) => {
		const { port1, port2 } = new MessageChannel();
		port1.onmessage = () => {
			port1.close();
			resolve();
		};
		port2.postMessage(null);
	});
}

/** Whether `operation` has fulfilled or rejected by now. */
async function hasSettled(operation: Promise<unknown>): Promise<boolean> {
	let settled = false;
	const mark = () => {
		settled = true;
	};
	void operation.then(mark, mark);
	await settle();
	return settled;
}

/** The wrapper around a service that answers nothing, with a timeout of 2 min. */
function setUp() {
	const scheduler = new ManualScheduler(new ManualClock());
	const http = withRequestTimeout({
		http: () => new Promise<HttpResponse>(() => undefined),
		scheduler,
		requestTimeout: () => timeout(2),
	});
	return { scheduler, http };
}

describe("Request timeout", () => {
	it("fails a request with no answer as transient once the timeout is over, not before", async () => {
		const { scheduler, http } = setUp();
		const sent = http(REQUEST);

		scheduler.advance(2 * MINUTE - 1);
		expect(await hasSettled(sent)).toBe(false);
		scheduler.advance(1);

		await expectFailure(sent, "transient");
	});

	it("gives an answer that came in time and leaves nothing scheduled", async () => {
		const scheduler = new WatchedScheduler(new ManualClock());
		const answer: HttpResponse = { status: 200, headers: {}, text: "{}", arrayBuffer: new ArrayBuffer(0) };
		const http = withRequestTimeout({ http: () => Promise.resolve(answer), scheduler, requestTimeout: () => timeout(2) });

		expect(await http(REQUEST)).toBe(answer);
		expect(scheduler.pending).toBe(0);
	});

	it("reads the timeout as each request is sent", async () => {
		const scheduler = new ManualScheduler(new ManualClock());
		let minutes = 2;
		const http = withRequestTimeout({
			http: () => new Promise<HttpResponse>(() => undefined),
			scheduler,
			requestTimeout: () => timeout(minutes),
		});
		const first = http(REQUEST);
		minutes = 1;
		const second = http(REQUEST);

		scheduler.advance(MINUTE);
		await expectFailure(second, "transient");
		expect(await hasSettled(first)).toBe(false);
		scheduler.advance(MINUTE);
		await expectFailure(first, "transient");
	});

	it.each(["answer", "rejection"])("ignores a late %s", async (late) => {
		const scheduler = new ManualScheduler(new ManualClock());
		let arrive: () => void = () => undefined;
		const service = new Promise<HttpResponse>((resolve, reject) => {
			arrive = () => {
				if (late === "rejection") reject(new Error("connection lost"));
				else resolve({ status: 200, headers: {}, text: "{}", arrayBuffer: new ArrayBuffer(0) });
			};
		});
		const http = withRequestTimeout({ http: () => service, scheduler, requestTimeout: () => timeout(2) });
		const sent = http(REQUEST);
		scheduler.advance(2 * MINUTE);
		await expectFailure(sent, "transient");

		arrive();
		// An unhandled rejection would be raised by now, and fail the run.
		await settle();

		await expectFailure(sent, "transient");
	});
});

/** The Request timeout a new device has, in ms. */
const DEFAULT_MS = DEFAULT_SYNC_WAITS.requestTimeout.ms;

/** The Per-request limit the upload-session tests open the Remote with, in bytes. */
const LIMIT = 1000;

/** A Remote that has listed once, so it holds an access token and the next request is the one a test is about. */
async function listed(): Promise<DropboxRemote> {
	const remote = await openDropboxRemote({ requestLimitBytes: LIMIT });
	await remote.provider.list();
	return remote;
}

/**
 * Asserts that `operation`, which waits for the request `held` left
 * unanswered, fails as transient at the Request timeout and not before.
 */
async function expectTimeout(operation: Promise<unknown>, held: Promise<unknown>, scheduler: ManualScheduler): Promise<void> {
	await held;
	scheduler.advance(DEFAULT_MS - 1);
	expect(await hasSettled(operation)).toBe(false);
	scheduler.advance(1);
	await expectFailure(operation, "transient");
}

describe("Dropbox requests with no answer", () => {
	it("fails an RPC as transient at the Request timeout", async () => {
		const { provider, http, scheduler } = await listed();
		const held = http.hold("files/create_folder_v2");

		await expectTimeout(provider.createFolder("notes"), held, scheduler);
	});

	it.each<[string, string, (remote: DropboxRemote) => Promise<unknown>]>([
		["an upload", "files/upload", ({ provider }) => provider.write("photo.png", patterned(100))],
		["a download", "files/download", ({ provider }) => provider.read("here.md")],
	])("fails %s as transient at the Request timeout", async (_, route, operation) => {
		const remote = await listed();
		remote.account.putFile("/My vault/here.md", bytes("here"), "rev1");
		const held = remote.http.hold(route);

		await expectTimeout(operation(remote), held, remote.scheduler);
	});

	it("fails a token refresh as transient at the Request timeout", async () => {
		const { provider, http, scheduler } = await openDropboxRemote();
		const held = http.hold("oauth2/token");

		await expectTimeout(provider.createFolder("notes"), held, scheduler);
	});

	it.each(["files/upload_session/start", "files/upload_session/append_v2", "files/upload_session/finish"])(
		"fails a part to %s as transient at the Request timeout and does not send it again",
		async (route) => {
			const { provider, http, scheduler, waits } = await listed();
			const held = http.hold(route);

			await expectTimeout(provider.write("scan.pdf", patterned(2 * LIMIT + 500)), held, scheduler);

			expect(http.sent.filter((request) => request.url.endsWith(`/${route}`))).toHaveLength(1);
			expect(waits).toEqual([]);
		},
	);

	it.each(["answer", "fail"] as const)("sends nothing more when a timed-out part gets a late %s", async (late) => {
		const { provider, http, scheduler } = await listed();
		const held = http.hold("files/upload_session/append_v2");
		await expectTimeout(provider.write("scan.pdf", patterned(2 * LIMIT + 500)), held, scheduler);
		const sent = http.sent.length;

		(await held)[late]();
		await settle();

		expect(http.sent).toHaveLength(sent);
	});

	it.each(["oauth2/token", "users/get_current_account"])(
		"fails a login whose %s gets no answer as transient at the Request timeout",
		async (route) => {
			const clock = new ManualClock();
			const dropbox = new FakeDropbox("test-app-key", clock);
			const account = dropbox.addAccount("dbid:account-1");
			const scheduler = new ManualScheduler(clock);
			const http = holdingHttp(dropbox);
			const connectStep = createDropboxConnectStep(testDropboxOptions(dropbox, clock, { http: http.send, scheduler }));
			const attempt = await connectStep.startAuthorization();
			const code = dropbox.approve(attempt.authorizeUrl, account);
			const held = http.hold(route);

			await expectTimeout(attempt.complete(code), held, scheduler);
		},
	);
});
