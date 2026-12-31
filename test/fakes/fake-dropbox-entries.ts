/** The entries of a fake App Folder and their metadata as Dropbox gives it. */
import { sha256, sha256Hex } from "../support/sha256";

/** A file revision of a fake App Folder. */
export interface FakeDropboxFile {
	readonly kind: "file";
	/** Its App-Folder path as written; only the case of the last component is sure to be the entry's own. */
	readonly path: string;
	readonly id: string;
	/**
	 * Its bytes; undefined for a restored file whose bytes were gone or
	 * others, until it is replaced or removed: see `FakeDropboxRestore`.
	 */
	readonly data: ArrayBuffer | undefined;
	readonly rev: string;
	/** Dropbox's `content_hash` of the bytes the revision was stored with. */
	readonly contentHash: string;
}

/** One entry of a fake App Folder. */
export type FakeDropboxEntry = { readonly kind: "folder"; readonly path: string; readonly id: string } | FakeDropboxFile;

/** The Dropbox metadata of `entry`, tagged like `Metadata`, its `path_lower` folded with `fold`. */
export function metadataOf(entry: FakeDropboxEntry, fold: (path: string) => string): Record<string, unknown> {
	const common = {
		name: entry.path.slice(entry.path.lastIndexOf("/") + 1),
		path_lower: fold(entry.path),
		path_display: entry.path,
		id: entry.id,
	};
	return entry.kind === "folder"
		? { ".tag": "folder", ...common }
		: { ".tag": "file", ...common, rev: entry.rev, size: entry.data?.byteLength ?? 0, content_hash: entry.contentHash };
}

/**
 * Dropbox's `content_hash` of `data` (developers/reference/content-hash):
 * the SHA-256 of the SHA-256 digests of its 4 MiB blocks, as hex.
 */
export function contentHashOf(data: ArrayBuffer): string {
	const block = 4 * 1024 * 1024;
	const count = Math.ceil(data.byteLength / block);
	const digests = new Uint8Array(count * 32);
	for (let index = 0; index < count; index += 1) {
		digests.set(sha256(new Uint8Array(data.slice(index * block, (index + 1) * block))), index * 32);
	}
	return sha256Hex(digests);
}

/** The Dropbox `DeletedMetadata` of an entry deleted at `path`, its `path_lower` folded with `fold`. */
export function deletedMetadataOf(path: string, fold: (path: string) => string): Record<string, unknown> {
	return {
		".tag": "deleted",
		name: path.slice(path.lastIndexOf("/") + 1),
		path_lower: fold(path),
		path_display: path,
	};
}
