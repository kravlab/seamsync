/**
 * Dropbox's addresses, the only ones the provider sends a request to or
 * opens in a browser. They have a file of their own because
 * `pnpm dev:fake` (scripts/dev-fake.mjs) replaces the hosts in it, in its
 * own build alone, with the fake Dropbox server's: every address must be
 * here, whole and as a plain string literal.
 */

/** What the name of an RPC route is appended to. */
export const API_URL = "https://api.dropboxapi.com/2/";

/** What the name of a route that uploads or downloads content is appended to. */
export const CONTENT_URL = "https://content.dropboxapi.com/2/";

/** The token endpoint: gives tokens for a login code or a refresh token. */
export const TOKEN_URL = "https://api.dropboxapi.com/oauth2/token";

/** The page where a user approves the plugin and gets the login code. */
export const AUTHORIZE_URL = "https://www.dropbox.com/oauth2/authorize";
