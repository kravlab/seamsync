import type { Clock } from "../../src/engine/ports";
import type { HttpRequest, HttpResponse } from "../../src/providers/dropbox/http";
import type { FakeDropboxAccount } from "./fake-dropbox-account";
import { authError, invalidGrant, json, status } from "./fake-dropbox-answers";
import type { FakeDropboxNumbers } from "./fake-dropbox-numbers";
import type { FakeDropboxAccessToken, FakeDropboxLoginsState } from "./fake-dropbox-state";

/** How long an access token lasts, in seconds, as Dropbox's `expires_in` says. */
export const ACCESS_TOKEN_SECONDS = 14400;

/**
 * The codes and tokens of `FakeDropbox`:
 *
 * - `www.dropbox.com/oauth2/authorize`: played by `approve`, which checks
 *   the query and returns the code the page would show;
 * - `api.dropboxapi.com/oauth2/token`: form-encoded `authorization_code`
 *   (PKCE, checked against the S256 challenge) and `refresh_token` grants;
 *   access tokens last `expires_in` seconds on `clock`; a refused code or
 *   refresh token gives 400 `{"error": "invalid_grant"}`.
 */
export class FakeDropboxLogins {
	private readonly codes = new Map<string, { readonly account: FakeDropboxAccount; readonly challenge: string }>();
	/** Refresh tokens not revoked, with their account. */
	private readonly refreshTokens = new Map<string, FakeDropboxAccount>();
	/** Access tokens issued, expired ones too, by themselves. */
	private readonly accessTokens = new Map<string, FakeDropboxAccessToken>();

	/**
	 * @param appKey the app key the plugin must present as `client_id`
	 * @param clock the service's time, which access tokens expire by
	 * @param numbers the service's numbers, which codes and tokens are named and refused by
	 */
	constructor(
		private readonly appKey: string,
		private readonly clock: Clock,
		private readonly numbers: FakeDropboxNumbers,
	) {}

	/** Every code and token the service would still know, to `restore` later. */
	state(): FakeDropboxLoginsState {
		return {
			codes: [...this.codes].map(([code, { account, challenge }]) => ({ code, accountId: account.accountId, challenge })),
			refreshTokens: [...this.refreshTokens].map(([refreshToken, { accountId }]) => ({ refreshToken, accountId })),
			accessTokens: [...this.accessTokens.values()],
		};
	}

	/** Takes in the codes and tokens of `state`; `accountOf` gives the account with an id the state names. */
	restore(state: FakeDropboxLoginsState, accountOf: (accountId: string) => FakeDropboxAccount): void {
		for (const { code, accountId, challenge } of state.codes) this.codes.set(code, { account: accountOf(accountId), challenge });
		for (const { refreshToken, accountId } of state.refreshTokens) this.refreshTokens.set(refreshToken, accountOf(accountId));
		for (const token of state.accessTokens) this.accessTokens.set(token.accessToken, token);
	}

	/**
	 * Plays `account` approving the plugin on the authorize page at
	 * `authorizeUrl`; returns the code Dropbox shows. Fails on a page the
	 * real service would not serve this way.
	 */
	approve(authorizeUrl: string, account: FakeDropboxAccount): string {
		const url = new URL(authorizeUrl);
		const query = url.searchParams;
		if (`${url.origin}${url.pathname}` !== "https://www.dropbox.com/oauth2/authorize") {
			throw new Error(`not the authorize page: ${authorizeUrl}`);
		}
		if (query.get("client_id") !== this.appKey) throw new Error("wrong client_id");
		if (query.get("response_type") !== "code") throw new Error("response_type is not code");
		if (query.get("code_challenge_method") !== "S256") throw new Error("not S256");
		const challenge = query.get("code_challenge");
		if (!challenge) throw new Error("no code_challenge");
		const code = `code-${this.numbers.next()}`;
		this.codes.set(code, { account, challenge });
		return code;
	}

	/**
	 * Issues a refresh token for `account` directly, as an earlier login
	 * would have: for tests of what a device does once connected.
	 */
	issueRefreshToken(account: FakeDropboxAccount): string {
		const refreshToken = `refresh-${this.numbers.next()}`;
		this.refreshTokens.set(refreshToken, account);
		return refreshToken;
	}

	/** Makes every access token issued so far expire. */
	expireAccessTokens(): void {
		for (const [key, token] of this.accessTokens) this.accessTokens.set(key, { ...token, expired: true });
	}

	/** The token endpoint: code exchange and refresh. */
	async token(request: HttpRequest): Promise<HttpResponse> {
		if (request.contentType !== "application/x-www-form-urlencoded" || typeof request.body !== "string") {
			return status(400, "expected a form-encoded body");
		}
		const form = new URLSearchParams(request.body);
		if (form.get("client_id") !== this.appKey) return invalidGrant("invalid client_id");
		switch (form.get("grant_type")) {
			case "authorization_code": {
				const code = form.get("code") ?? "";
				const issued = this.codes.get(code);
				if (!issued || form.has("redirect_uri")) return invalidGrant("code doesn't exist or has expired");
				const verifier = form.get("code_verifier") ?? "";
				if ((await s256(verifier)) !== issued.challenge) return invalidGrant("invalid code verifier");
				this.codes.delete(code);
				const refreshToken = `refresh-${this.numbers.next()}`;
				this.refreshTokens.set(refreshToken, issued.account);
				return json(200, {
					access_token: this.issueAccessToken(refreshToken),
					token_type: "bearer",
					expires_in: ACCESS_TOKEN_SECONDS,
					refresh_token: refreshToken,
					account_id: issued.account.accountId,
				});
			}
			case "refresh_token": {
				const refreshToken = form.get("refresh_token") ?? "";
				if (!this.accountOf(refreshToken)) return invalidGrant("refresh token is malformed");
				return json(200, {
					access_token: this.issueAccessToken(refreshToken),
					token_type: "bearer",
					expires_in: ACCESS_TOKEN_SECONDS,
				});
			}
			default:
				return status(400, "unsupported grant_type");
		}
	}

	/** Checks the bearer access token, returning its owner or a 401. */
	bearer(
		request: HttpRequest,
	): { readonly account: FakeDropboxAccount; readonly refreshToken: string } | { readonly response: HttpResponse } {
		const accessToken = /^Bearer (.+)$/.exec(request.headers?.Authorization ?? "")?.[1] ?? "";
		const issued = this.accessTokens.get(accessToken);
		const account = issued && this.accountOf(issued.refreshToken);
		if (!issued || !account) return { response: authError("invalid_access_token") };
		if (issued.expired || this.clock.now() >= issued.expiresAt || this.numbers.isRefused("accessTokens", accessToken)) {
			return { response: authError("expired_access_token") };
		}
		return { account, refreshToken: issued.refreshToken };
	}

	/** Disables a refresh token and every access token issued from it. */
	revoke(refreshToken: string): void {
		this.refreshTokens.delete(refreshToken);
		for (const [token, issued] of this.accessTokens) {
			if (issued.refreshToken === refreshToken) this.accessTokens.delete(token);
		}
	}

	/** The account a refresh token opens, unless it was revoked or is refused now. */
	private accountOf(refreshToken: string): FakeDropboxAccount | undefined {
		return this.numbers.isRefused("logins", refreshToken) ? undefined : this.refreshTokens.get(refreshToken);
	}

	/** Issues an access token for `refreshToken`, valid for `ACCESS_TOKEN_SECONDS`. */
	private issueAccessToken(refreshToken: string): string {
		const accessToken = `access-${this.numbers.next()}`;
		const expiresAt = this.clock.now() + ACCESS_TOKEN_SECONDS * 1000;
		this.accessTokens.set(accessToken, { accessToken, refreshToken, expiresAt, expired: false });
		return accessToken;
	}
}

/** The S256 code challenge of a PKCE verifier: unpadded base64url SHA-256. */
async function s256(verifier: string): Promise<string> {
	const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
	return btoa(String.fromCharCode(...digest))
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=+$/, "");
}
