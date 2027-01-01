import { parentOf } from "../../src/engine/paths";
import { contentHashOf, deletedMetadataOf, metadataOf, type FakeDropboxEntry, type FakeDropboxFile } from "./fake-dropbox-entries";
import type { FakeDropboxAccountState } from "./fake-dropbox-state";

/**
 * A Dropbox account with its App Folder: one tree of entries, keyed by
 * lowercased path, since Dropbox paths are case-insensitive.
 */
export class FakeDropboxAccount {
	private readonly entries = new Map<string, FakeDropboxEntry>();
	/** Every file revision ever stored, by `rev`, as Dropbox keeps file history. */
	private readonly revisions = new Map<string, FakeDropboxFile>();
	/** Paths in the order they changed; a cursor records a position in it. */
	private readonly changeLog: string[] = [];

	/**
	 * @param accountId what `get_current_account` reports
	 * @param fold how the account folds a path's case, as its `path_lower`
	 *   gives it: JavaScript's `toLowerCase` unless a test plays Dropbox
	 *   folding some characters otherwise. It is applied to paths already
	 *   folded too, so folding twice must give what folding once does.
	 * @param lastId the number the account's entry ids count on from
	 */
	constructor(
		readonly accountId: string,
		readonly fold: (path: string) => string = (path) => path.toLowerCase(),
		private lastId = 0,
	) {}

	/**
	 * The account as `state` keeps it, with the bytes `contentOf` gives for
	 * each file's path: see `FakeDropboxRestore`.
	 */
	static restore(state: FakeDropboxAccountState, contentOf: (path: string) => ArrayBuffer | undefined): FakeDropboxAccount {
		const account = new FakeDropboxAccount(state.accountId, undefined, state.lastId);
		for (const path of state.changeLog) account.changeLog.push(path);
		for (const kept of state.entries) {
			if (kept.kind === "folder") {
				account.entries.set(account.fold(kept.path), kept);
				continue;
			}
			const found = contentOf(kept.path);
			const data = found && contentHashOf(found) === kept.contentHash ? found : undefined;
			const file: FakeDropboxFile = { ...kept, data };
			account.entries.set(account.fold(kept.path), file);
			if (data) account.revisions.set(kept.rev, file);
		}
		return account;
	}

	/** What `restore` needs to give this account back: all but the files' bytes, old revisions and a `fold` of its own. */
	state(): FakeDropboxAccountState {
		return {
			accountId: this.accountId,
			lastId: this.lastId,
			entries: [...this.entries.values()].map((entry) => {
				if (entry.kind === "folder") return entry;
				const { kind, path, id, rev, contentHash } = entry;
				return { kind, path, id, rev, contentHash };
			}),
			changeLog: [...this.changeLog],
		};
	}

	/** Creates a folder at `path` ("/Name/..."), with any missing parents. */
	putFolder(path: string): void {
		this.putParents(path);
		if (!this.get(path)) {
			this.entries.set(this.fold(path), { kind: "folder", path, id: this.nextId() });
			this.changeLog.push(path);
		}
	}

	/** Creates or replaces the file at `path`, with any missing parents. */
	putFile(path: string, data: ArrayBuffer, rev: string): void {
		this.putParents(path);
		const id = this.get(path)?.id ?? this.nextId();
		const stored = this.get(path)?.path ?? path;
		const file: FakeDropboxFile = { kind: "file", path: stored, id, data, rev, contentHash: contentHashOf(data) };
		this.entries.set(this.fold(path), file);
		this.revisions.set(rev, file);
		this.changeLog.push(stored);
	}

	/**
	 * The entry a ReadPath names: a path, compared without case, or
	 * `rev:<rev>` for that revision of a file, even one replaced since.
	 */
	read(readPath: string): FakeDropboxEntry | undefined {
		return readPath.startsWith("rev:") ? this.revisions.get(readPath.slice("rev:".length)) : this.get(readPath);
	}

	/** Removes the entry at `path` and everything inside it. */
	remove(path: string): void {
		const lower = this.fold(path);
		for (const [key, entry] of [...this.entries]) {
			if (key === lower || key.startsWith(`${lower}/`)) {
				this.entries.delete(key);
				this.changeLog.push(entry.path);
			}
		}
	}

	/**
	 * Moves the entry at `from` and everything inside it to `to`, with any
	 * missing parents, keeping ids and revisions, and logs every path it
	 * frees and fills.
	 */
	move(from: string, to: string): void {
		this.putParents(to);
		const lower = this.fold(from);
		const moving = [...this.entries].filter(([key]) => key === lower || key.startsWith(`${lower}/`));
		for (const [key, entry] of moving) {
			this.entries.delete(key);
			this.changeLog.push(entry.path);
		}
		for (const [, entry] of moving) {
			const path = to + entry.path.slice(from.length);
			this.entries.set(this.fold(path), { ...entry, path });
			this.changeLog.push(path);
		}
	}

	/**
	 * Every entry now, a folder before what is inside it: a copy, so the
	 * account can be changed while walking it.
	 */
	allEntries(): readonly FakeDropboxEntry[] {
		return [...this.entries.values()];
	}

	/** The entry at `path`, compared without case. */
	get(path: string): FakeDropboxEntry | undefined {
		return this.entries.get(this.fold(path));
	}

	/** Whether any path above `path` holds a file, which nothing can be put below. */
	hasFileAbove(path: string): boolean {
		for (let end = path.lastIndexOf("/"); end > 0; end = path.lastIndexOf("/", end - 1)) {
			if (this.get(path.slice(0, end))?.kind === "file") return true;
		}
		return false;
	}

	/** Whether `path` is `folder` itself or lies below it, compared without case. */
	isWithin(path: string, folder: string): boolean {
		return `${this.fold(path)}/`.startsWith(`${this.fold(folder)}/`);
	}

	/** The bytes of the file at `path`, if there is one. */
	file(path: string): ArrayBuffer | undefined {
		const entry = this.get(path);
		return entry?.kind === "file" ? entry.data : undefined;
	}

	/** Metadata of the entries under `path`, direct children unless `recursive`. */
	children(path: string, recursive: boolean): Record<string, unknown>[] {
		const prefix = `${this.fold(path)}/`;
		return [...this.entries.keys()]
			.filter((key) => key.startsWith(prefix) && (recursive || !key.slice(prefix.length).includes("/")))
			.sort()
			.map((key) => this.metadata(key));
	}

	/** The current end of the change log. */
	changePosition(): number {
		return this.changeLog.length;
	}

	/**
	 * Metadata of the entries under `path` changed since `position` in the
	 * change log, once per entry in order of first change, and the position
	 * after them.
	 */
	changesSince(
		path: string,
		recursive: boolean,
		position: number,
	): { readonly entries: Record<string, unknown>[]; readonly position: number } {
		const prefix = `${this.fold(path)}/`;
		const lastLogged = new Map<string, string>();
		for (const logged of this.changeLog.slice(position)) {
			const key = this.fold(logged);
			if (key.startsWith(prefix) && (recursive || !key.slice(prefix.length).includes("/"))) {
				lastLogged.set(key, logged);
			}
		}
		const entries = [...lastLogged].map(([key, logged]) => {
			const entry = this.entries.get(key);
			return entry ? metadataOf(entry, this.fold) : deletedMetadataOf(logged, this.fold);
		});
		return { entries, position: this.changeLog.length };
	}

	/** The Dropbox metadata of the entry at `path`, tagged like `Metadata`. */
	metadata(path: string): Record<string, unknown> {
		const entry = this.get(path);
		if (!entry) throw new Error(`no entry at ${path}`);
		return metadataOf(entry, this.fold);
	}

	/** The Dropbox metadata of `entry`, one of this account's, its `path_lower` folded as the account folds. */
	metadataOf(entry: FakeDropboxEntry): Record<string, unknown> {
		return metadataOf(entry, this.fold);
	}

	/** Creates the folders above `path`, as a write to it would. */
	private putParents(path: string): void {
		const parent = parentOf(path);
		if (parent !== "") this.putFolder(parent);
	}

	/** A Dropbox-style file id never handed out before in this account. */
	private nextId(): string {
		this.lastId += 1;
		return `id:${this.accountId}-${this.lastId}`;
	}
}
