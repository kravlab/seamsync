/** What the store does on disk, none of it through a symbolic link below the store's folder. */
import {
	lstatSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	realpathSync,
	renameSync,
	rmSync,
	writeFileSync,
	type BigIntStats,
} from "node:fs";
import { dirname, join, sep } from "node:path";
import type { FakeDropboxAccount } from "../fakes/fake-dropbox-account";

/** A regular file or a folder found on disk. */
export interface DiskEntry {
	readonly kind: "file" | "folder";
	/** Its path below the account's folder, with "/" before each name, in the case it has on disk. */
	readonly path: string;
	readonly stat: BigIntStats;
}

/** What is at `path` itself, a symbolic link not followed, or undefined if nothing is. */
export function statOf(path: string): BigIntStats | undefined {
	return lstatSync(path, { bigint: true, throwIfNoEntry: false });
}

/** Makes sure that `path` is a folder, creating it if nothing is there; fails if anything else is, a link to a folder included. */
export function ensureFolder(path: string): void {
	const found = statOf(path);
	if (!found) mkdirSync(path);
	else if (!found.isDirectory()) throw new Error(`${path} is not a folder`);
}

/**
 * Everything in the folder `root`, a folder before what is inside it, by
 * the path `account` folds its path to.
 *
 * Names in one folder that differ only in case are one entry to the
 * account, though a case-sensitive disk holds several: the name `account`
 * has stays, else the first in sorted order counts. The others are ignored,
 * with everything inside them, until that one is gone. So is whatever is
 * neither a regular file nor a folder, such as a symbolic link.
 */
export function entriesIn(root: string, account: FakeDropboxAccount): Map<string, DiskEntry> {
	const found = new Map<string, DiskEntry>();
	/** Adds what is in the folder at `folder`, "" for the root. */
	const walk = (folder: string): void => {
		const chosen = new Map<string, DiskEntry>();
		for (const name of readdirSync(join(root, folder)).sort()) {
			const path = `${folder}/${name}`;
			const stat = statOf(join(root, path));
			if (!stat?.isFile() && !stat?.isDirectory()) continue;
			const key = account.fold(path);
			const kept = account.get(path);
			if (chosen.has(key) && !(kept && nameOf(kept.path) === name)) continue;
			chosen.set(key, { kind: stat.isDirectory() ? "folder" : "file", path, stat });
		}
		for (const [key, entry] of chosen) {
			found.set(key, entry);
			if (entry.kind === "folder") walk(entry.path);
		}
	};
	if (statOf(root)) walk("");
	return found;
}

/** The bytes of the file at `path`, or undefined if it is gone. */
export function readIfThere(path: string): ArrayBuffer | undefined {
	return unlessGone(() => new Uint8Array(readFileSync(path)).buffer);
}

/** What `look` returns, or undefined if what it looks at is not there. */
function unlessGone<T>(look: () => T): T | undefined {
	try {
		return look();
	} catch (error) {
		if ((error as { readonly code?: unknown }).code === "ENOENT") return undefined;
		throw error;
	}
}

/**
 * Where the entry `path` ("/notes/a.md") of the folder `root` is on disk.
 * Fails unless its parent really is there: `..` in it, or a link on the
 * way, would lead out of the folder.
 */
export function pathInside(root: string, path: string): string {
	const realRoot = realpathSync(root);
	const target = join(realRoot, path);
	if (!target.startsWith(realRoot + sep) || realpathSync(dirname(target)) !== dirname(target)) {
		throw new Error(`${path} leads out of ${root}`);
	}
	return target;
}

/**
 * Writes `data` to `target` whole or not at all: into `writingFolder`, on
 * the same disk, and from there into place.
 */
export function writeWhole(writingFolder: string, target: string, data: ArrayBuffer | string): void {
	ensureFolder(writingFolder);
	const unfinished = join(writingFolder, "unfinished");
	try {
		rmSync(unfinished, { recursive: true, force: true });
		writeFileSync(unfinished, typeof data === "string" ? data : new Uint8Array(data), { flag: "wx" });
		renameSync(unfinished, target);
	} catch (error) {
		rmSync(unfinished, { recursive: true, force: true });
		throw error;
	}
}

/** The last name of `path`, an entry's path in an account. */
export function nameOf(path: string): string {
	return path.slice(path.lastIndexOf("/") + 1);
}

/** The path of the folder `path` is in, "" for the account's own. */
export function parentOf(path: string): string {
	return path.slice(0, path.lastIndexOf("/"));
}
