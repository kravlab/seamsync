import { join } from "node:path";
import { onTestFinished } from "vitest";
import type { Provider } from "../../src/engine/provider";
import { createDropboxConnectStep } from "../../src/providers/dropbox/connect-step";
import type { DropboxOptions } from "../../src/providers/dropbox/options";
import { createDropboxConnector } from "../../src/providers/dropbox/provider";
import { ManualClock } from "../fakes/manual-clock";
import { makeTempDir } from "../scripts/support";
import { testDropboxOptions } from "../support/dropbox-remote";
import { openStore, type DropboxStore } from "./store";

/** The accounts of every store of these tests, and of every server unless a test names others: whose they are, and the names of their folders. */
export const ACCOUNTS = [
	{ id: "dbid:anna", name: "anna" },
	{ id: "dbid:boris", name: "boris" },
];

/** A store in a temporary directory of its own, which a test can close and open again beneath its devices. */
export class StoreOnDisk {
	/** The store's folder; deleted when the test ends. */
	readonly folder: string;
	readonly clock = new ManualClock(1_700_000_000_000);
	/** The routes the devices asked, oldest first, such as `files/upload`. */
	readonly routes: string[] = [];
	private opened: DropboxStore;

	/** @param prepare puts into the folder what is there before the store first opens */
	constructor(prepare: (folder: string) => void = () => undefined) {
		const { dir, remove } = makeTempDir("seamsync-dropbox-");
		onTestFinished(remove);
		this.folder = dir;
		prepare(dir);
		this.opened = this.open();
	}

	/** The store open now. */
	get store(): DropboxStore {
		return this.opened;
	}

	/** Leaves the store as a stopped server would, lets `whileClosed` change the disk, and opens it again. */
	reopen(whileClosed: () => void = () => undefined): void {
		whileClosed();
		this.opened = this.open();
	}

	/** The path on disk of `path` ("notes/a.md") in the Remote "/My vault" of the account named `account`. */
	path(path: string, account = "anna"): string {
		return join(this.folder, "accounts", account, "My vault", path);
	}

	/** What a device builds its Provider and connect step from, over whichever store is open. */
	options(): DropboxOptions {
		return testDropboxOptions(this.opened.dropbox, this.clock, {
			http: (request) => {
				this.routes.push(new URL(request.url).pathname.replace(/^\/(2\/)?/, ""));
				return this.opened.serve(request);
			},
		});
	}

	/** Logs a device in to the account with the id `accountId` and opens the Provider on `remoteRoot`. */
	async connect(accountId = "dbid:anna", remoteRoot = "/My vault"): Promise<Provider> {
		const options = this.options();
		const attempt = await createDropboxConnectStep(options).startAuthorization();
		const login = await attempt.complete(await this.opened.approve(attempt.authorizeUrl, accountId));
		return createDropboxConnector(options).open(
			{ accountId: login.accountId, remoteRoot, device: { id: "laptop-id", name: "Laptop" } },
			login.secret,
			new AbortController().signal,
		);
	}

	/** Opens the store on the folder. */
	private open(): DropboxStore {
		return openStore({ folder: this.folder, appKey: "test-app-key", clock: this.clock, accounts: ACCOUNTS });
	}
}
