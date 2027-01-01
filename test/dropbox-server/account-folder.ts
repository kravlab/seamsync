import { Buffer } from "node:buffer";
import { mkdirSync, readdirSync, renameSync, rmSync, type BigIntStats } from "node:fs";
import { join } from "node:path";
import { nameOf, parentOf } from "../../src/engine/paths";
import type { FakeDropboxAccount } from "../fakes/fake-dropbox-account";
import type { FakeDropboxEntry } from "../fakes/fake-dropbox-entries";
import { ensureFolder, entriesIn, pathInside, readIfThere, statOf, writeWhole, type DiskEntry } from "./disk";

/** What the account's folder held when last looked at or written. */
interface KnownEntry extends DiskEntry {
	/** For a file, the revision whose bytes it holds. */
	readonly rev?: string;
	/** For a folder, its id in the account, which a move keeps: what tells it from a deleted one. */
	readonly id?: string;
}

/** Keeps an account of the service and its folder on disk alike. */
export class AccountFolder {
	/** What is on disk, by the account's folded path, a folder before what is inside it. */
	private known = new Map<string, KnownEntry>();

	/**
	 * @param folder the account's folder
	 * @param writingFolder where files are written before they are moved into place
	 */
	constructor(
		readonly folder: string,
		private readonly writingFolder: string,
	) {}

	/**
	 * Looks at the folder for a restart; returns what gives the service the
	 * bytes of `account`'s file at a path, as `FakeDropboxRestore` asks.
	 * `account` is the one kept, restored without any bytes.
	 */
	contentFor(account: FakeDropboxAccount): (path: string) => ArrayBuffer | undefined {
		this.known = entriesIn(this.folder, account);
		return (path) => {
			const key = account.fold(path);
			const found = this.known.get(key);
			const entry = account.get(path);
			if (found?.kind !== "file" || entry?.kind !== "file") return undefined;
			this.known.set(key, { ...found, rev: entry.rev });
			return readIfThere(join(this.folder, found.path));
		};
	}

	/**
	 * Takes into `account` what changed on disk since the folder was last
	 * looked at or written, as another device's changes: whatever the folder
	 * holds is the truth. A folder that is not there is made, holding
	 * nothing: its deletion deleted everything in the account.
	 *
	 * @param nextRevision names a new file revision
	 */
	takeIn(account: FakeDropboxAccount, nextRevision: () => string): void {
		ensureFolder(this.folder);
		const found = entriesIn(this.folder, account);
		for (const { path, kind } of account.allEntries()) {
			if (account.get(path) && found.get(account.fold(path))?.kind !== kind) account.remove(path);
		}
		const known = new Map<string, KnownEntry>();
		for (const [key, entry] of found) {
			const kept = account.get(entry.path);
			if (kept && nameOf(kept.path) !== nameOf(entry.path)) account.move(kept.path, entry.path);
			if (entry.kind === "folder") {
				account.putFolder(entry.path);
				known.set(key, { ...entry, id: account.get(entry.path)?.id });
			} else {
				const rev = this.takeInFile(account, key, entry, nextRevision);
				if (rev !== undefined) known.set(key, { ...entry, rev });
			}
		}
		this.known = known;
	}

	/** Takes the file `found` into `account` if its bytes are new; returns its revision, or undefined if it is gone meanwhile. */
	private takeInFile(account: FakeDropboxAccount, key: string, found: DiskEntry, nextRevision: () => string): string | undefined {
		const entry = account.get(found.path);
		const file = entry?.kind === "file" ? entry : undefined;
		const known = this.known.get(key);
		if (file?.data && known?.rev === file.rev && sameStat(known.stat, found.stat)) return file.rev;
		const data = readIfThere(join(this.folder, found.path));
		if (!data) {
			if (file) account.remove(found.path);
			return undefined;
		}
		// Only touched, or written over with what it held.
		if (file?.data && Buffer.from(file.data).equals(new Uint8Array(data))) return file.rev;
		const rev = nextRevision();
		account.putFile(found.path, data, rev);
		return rev;
	}

	/**
	 * Writes to disk what a request changed in `account`. What a move adds
	 * is there before what it frees goes, so a disk that refuses the one
	 * loses no file. A moved folder takes what the account ignores in it
	 * along; a deleted folder goes with everything in it, that included.
	 */
	writeOut(account: FakeDropboxAccount): void {
		for (const entry of account.allEntries()) {
			const known = this.known.get(account.fold(entry.path));
			if (!known || (entry.kind === "file" && known.rev !== entry.rev)) this.put(account, entry, known);
		}
		this.takeIgnoredAlong(account);
		for (const [key, { path }] of [...this.known]) {
			if (account.get(path)) continue;
			// Its folder may have taken it along already.
			if (this.known.has(parentOf(key)) || parentOf(key) === "") {
				rmSync(pathInside(this.folder, path), { recursive: true, force: true });
			}
			this.known.delete(key);
		}
	}

	/**
	 * Renames what is in a moved folder but not known, so ignored by the
	 * account, into the folder's new place: the removal of the old one would
	 * destroy it. A link is renamed as itself, never followed.
	 */
	private takeIgnoredAlong(account: FakeDropboxAccount): void {
		const paths = new Map(account.allEntries().map(({ id, path }) => [id, path]));
		for (const { path, id } of this.known.values()) {
			const movedTo = id !== undefined && !account.get(path) ? paths.get(id) : undefined;
			const to = movedTo && this.known.get(account.fold(movedTo))?.path;
			if (!to) continue;
			for (const name of readdirSync(pathInside(this.folder, path))) {
				const child = `${path}/${name}`;
				if (this.known.get(account.fold(child))?.path === child) continue;
				renameSync(pathInside(this.folder, child), pathInside(this.folder, `${to}/${name}`));
			}
		}
	}

	/** Creates `entry` on disk, or replaces the file `known` with it; fails if something the account ignores is in its place. */
	private put(account: FakeDropboxAccount, entry: FakeDropboxEntry, known: KnownEntry | undefined): void {
		const path = known?.path ?? this.diskPathOf(account, entry.path);
		const target = pathInside(this.folder, path);
		if (!known && statOf(target)) throw new Error(`${target} is something the account does not hold`);
		if (entry.kind === "folder") mkdirSync(target);
		else if (entry.data) writeWhole(this.writingFolder, target, entry.data);
		const stat = statOf(target);
		if (!stat) throw new Error(`${target} vanished as it was written`);
		const kept = entry.kind === "file" ? { rev: entry.rev } : { id: entry.id };
		this.known.set(account.fold(entry.path), { kind: entry.kind, path, stat, ...kept });
	}

	/** Where a new entry at `path` goes: into its parent as that is on disk, whose case may differ from `path`'s. */
	private diskPathOf(account: FakeDropboxAccount, path: string): string {
		const parent = parentOf(path);
		return `${this.known.get(account.fold(parent))?.path ?? parent}/${nameOf(path)}`;
	}
}

/** Whether a file with the stat `a` once and `b` now is the same file, not written to in between. */
function sameStat(a: BigIntStats, b: BigIntStats): boolean {
	return a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
}
