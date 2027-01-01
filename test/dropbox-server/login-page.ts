/** What stands in for Dropbox's authorize page. */
import { html, page, type Html } from "./html";

/**
 * Offers `accounts` to the app that asks with `appKey`; the button of each
 * sends its id as `account` to the page's own URL.
 */
export function loginPage(appKey: string, accounts: readonly { readonly id: string; readonly name: string }[]): Html {
	return page(
		"Fake Dropbox: log in",
		html`<p>An app asks for access to an account. Choose the account to get its login code.</p>
			<p>App key: ${appKey}</p>
			<form method="post">
				${accounts.map(({ id, name }) => html`<p><button name="account" value="${id}">${name}</button></p>`)}
			</form>`,
	);
}

/** Shows the login code `code`, for the user to copy by hand: a script may reach the clipboard only over https. */
export function loginCodePage(code: string): Html {
	return page(
		"Fake Dropbox: login code",
		html`<p>Paste this login code into the plugin. It works once.</p>
			<p><code>${code}</code></p>`,
	);
}
