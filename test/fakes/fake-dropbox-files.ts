/**
 * The RPC routes of `FakeDropbox` on one entry: `files/get_metadata`,
 * `create_folder_v2`, `delete_v2` and `move_v2`. The ones that write take
 * the service's `refusedWrite`, the WriteError tag to refuse every write
 * with, if it has one now.
 */
import type { HttpResponse } from "../../src/providers/dropbox/http";
import type { FakeDropboxAccount } from "./fake-dropbox-account";
import { conflict, json, routeError, writeErrorAnswer } from "./fake-dropbox-answers";
import { refusedTarget } from "./fake-dropbox-write-errors";

/** `files/get_metadata`: an entry's metadata, or `path/not_found`. */
export function getMetadata(account: FakeDropboxAccount, arg: { path: string }): HttpResponse {
	const entry = account.read(arg.path);
	if (!entry) return routeError("path/not_found/", { ".tag": "path", path: { ".tag": "not_found" } });
	return json(200, account.metadataOf(entry));
}

/**
 * `files/create_folder_v2`: creates the folder, or answers a WriteError
 * conflict when an entry or a file ancestor is in the way.
 */
export function createFolder(
	account: FakeDropboxAccount,
	arg: { path: string; autorename?: boolean },
	refusedWrite: string | undefined,
): HttpResponse {
	const refused = refusedTarget(arg.path, refusedWrite);
	if (refused) return writeErrorAnswer("path", refused);
	const existing = account.get(arg.path);
	if (existing) return writeErrorAnswer("path", conflict(existing.kind));
	if (account.hasFileAbove(arg.path)) return writeErrorAnswer("path", conflict("file_ancestor"));
	account.putFolder(arg.path);
	return json(200, { metadata: account.metadata(arg.path) });
}

/**
 * `files/delete_v2`: removes the entry and everything inside it, or
 * answers `path_lookup/not_found`. With `parent_rev`, only a file of that
 * revision is removed. Dropbox does not document its answer to a
 * `parent_rev` that is not the file's latest; the real service, checked on
 * 2026-10-21, answers 409 with a WriteError conflict
 * (`path_write/conflict/file/`), and so does this fake.
 */
export function deleteEntry(
	account: FakeDropboxAccount,
	arg: { path: string; parent_rev?: string },
	refusedWrite: string | undefined,
): HttpResponse {
	if (refusedWrite !== undefined) return writeErrorAnswer("path_write", { ".tag": refusedWrite });
	const existing = account.get(arg.path);
	if (!existing) {
		return routeError("path_lookup/not_found/", { ".tag": "path_lookup", path_lookup: { ".tag": "not_found" } });
	}
	if (arg.parent_rev !== undefined && (existing.kind !== "file" || existing.rev !== arg.parent_rev)) {
		return writeErrorAnswer("path_write", conflict("file"));
	}
	const metadata = account.metadata(arg.path);
	account.remove(arg.path);
	return json(200, { metadata });
}

/**
 * `files/move_v2` without `autorename`: moves the entry and everything
 * inside it, keeping ids and, since Dropbox does not document it either
 * way, revisions; or answers a RelocationError. A missing source is
 * `from_lookup/not_found`, an occupied target, the entry's own path
 * included, or one below a file `to/conflict`, and a folder's target below
 * itself `cant_move_folder_into_itself`.
 */
export function moveEntry(
	account: FakeDropboxAccount,
	arg: { from_path: string; to_path: string },
	refusedWrite: string | undefined,
): HttpResponse {
	const refused = refusedTarget(arg.to_path, refusedWrite);
	if (refused) return writeErrorAnswer("to", refused);
	const moving = account.get(arg.from_path);
	if (!moving) {
		return routeError("from_lookup/not_found/", { ".tag": "from_lookup", from_lookup: { ".tag": "not_found" } });
	}
	const inTheWay = account.get(arg.to_path);
	if (moving.kind === "folder" && inTheWay !== moving && account.isWithin(arg.to_path, arg.from_path)) {
		return routeError("cant_move_folder_into_itself/", { ".tag": "cant_move_folder_into_itself" });
	}
	if (inTheWay) return writeErrorAnswer("to", conflict(inTheWay.kind));
	if (account.hasFileAbove(arg.to_path)) return writeErrorAnswer("to", conflict("file_ancestor"));
	account.move(arg.from_path, arg.to_path);
	return json(200, { metadata: account.metadata(arg.to_path) });
}
