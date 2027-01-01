import type { Clock } from "../../src/engine/ports";
import type { HttpRequest, HttpResponse } from "../../src/providers/dropbox/http";
import { FakeDropboxAccount } from "./fake-dropbox-account";
import { json, status } from "./fake-dropbox-answers";
import { FakeDropboxCursors } from "./fake-dropbox-cursors";
import { download } from "./fake-dropbox-download";
import { createFolder, deleteEntry, getMetadata, moveEntry } from "./fake-dropbox-files";
import { FakeDropboxLogins } from "./fake-dropbox-logins";
import { FakeDropboxNumbers, type RefusableKind } from "./fake-dropbox-numbers";
import { badContentType, invalid, parseBody } from "./fake-dropbox-requests";
import type { FakeDropboxRestore, FakeDropboxState } from "./fake-dropbox-state";
import { FakeDropboxUploads } from "./fake-dropbox-uploads";
import { ManualClock } from "./manual-clock";

/**
 * An interception that serves the request but loses its response, as when
 * the connection drops after the service acted: the caller gets no response.
 */
export const LOSE_RESPONSE = Symbol("lose response");

/**
 * An in-memory Dropbox HTTP service behind a `requestUrl`-shaped function,
 * for the Dropbox provider's tests (spec, "Testing Decisions", seam 2). It
 * answers the routes the connect step uses, in the shapes of the Dropbox
 * API spec (`dropbox/dropbox-api-spec`) and the official SDKs:
 *
 * - the authorize page, the token endpoint and the check of bearer tokens:
 *   `FakeDropboxLogins`;
 * - RPC routes on `api.dropboxapi.com/2/`: a JSON body (none for routes
 *   without an argument), a bearer access token, 401 with an AuthError for
 *   a bad or expired token, 409 with `{error_summary, error}` route errors;
 *   `list_folder` and its cursors are `FakeDropboxCursors`;
 * - uploads on `content.dropboxapi.com/2/`: `FakeDropboxUploads`;
 * - `files/download`: `download`;
 * - `rev:<rev>` paths for `files/download` and `files/get_metadata`,
 *   over every revision each file has had since the service started;
 * - `files/get_metadata`, `create_folder_v2`, `delete_v2` and `move_v2`:
 *   fake-dropbox-files.ts.
 *
 * Each account's App Folder is a `FakeDropboxAccount`. Every number in a
 * code, token, session id, cursor or revision comes from one counter.
 */
export class FakeDropbox {
	/** Entries per listing page of `list_folder`; tests lower it to force paging. */
	listPageSize = 1000;
	/** Every request received, oldest first. */
	readonly requests: HttpRequest[] = [];
	/** Every response given, oldest first; none for a request answered with no response at all. */
	readonly responses: HttpResponse[] = [];
	/**
	 * Answers to give instead of serving the next requests, oldest first: a
	 * response, an Error for no response at all (offline), `LOSE_RESPONSE`
	 * to serve the request and then give no response, or null to serve that
	 * request as usual.
	 */
	readonly interceptions: (HttpResponse | Error | null | typeof LOSE_RESPONSE)[] = [];
	/**
	 * WriteError tags the next commits answer with instead of writing,
	 * oldest first, such as `too_many_write_operations`: a refusal that
	 * comes only after a session's data arrived.
	 */
	readonly writeRefusals: string[] = [];
	/**
	 * A WriteError tag to answer every write with, changing nothing, while it
	 * is set: `insufficient_space`, `no_write_permission` or
	 * `disallowed_name`. It covers uploads, new folders, deletes and moves,
	 * and comes before `writeRefusals`, using none of them up.
	 */
	refusedWrite: string | undefined = undefined;
	/** Called with each request before it is served: lets a test change the account mid-transfer. */
	onRequest: (request: HttpRequest) => void = () => undefined;

	private readonly accounts = new Map<string, FakeDropboxAccount>();
	private readonly numbers: FakeDropboxNumbers;
	private readonly logins: FakeDropboxLogins;
	private readonly uploads: FakeDropboxUploads;
	private readonly cursors: FakeDropboxCursors;

	/**
	 * @param appKey the app key the plugin must present as `client_id`
	 * @param clock the service's time, which access tokens expire by
	 * @param restored what to go on from; a new service with no account if
	 *   left out
	 */
	constructor(
		readonly appKey: string,
		clock: Clock = new ManualClock(),
		restored?: FakeDropboxRestore,
	) {
		this.numbers = new FakeDropboxNumbers(restored?.state.lastIssued);
		this.logins = new FakeDropboxLogins(appKey, clock, this.numbers);
		this.uploads = new FakeDropboxUploads(() => this.refusedWrite, this.writeRefusals, this.numbers);
		this.cursors = new FakeDropboxCursors(() => this.listPageSize, this.numbers);
		if (restored) this.restore(restored);
	}

	/**
	 * What the service has to keep to go on after a restart, as plain JSON
	 * data for the constructor's `restored`. Left out are the files' bytes,
	 * which the caller keeps by account id and entry path; revisions replaced
	 * since; upload sessions; listings in the middle; an account's own `fold`,
	 * which goes back to `toLowerCase`; and every refusal set for a test.
	 */
	state(): FakeDropboxState {
		return {
			lastIssued: this.numbers.lastIssued,
			...this.logins.state(),
			accounts: [...this.accounts.values()].map((account) => account.state()),
			cursors: this.cursors.state(),
		};
	}

	/** The account with the id `accountId`, if there is one. */
	account(accountId: string): FakeDropboxAccount | undefined {
		return this.accounts.get(accountId);
	}

	/** Takes in the state of an earlier run; fails on one that names an account it does not hold. */
	private restore({ state, contentOf }: FakeDropboxRestore): void {
		for (const kept of state.accounts) {
			const { accountId } = kept;
			this.accounts.set(
				accountId,
				FakeDropboxAccount.restore(kept, (path) => contentOf(accountId, path)),
			);
		}
		/** The restored account with the id `accountId`; fails if there is none. */
		const accountOf = (accountId: string): FakeDropboxAccount => {
			const account = this.accounts.get(accountId);
			if (!account) throw new Error(`the state of the fake Dropbox lacks its account ${accountId}`);
			return account;
		};
		this.logins.restore(state, accountOf);
		this.cursors.restore(state.cursors, accountOf);
	}

	/**
	 * Creates an account with an empty App Folder, folding path case with
	 * `fold` if given. Its entry ids count on from the service's last number,
	 * so they repeat none of an account of that id in a store begun earlier:
	 * see `newDropboxState`.
	 */
	addAccount(accountId: string, fold?: (path: string) => string): FakeDropboxAccount {
		const account = new FakeDropboxAccount(accountId, fold, this.numbers.lastIssued);
		this.accounts.set(accountId, account);
		return account;
	}

	/** The name of a new file revision, for a file put into an account outside a request. */
	nextRevision(): string {
		return this.numbers.nextRevision();
	}

	/** Plays `account` approving the plugin on the authorize page: see `FakeDropboxLogins.approve`. */
	approve(authorizeUrl: string, account: FakeDropboxAccount): string {
		return this.logins.approve(authorizeUrl, account);
	}

	/**
	 * Issues a refresh token for `account` directly, as an earlier login
	 * would have: for tests of what a device does once connected.
	 */
	issueRefreshToken(account: FakeDropboxAccount): string {
		return this.logins.issueRefreshToken(account);
	}

	/** Makes every access token issued so far expire. */
	expireAccessTokens(): void {
		this.logins.expireAccessTokens();
	}

	/**
	 * With `on`, refuses everything of `kind` issued so far and nothing
	 * issued later; without, takes it again, unless it expired or was revoked
	 * meanwhile. Turning on what is on changes nothing: what was issued since
	 * the first time still works. `state()` does not keep it.
	 *
	 * - `accessTokens` are answered `expired_access_token`;
	 * - `logins` lose their refresh tokens, `invalid_grant`, and the access
	 *   tokens got with them, `invalid_access_token`, as a revoked login
	 *   does; an unused code is no login yet and still works;
	 * - `cursors` are answered `reset`.
	 */
	refuseIssued(kind: RefusableKind, on: boolean): void {
		this.numbers.refuseIssued(kind, on);
	}

	/**
	 * The largest body of any request or response so far, in bytes: what
	 * the per-request limit bounds.
	 */
	largestBody(): number {
		const requestSizes = this.requests.map(({ body }) =>
			body === undefined ? 0 : typeof body === "string" ? new TextEncoder().encode(body).byteLength : body.byteLength,
		);
		const responseSizes = this.responses.map((response) => response.arrayBuffer.byteLength);
		return Math.max(0, ...requestSizes, ...responseSizes);
	}

	/** The `requestUrl`-shaped entry point the provider is given. */
	readonly requestUrl = async (request: HttpRequest): Promise<HttpResponse> => {
		this.requests.push(request);
		this.onRequest(request);
		const interception = this.interceptions.shift();
		if (interception instanceof Error) throw interception;
		if (interception === LOSE_RESPONSE) {
			this.responses.push(await this.serve(request));
			throw new Error("connection lost after the request arrived");
		}
		const response = interception ?? (await this.serve(request));
		this.responses.push(response);
		return response;
	};

	/**
	 * Serves one request: the token endpoint, or a route with a bearer
	 * token. It records nothing and takes no interception, so a server that
	 * runs for long and answers through it keeps no body it was sent.
	 */
	async serve(request: HttpRequest): Promise<HttpResponse> {
		if (request.method !== "POST") return status(405, "method not allowed");
		const url = new URL(request.url);
		if (request.url === "https://api.dropboxapi.com/oauth2/token") return await this.logins.token(request);
		const prefix = `${url.origin}/2/`;
		if (!request.url.startsWith(prefix)) return status(404, "unknown host or path");
		const route = request.url.slice(prefix.length);
		const tokenOwner = this.logins.bearer(request);
		if ("response" in tokenOwner) return tokenOwner.response;
		const { account, refreshToken } = tokenOwner;
		if (url.origin === "https://content.dropboxapi.com") {
			if (route === "files/upload") return this.uploads.upload(account, request);
			if (route === "files/upload_session/start") return this.uploads.startSession(request);
			if (route === "files/upload_session/append_v2") return this.uploads.appendSession(request);
			if (route === "files/upload_session/finish") return this.uploads.finishSession(account, request);
			if (route === "files/download") return download(account, request);
			return status(404, "unknown route");
		}
		if (url.origin !== "https://api.dropboxapi.com") return status(404, "unknown host");
		const refused = badContentType(route, request);
		if (refused) return refused;
		const arg = parseBody(request);
		if (arg === invalid) return status(400, "Error in call: could not decode input as JSON");
		switch (route) {
			case "users/get_current_account":
				return json(200, { account_id: account.accountId, name: { display_name: "Test User" } });
			case "auth/token/revoke":
				this.logins.revoke(refreshToken);
				return json(200, null);
			case "files/list_folder":
				return this.cursors.listFolder(account, arg as { path: string; recursive?: boolean });
			case "files/list_folder/continue":
				return this.cursors.listFolderContinue(account, arg as { cursor: string });
			case "files/get_metadata":
				return getMetadata(account, arg as { path: string });
			case "files/create_folder_v2":
				return createFolder(account, arg as { path: string; autorename?: boolean }, this.refusedWrite);
			case "files/delete_v2":
				return deleteEntry(account, arg as { path: string; parent_rev?: string }, this.refusedWrite);
			case "files/move_v2":
				return moveEntry(account, arg as { from_path: string; to_path: string }, this.refusedWrite);
			default:
				return status(404, `unknown route ${route}`);
		}
	}
}
