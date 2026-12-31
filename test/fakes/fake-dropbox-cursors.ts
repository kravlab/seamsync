import type { HttpResponse } from "../../src/providers/dropbox/http";
import type { FakeDropboxAccount } from "./fake-dropbox-account";
import { json, routeError } from "./fake-dropbox-answers";
import type { FakeDropboxNumbers } from "./fake-dropbox-numbers";
import type { FakeDropboxCursorState } from "./fake-dropbox-state";

/** The folder listings of `FakeDropbox`: `files/list_folder`, its `continue` and their cursors. */
export class FakeDropboxCursors {
	/** Cursors in the middle of a listing, each with what is left of it. */
	private readonly unfinished = new Map<string, UnfinishedListing>();
	/** Cursors at the end of a listing, each with what it has seen. */
	private readonly finished = new Map<string, ListingEnd>();
	/** The last cursor issued for each end of a listing, by `endKey`. */
	private readonly cursorAt = new Map<string, string>();

	/**
	 * @param pageSize the entries per listing page, read at every page
	 * @param numbers the service's numbers, which cursors are named and refused by
	 */
	constructor(
		private readonly pageSize: () => number,
		private readonly numbers: FakeDropboxNumbers,
	) {}

	/** The cursors at the end of a listing, to `restore` later, oldest first. */
	state(): FakeDropboxCursorState[] {
		return [...this.finished].map(([cursor, { account, path, recursive, position }]) => ({
			cursor,
			accountId: account.accountId,
			path,
			recursive,
			position,
		}));
	}

	/** Takes in the cursors of `state`; `accountOf` gives the account with an id the state names. */
	restore(state: readonly FakeDropboxCursorState[], accountOf: (accountId: string) => FakeDropboxAccount): void {
		for (const { cursor, accountId, path, recursive, position } of state) {
			this.finish(cursor, { account: accountOf(accountId), path, recursive, position });
		}
	}

	/** `files/list_folder`: the first page of a folder's entries. */
	listFolder(account: FakeDropboxAccount, arg: { path: string; recursive?: boolean }): HttpResponse {
		if (arg.path !== "" && account.get(arg.path)?.kind !== "folder") {
			return routeError("path/not_found/", { ".tag": "path", path: { ".tag": "not_found" } });
		}
		const recursive = arg.recursive ?? false;
		const end = { account, path: arg.path, recursive, position: account.changePosition() };
		return this.listPage({ end, entries: account.children(arg.path, recursive) });
	}

	/**
	 * `files/list_folder/continue`: the next page of an unfinished listing,
	 * or the changes since the previous batch finished; `reset` for an
	 * unknown or refused cursor.
	 */
	listFolderContinue(account: FakeDropboxAccount, arg: { cursor: string }): HttpResponse {
		const unfinished = this.unfinished.get(arg.cursor);
		const end = unfinished?.end ?? this.finished.get(arg.cursor);
		if (!end || end.account !== account || this.numbers.isRefused("cursors", arg.cursor))
			return routeError("reset/", { ".tag": "reset" });
		if (unfinished) return this.listPage(unfinished);
		const { entries, position } = account.changesSince(end.path, end.recursive, end.position);
		return this.listPage({ end: { ...end, position }, entries });
	}

	/** Serves the first page of `listing` with the cursor after it. */
	private listPage(listing: UnfinishedListing): HttpResponse {
		const size = this.pageSize();
		const rest = listing.entries.slice(size);
		return json(200, {
			entries: listing.entries.slice(0, size),
			cursor: rest.length > 0 ? this.cursorBefore({ ...listing, entries: rest }) : this.cursorAfter(listing.end),
			has_more: rest.length > 0,
		});
	}

	/** A new cursor in the middle of a listing, before `rest`. */
	private cursorBefore(rest: UnfinishedListing): string {
		const cursor = `cursor-${this.numbers.next()}`;
		this.unfinished.set(cursor, rest);
		return cursor;
	}

	/**
	 * The cursor of a listing that ended at `end`: the one already issued
	 * for the same end, if any and not refused, so that polling an unchanged
	 * Remote adds nothing to what the service keeps.
	 */
	private cursorAfter(end: ListingEnd): string {
		const issued = this.cursorAt.get(endKey(end));
		if (issued !== undefined && !this.numbers.isRefused("cursors", issued)) return issued;
		const cursor = `cursor-${this.numbers.next()}`;
		this.finish(cursor, end);
		return cursor;
	}

	/** Keeps `cursor` as the one of a listing that ended at `end`. */
	private finish(cursor: string, end: ListingEnd): void {
		this.finished.set(cursor, end);
		this.cursorAt.set(endKey(end), cursor);
	}
}

/** Where a listing of a folder ends: `position` in the account's change log is what it has seen. */
interface ListingEnd {
	readonly account: FakeDropboxAccount;
	readonly path: string;
	readonly recursive: boolean;
	readonly position: number;
}

/** The entries of a listing not given yet, and where it ends. */
interface UnfinishedListing {
	readonly end: ListingEnd;
	readonly entries: readonly Record<string, unknown>[];
}

/** One text for equal ends of a listing. */
function endKey({ account, path, recursive, position }: ListingEnd): string {
	return JSON.stringify([account.accountId, path, recursive, position]);
}
