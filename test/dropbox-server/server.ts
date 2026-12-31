import { mkdirSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { isIPv6, type AddressInfo } from "node:net";
import { clearTimeout, setTimeout } from "node:timers";
import { json } from "../fakes/fake-dropbox-answers";
import { dropboxUrl, WEBSITE } from "./addresses";
import { closable } from "./closable-store";
import { dropboxAnswer, dropboxRequest, errorAnswer, readBody, sendAnswer, type ServerAnswer } from "./exchange";
import { Failures, UNDISTURBED, type Fate } from "./failures";
import { answerPage } from "./pages";
import { openStore, type DropboxStore, type DropboxStoreOptions } from "./store";

/** What to start a server with, beside what its store is opened with. */
export interface DropboxServerOptions extends DropboxStoreOptions {
	/** The address of this computer to listen on, such as `127.0.0.1`. */
	readonly host: string;
	/** The port to listen on; 0 for a free one. */
	readonly port: number;
	/** Takes a message for whoever runs the server. */
	readonly log: (message: string) => void;
}

/** A running server. */
export interface DropboxServer {
	/** Where it answers: `http://<host>:<port>`. */
	readonly address: string;
	/** Its accounts, with the folders of their files. */
	readonly accounts: DropboxStore["accounts"];
	/**
	 * Ends every connection at once, responses held back included; resolves
	 * once the request being served is on disk. Those behind it are not served.
	 */
	close(): Promise<void>;
}

/**
 * Starts a fake Dropbox that answers over HTTP, kept on disk by `openStore`
 * in `folder`, which is created if it is missing. At its address are the
 * page that turns failures on and off, every one off after a start, and,
 * below the paths of addresses.ts, the login page and the API.
 *
 * Rejects, with the folder untouched, if it cannot listen: the port is in
 * use, or the address is not this computer's. Rejects with the store's
 * error, no longer listening, if the store cannot open.
 */
export async function startDropboxServer({ host, port, log, ...storeOptions }: DropboxServerOptions): Promise<DropboxServer> {
	const server = createServer();
	// Before the store opens: with the port taken, another server may be running on the folder, which must stay untouched.
	await listen(server, host, port);
	const store = closable(openOrStop(server, storeOptions));
	const failures = new Failures(store.dropbox);

	/** The answer to `incoming`, a request for a page whose whole body is `body`. */
	const pageAnswer = ({ method = "", url: target = "" }: IncomingMessage, body: ArrayBuffer): Promise<ServerAnswer> =>
		answerPage({ method, target, form: new URLSearchParams(new TextDecoder().decode(body)) }, store, failures);
	/** The answer to `incoming`, a request for Dropbox's `url` whose whole body is `body`. */
	const apiAnswer = async (incoming: IncomingMessage, url: string, body: ArrayBuffer, fate: Fate): Promise<ServerAnswer> => {
		if (incoming.method !== "POST") return errorAnswer(405, "the API takes only POST", { Allow: "POST" });
		if (fate.kind === "rateLimit") return rateLimited(fate.retryAfter);
		if (fate.kind === "serverError") return errorAnswer(500, "an error of the fake Dropbox, turned on in its failures page");
		return dropboxAnswer(await store.serve(dropboxRequest(url, incoming, body)));
	};
	/** Answers one request, or cuts it off. */
	const answer = async (incoming: IncomingMessage, outgoing: ServerResponse): Promise<void> => {
		const target = incoming.url ?? "";
		const url = apiUrl(target);
		const fate: Fate = url === undefined ? UNDISTURBED : failures.fate();
		if (fate.kind === "cut") {
			outgoing.destroy();
			return;
		}
		// The whole body comes first, whatever the answer: unread data can reset the connection and lose the answer.
		const body = await readBody(incoming).catch(() => undefined);
		if (!body) return; // The sender is gone.
		const found = await (url === undefined ? pageAnswer(incoming, body) : apiAnswer(incoming, url, body, fate)).catch(
			(error: unknown) => {
				// The reason stays out of the answer: an error of the disk names folders of this computer.
				log(`${incoming.method} ${target.split("?")[0]}: ${error instanceof Error ? error.message : String(error)}`);
				return errorAnswer(500, "the fake Dropbox failed; its log says why");
			},
		);
		if (fate.kind === "serve" && fate.loseResponse) outgoing.destroy();
		// Cut off here, or by a device that gave up or a server that closes: nobody waits for the answer any more.
		if (outgoing.destroyed) return;
		const timer = setTimeout(() => sendAnswer(outgoing, found), fate.delayMs);
		outgoing.once("close", () => clearTimeout(timer));
	};
	server.on("request", (incoming, outgoing) => void answer(incoming, outgoing));
	return {
		address: `http://${isIPv6(host) ? `[${host}]` : host}:${(server.address() as AddressInfo).port}`,
		accounts: store.accounts,
		close: async () => {
			const stopped = new Promise((resolve) => server.close(resolve));
			server.closeAllConnections();
			await Promise.all([stopped, store.close()]);
		},
	};
}

/** Dropbox's answer to one request too many, asking to wait `seconds`. */
function rateLimited(seconds: number): ServerAnswer {
	const answer = dropboxAnswer(
		json(429, { error_summary: "too_many_requests/", error: { reason: { ".tag": "too_many_requests" }, retry_after: seconds } }),
	);
	return { ...answer, headers: { ...answer.headers, "Retry-After": String(seconds) } };
}

/** Dropbox's URL of the API request that `target` stands for; undefined for a page. */
function apiUrl(target: string): string | undefined {
	const url = dropboxUrl(target);
	return url?.startsWith(`${WEBSITE}/`) ? undefined : url;
}

/** Resolves once `server` listens on `port` of `host`; rejects with the reason, in plain words where a user can act on it. */
function listen(server: Server, host: string, port: number): Promise<void> {
	return new Promise((resolve, reject) => {
		server.once("error", (error: Error & { readonly code?: string }) => {
			const reasons: Record<string, string> = {
				EADDRINUSE: `port ${port} of ${host} is in use; another fake Dropbox may be running`,
				EADDRNOTAVAIL: `${host} is not an address of this computer`,
			};
			const reason = reasons[error.code ?? ""];
			reject(reason === undefined ? error : new Error(reason));
		});
		server.listen(port, host, resolve);
	});
}

/** Opens the store, creating its folder if there is none; if it cannot, stops `server` listening and throws why. */
function openOrStop(server: Server, options: DropboxStoreOptions): DropboxStore {
	try {
		mkdirSync(options.folder, { recursive: true });
		return openStore(options);
	} catch (error) {
		server.close();
		throw error;
	}
}
