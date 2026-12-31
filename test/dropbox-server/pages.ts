/** Which page of the server a browser gets, and what the forms on them do. */
import { AUTHORIZE_PAGE, dropboxUrl } from "./addresses";
import { errorAnswer, type ServerAnswer } from "./exchange";
import type { Failures } from "./failures";
import { failuresPage } from "./failures-page";
import { html, page, type Html } from "./html";
import { loginCodePage, loginPage } from "./login-page";
import type { DropboxStore } from "./store";

/** A request for a page. */
export interface PageRequest {
	readonly method: string;
	/** The path and query asked for. */
	readonly target: string;
	/** The form sent with it, empty if none was. */
	readonly form: URLSearchParams;
}

/** A page: what it shows, and what its form does. */
interface PageRoute {
	/** The answer to a browser that goes to the page. */
	show(): ServerAnswer;
	/** Does what `form` asks, and gives what the browser sees next. */
	submit(form: URLSearchParams): Promise<ServerAnswer>;
}

/** The answer to a request for a page. Rejects if the disk refuses what a form asks. */
export async function answerPage(
	{ method, target, form }: PageRequest,
	store: DropboxStore,
	failures: Failures,
): Promise<ServerAnswer> {
	const route = routeOf(target, store, failures);
	if (!route) return errorAnswer(404, "no such page");
	if (method === "GET") return route.show();
	if (method === "POST") return route.submit(form);
	return errorAnswer(405, "a page takes GET and POST", { Allow: "GET, POST" });
}

/** The page at `target`, if there is one. */
function routeOf(target: string, store: DropboxStore, failures: Failures): PageRoute | undefined {
	if (target.split("?")[0] === "/") return failuresRoute(store, failures);
	const url = dropboxUrl(target);
	if (url?.split("?")[0] === AUTHORIZE_PAGE) return loginRoute(url, store);
	return undefined;
}

/** The page of `failures`. */
function failuresRoute(store: DropboxStore, failures: Failures): PageRoute {
	return {
		show: () => shown(200, failuresPage(store.accounts, failures.list())),
		submit: (form) => {
			const wrong = turn(failures, form);
			// Back to the page with a GET, so that reloading it does not send the form again.
			return Promise.resolve(wrong === undefined ? { status: 303, headers: { Location: "/" }, body: "" } : refused(wrong));
		},
	};
}

/** Turns one of `failures` on or off as `form` says; returns why not if it is wrong. */
function turn(failures: Failures, form: URLSearchParams): string | undefined {
	const id = form.get("failure") ?? "";
	switch (form.get("turn")) {
		case "on":
			return failures.turnOn(id, form.get("value") ?? "");
		case "off":
			return failures.turnOff(id);
		default:
			return "a failure is turned on or off";
	}
}

/** The login page for `authorizeUrl`, Dropbox's own address of it. */
function loginRoute(authorizeUrl: string, store: DropboxStore): PageRoute {
	return {
		show: () => shown(200, loginPage(new URL(authorizeUrl).searchParams.get("client_id") ?? "", store.accounts)),
		submit: async (form) => {
			try {
				return shown(200, loginCodePage(await store.approve(authorizeUrl, form.get("account") ?? "")));
			} catch (error) {
				// Node's own errors have a code: the disk failed, not the approval.
				if (!(error instanceof Error) || "code" in error) throw error;
				return refused(error.message);
			}
		},
	};
}

/** An answer that says why the server does not do what a form asks. */
function refused(reason: string): ServerAnswer {
	return shown(400, page("Fake Dropbox: refused", html`<p>${reason}</p>`));
}

/** An answer that shows `page`. */
function shown(status: number, { markup }: Html): ServerAnswer {
	return { status, headers: { "Content-Type": "text/html; charset=utf-8" }, body: markup };
}
