import { join } from "node:path";
import type { Clock } from "../../src/engine/ports";
import type { HttpRequest, HttpResponse } from "../../src/providers/dropbox/http";
import { FakeDropbox } from "../fakes/fake-dropbox";
import { FakeDropboxAccount } from "../fakes/fake-dropbox-account";
import { newDropboxState, type FakeDropboxState } from "../fakes/fake-dropbox-state";
import { AccountFolder } from "./account-folder";
import { ensureFolder, readIfThere, writeWhole } from "./disk";

/** What to open a store with. */
export interface DropboxStoreOptions {
	/** The store's folder, which exists: empty for a new service, or as an earlier run left it. */
	readonly folder: string;
	/** The app key a device must present. */
	readonly appKey: string;
	/** The service's time, which access tokens expire by. */
	readonly clock: Clock;
	/**
	 * The accounts of the service: every one the state file knows, and any
	 * new one. `name` names the account's folder; under another name the
	 * account has another folder, so its files count as deleted.
	 */
	readonly accounts: readonly { readonly id: string; readonly name: string }[];
}

/**
 * A `FakeDropbox` kept on disk, so that it goes on after a restart and
 * anyone can see and change its files by hand. In the store's folder are:
 *
 * - `accounts/<name>/`: the files and folders of an account, each at its
 *   path in the App Folder. Whatever is changed there by hand, also while
 *   the store is closed, counts as a change by another device. Links and
 *   other things that are neither file nor folder are ignored, and so are
 *   all but one of the names that differ only in case (see `entriesIn`);
 * - `state.json`: the rest of what the service knows, as `FakeDropbox.state`
 *   gives it;
 * - `writing/`: files before they are moved into place.
 *
 * Only one store may be open on a folder at a time.
 */
export interface DropboxStore {
	/** The service, for setting refusals and expiring tokens; requests go through `serve`. */
	readonly dropbox: FakeDropbox;
	/** The accounts it was opened with; `folder` is the path of the one that holds the account's files. */
	readonly accounts: readonly { readonly id: string; readonly name: string; readonly folder: string }[];
	/**
	 * Answers a request as the service does, once those before it are done:
	 * takes in what changed on disk, and has written to disk what the request
	 * changed when it resolves. It rejects if the disk refuses that, as it
	 * does a name too long for it or one where something ignored is; what the
	 * disk then holds is what the next request sees.
	 */
	serve(request: HttpRequest): Promise<HttpResponse>;
	/**
	 * Plays the account with the id `accountId` approving the plugin on the
	 * authorize page, in turn with the requests; resolves to the login code.
	 * Rejects on an unknown account and as `FakeDropbox.approve` fails.
	 */
	approve(authorizeUrl: string, accountId: string): Promise<string>;
}

/**
 * Opens the store in `folder`, a new service if there is no state file.
 * Fails, changing nothing on disk, on a state file it cannot go on from:
 * starting anew would make every device's login and cursors invalid.
 */
export function openStore({ folder, appKey, clock, accounts }: DropboxStoreOptions): DropboxStore {
	const stateFile = join(folder, "state.json");
	const writingFolder = join(folder, "writing");
	const accountsFolder = join(folder, "accounts");
	const folders = new Map(accounts.map(({ id, name }) => [id, new AccountFolder(join(accountsFolder, name), writingFolder)]));

	const kept = readIfThere(stateFile);
	/** What the state file holds. */
	let saved = kept && new TextDecoder().decode(kept);
	let dropbox: FakeDropbox;
	try {
		const state = saved === undefined ? newDropboxState(clock.now()) : (JSON.parse(saved) as FakeDropboxState);
		dropbox = new FakeDropbox(appKey, clock, { state, contentOf: contentIn(folders, state) });
	} catch (error) {
		throw new Error(`cannot go on from ${stateFile}: ${error instanceof Error ? error.message : String(error)}`);
	}

	const pairs = [...folders].map(([id, onDisk]) => ({ account: dropbox.account(id) ?? dropbox.addAccount(id), onDisk }));
	/** Writes the service's state if it is another than the state file holds. */
	const save = (): void => {
		const now = JSON.stringify(dropbox.state());
		if (now === saved) return;
		writeWhole(writingFolder, stateFile, now);
		saved = now;
	};
	/** Takes what changed on disk into the accounts. */
	const takeIn = (): void => {
		ensureFolder(accountsFolder);
		for (const { account, onDisk } of pairs) onDisk.takeIn(account, () => dropbox.nextRevision());
	};
	takeIn();
	save();
	/** Settles once every task given to `inTurn` so far is done, failed or not. */
	let idle: Promise<unknown> = Promise.resolve();
	/** Runs `task` after those before it: one that ran while another waits would see the account and the disk apart. */
	const inTurn = <T>(task: () => Promise<T> | T): Promise<T> => {
		const done = idle.then(task);
		idle = done.catch(() => undefined);
		return done;
	};
	return {
		dropbox,
		accounts: accounts.map(({ id, name }) => ({ id, name, folder: join(accountsFolder, name) })),
		serve: (request) =>
			inTurn(async () => {
				takeIn();
				const response = await dropbox.serve(request);
				for (const { account, onDisk } of pairs) onDisk.writeOut(account);
				save();
				return response;
			}),
		approve: (authorizeUrl, accountId) =>
			inTurn(() => {
				const account = dropbox.account(accountId);
				if (!account) throw new Error(`no account ${accountId}`);
				const code = dropbox.approve(authorizeUrl, account);
				save();
				return code;
			}),
	};
}

/**
 * What gives a service restored from `state` the bytes of its files, out of
 * `folders`, the accounts' folders by account id. Fails if one is missing.
 */
function contentIn(
	folders: ReadonlyMap<string, AccountFolder>,
	state: FakeDropboxState,
): (accountId: string, path: string) => ArrayBuffer | undefined {
	const contents = new Map(
		state.accounts.map((account) => {
			const onDisk = folders.get(account.accountId);
			if (!onDisk) throw new Error(`the store is opened without its account ${account.accountId}`);
			return [account.accountId, onDisk.contentFor(FakeDropboxAccount.restore(account, () => undefined))];
		}),
	);
	return (accountId, path) => contents.get(accountId)?.(path);
}
