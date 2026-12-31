import { expect, onTestFinished } from "vitest";
import type { Provider } from "../../src/engine/provider";
import { DEFAULT_REQUEST_LIMIT } from "../../src/engine/request-limit";
import { DEFAULT_SYNC_WAITS } from "../../src/engine/sync-waits";
import { createDropboxConnectStep } from "../../src/providers/dropbox/connect-step";
import type { DropboxOptions } from "../../src/providers/dropbox/options";
import { ManualClock } from "../fakes/manual-clock";
import { ManualScheduler } from "../fakes/manual-scheduler";
import { makeTempDir } from "../scripts/support";
import { testRequestLimit } from "../support/dropbox-remote";
import { serverUrl } from "./addresses";
import { Page } from "./browser";
import { deviceHttp } from "./http-client";
import { startDropboxServer, type DropboxServer, type DropboxServerOptions } from "./server";

/** What a test may start its server with; the rest is the same for every test. */
export type TestServerOptions = Partial<Pick<DropboxServerOptions, "host" | "port" | "folder" | "accounts">>;

/** The accounts of a server unless a test names others. */
const ACCOUNTS = [
	{ id: "dbid:anna", name: "anna" },
	{ id: "dbid:boris", name: "boris" },
];

/** A fake Dropbox server on a free port, with a store in a temporary folder unless given another; stopped when the test ends. */
export class TestServer {
	readonly clock = new ManualClock(1_700_000_000_000);
	/** What the server logged, oldest first. */
	readonly logged: string[] = [];
	/** What the devices send their requests through. */
	readonly http = deviceHttp(() => this.address);
	private running: DropboxServer | undefined;

	/**
	 * @param folder the store's folder
	 * @param options what else the server is started with
	 */
	private constructor(
		readonly folder: string,
		private readonly options: TestServerOptions,
	) {}

	/** Starts a server; rejects as `startDropboxServer` does. */
	static async start(options: TestServerOptions = {}): Promise<TestServer> {
		const server = new TestServer(options.folder ?? temporaryFolder(), options);
		onTestFinished(() => server.running?.close());
		await server.open();
		return server;
	}

	/** Where the server answers now. */
	get address(): string {
		return this.now.address;
	}

	/** The server running now. */
	get now(): DropboxServer {
		if (!this.running) throw new Error("the server is not running");
		return this.running;
	}

	/** Stops the server and starts it again on the same folder. */
	async restart(): Promise<void> {
		await this.now.close();
		await this.open();
	}

	/** Logs a device in on the page as the account named `account`; resolves to its login secret. */
	async logIn(account = "anna"): Promise<string> {
		const attempt = await createDropboxConnectStep(this.device()).startAuthorization();
		const page = await Page.open(serverUrl(this.address, attempt.authorizeUrl));
		return (await attempt.complete((await page.press(account)).code)).secret;
	}

	/**
	 * Logs a device in as the account named `account`, creates the Remote
	 * "/My vault" there and opens the Provider on it, with a Per-request
	 * limit of `limitBytes` or the setting's default.
	 */
	async connect(account = "anna", limitBytes?: number): Promise<Provider> {
		const access = createDropboxConnectStep(this.device(limitBytes)).access(await this.logIn(account));
		return access.openRoot((await access.createRoot("My vault")).root);
	}

	/** Turns the failure `name` on, on the failures page, which must show it; `value` goes into its field, or the field stays as it is. */
	async turnOn(name: string, value?: string): Promise<void> {
		const page = await (await Page.open(`${this.address}/`)).press(`Turn on: ${name}`, value);
		expect(page.buttons).toContain(`Turn off: ${name}`);
	}

	/** Turns the failure `name` off, on the failures page, which must show it. */
	async turnOff(name: string): Promise<void> {
		const page = await (await Page.open(`${this.address}/`)).press(`Turn off: ${name}`);
		expect(page.buttons).toContain(`Turn on: ${name}`);
	}

	/** What a device builds its Provider and connect step from,sending every request to this server. */
	device(limitBytes?: number): DropboxOptions {
		const limit = limitBytes === undefined ? DEFAULT_REQUEST_LIMIT : testRequestLimit(limitBytes);
		return {
			appKey: "test-app-key",
			http: this.http.send,
			clock: this.clock,
			transfers: { requestLimit: () => limit, wait: () => Promise.resolve() },
			scheduler: new ManualScheduler(this.clock),
			requestTimeout: () => DEFAULT_SYNC_WAITS.requestTimeout,
		};
	}

	/** Starts the server on the folder. */
	private async open(): Promise<void> {
		this.running = await startDropboxServer({
			host: "127.0.0.1",
			port: 0,
			accounts: ACCOUNTS,
			...this.options,
			folder: this.folder,
			appKey: "test-app-key",
			clock: this.clock,
			log: (message) => this.logged.push(message),
		});
	}
}

/** An empty folder, deleted when the test ends. */
export function temporaryFolder(): string {
	const { dir, remove } = makeTempDir("seamsync-server-");
	onTestFinished(remove);
	return dir;
}
