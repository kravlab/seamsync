/**
 * What a `FakeDropbox` keeps from one run of a server to the next, as plain
 * JSON data: see `FakeDropbox.state` and `FakeDropboxRestore`.
 */

/** Everything a `FakeDropbox` keeps; it survives `JSON.stringify` and `JSON.parse`. */
export interface FakeDropboxState extends FakeDropboxLoginsState {
	/** The last number the service handed out; the next run counts on from it. */
	readonly lastIssued: number;
	readonly accounts: readonly FakeDropboxAccountState[];
	/** The cursors at the end of a listing; one in the middle is left out, so it answers `reset` and the client lists again. */
	readonly cursors: readonly FakeDropboxCursorState[];
}

/**
 * The state of a brand-new service with no account, whose numbers go on
 * from `lastIssued`. A server that may begin its store anew passes the
 * current time in ms: a device can then not mistake a code, token, cursor,
 * revision or entry id of the new store for one it remembers from the old.
 */
export function newDropboxState(lastIssued: number): FakeDropboxState {
	return { lastIssued, codes: [], refreshTokens: [], accessTokens: [], accounts: [], cursors: [] };
}

/** The codes and tokens of a service, each naming its account by id. */
export interface FakeDropboxLoginsState {
	/** Codes not exchanged yet, with the PKCE challenge of their authorize page. */
	readonly codes: readonly { readonly code: string; readonly accountId: string; readonly challenge: string }[];
	/** Refresh tokens not revoked. */
	readonly refreshTokens: readonly { readonly refreshToken: string; readonly accountId: string }[];
	/**
	 * Access tokens of those logins, expired ones too: the service answers
	 * `invalid_access_token` to one it does not know, which the plugin takes
	 * for a revoked login.
	 */
	readonly accessTokens: readonly FakeDropboxAccessToken[];
}

/** An access token issued. */
export interface FakeDropboxAccessToken {
	readonly accessToken: string;
	/** The login it was got with. */
	readonly refreshToken: string;
	/** When it expires, in ms on the service's clock. */
	readonly expiresAt: number;
	/** Whether `expireAccessTokens` expired it early. */
	readonly expired: boolean;
}

/** An account and its App Folder. */
export interface FakeDropboxAccountState {
	readonly accountId: string;
	/** The number in the last entry id the account handed out. */
	readonly lastId: number;
	/** Its entries, a folder before what is inside it. */
	readonly entries: readonly FakeDropboxEntryState[];
	/** The paths changed so far, oldest first; a cursor's position counts them. */
	readonly changeLog: readonly string[];
}

/** An entry: a folder, or a file without its bytes, which the restoring side holds. */
type FakeDropboxEntryState =
	| { readonly kind: "folder"; readonly path: string; readonly id: string }
	| {
			readonly kind: "file";
			readonly path: string;
			readonly id: string;
			readonly rev: string;
			/** Dropbox's `content_hash` of the bytes, which the bytes given back must match. */
			readonly contentHash: string;
	  };

/** A cursor at the end of a listing of `path`. */
export interface FakeDropboxCursorState {
	readonly cursor: string;
	readonly accountId: string;
	readonly path: string;
	readonly recursive: boolean;
	/** How many of the account's changes the listing has seen. */
	readonly position: number;
}

/** What to start a `FakeDropbox` from. */
export interface FakeDropboxRestore {
	/** What an earlier run's `state()` gave. */
	readonly state: FakeDropboxState;
	/**
	 * The bytes of the file at `path` of an account, or undefined if they are
	 * gone. A file whose bytes match the hash in the state is as it was, with
	 * its id and revision. One whose bytes are gone or others is an entry with
	 * no `data`, whose revision cannot be read: before the service answers any
	 * request, whoever restores must walk the entries (`allEntries`) and
	 * replace each such file (`putFile`, which keeps its id, with a
	 * `nextRevision()`) or `remove` it. The change feed then reports it as any
	 * other change.
	 */
	readonly contentOf: (accountId: string, path: string) => ArrayBuffer | undefined;
}
