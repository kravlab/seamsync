/**
 * Which address of the fake Dropbox server stands for which of Dropbox's.
 * It imports nothing, so a build can use it as well as the server and its
 * tests.
 */

/** Dropbox's website, whose addresses are all pages. */
export const WEBSITE = "https://www.dropbox.com";

/** The page where a user approves the plugin and gets the login code. */
export const AUTHORIZE_PAGE = `${WEBSITE}/oauth2/authorize`;

/** Dropbox's hosts, each with the path that stands for it on the server. */
const ADDRESSES = [
	{ dropbox: WEBSITE, path: "/www" },
	{ dropbox: "https://api.dropboxapi.com", path: "/api" },
	{ dropbox: "https://content.dropboxapi.com", path: "/content" },
] as const;

/**
 * Where the server at `address` (`http://127.0.0.1:8080`) answers what
 * Dropbox answers at `url`: the same path and query, below the path of
 * Dropbox's host. Fails on a URL of any other host.
 */
export function serverUrl(address: string, url: string): string {
	const found = ADDRESSES.find(({ dropbox }) => url.startsWith(`${dropbox}/`));
	if (!found) throw new Error(`not an address of Dropbox: ${url}`);
	return `${address}${found.path}${url.slice(found.dropbox.length)}`;
}

/**
 * Dropbox's URL that `target`, the path and query of a request to the
 * server, stands for; undefined if it stands for none.
 */
export function dropboxUrl(target: string): string | undefined {
	const found = ADDRESSES.find(({ path }) => target.startsWith(`${path}/`));
	return found && `${found.dropbox}${target.slice(found.path.length)}`;
}
