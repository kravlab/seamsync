/** One HTTP exchange of the server, between Node's shapes and those the fake Dropbox takes and gives. */
import type { IncomingMessage, ServerResponse } from "node:http";
import type { HttpRequest, HttpResponse } from "../../src/providers/dropbox/http";

/** The whole body of `incoming`, a request or a response. Rejects if the connection closes before its end. */
export async function readBody(incoming: IncomingMessage): Promise<ArrayBuffer> {
	const chunks: Uint8Array[] = [];
	for await (const chunk of incoming) chunks.push(chunk as Uint8Array);
	const whole = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.byteLength, 0));
	let offset = 0;
	for (const chunk of chunks) {
		whole.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return whole.buffer;
}

/** The request for Dropbox's `url` that arrived as `incoming` with `body`, as a device's HTTP client is given it. */
export function dropboxRequest(url: string, { headers }: IncomingMessage, body: ArrayBuffer): HttpRequest {
	// Without parameters, which phones may add (`; charset=utf-8`) and the fake does not expect.
	const contentType = headers["content-type"]?.split(";")[0]?.trim();
	const passedOn: Record<string, string> = {};
	for (const name of PASSED_ON) {
		const value = headers[name.toLowerCase()];
		if (typeof value === "string") passedOn[name] = value;
	}
	return {
		url,
		method: "POST",
		contentType,
		body: bodyOf(contentType, body),
		headers: passedOn,
		throw: false,
	};
}

/** The headers the fake Dropbox reads, by the names it reads them under. */
const PASSED_ON = ["Authorization", "Dropbox-API-Arg", "Range"];

/**
 * A body as the device gave it to its HTTP client: file content as bytes,
 * an empty file's too; anything else as text; none if nothing arrived.
 */
function bodyOf(contentType: string | undefined, body: ArrayBuffer): string | ArrayBuffer | undefined {
	if (contentType === "application/octet-stream") return body;
	return body.byteLength === 0 ? undefined : new TextDecoder().decode(body);
}

/** What to answer a request with. */
export interface ServerAnswer {
	readonly status: number;
	readonly headers: Readonly<Record<string, string>>;
	/** The body's bytes, or its text, sent as UTF-8. */
	readonly body: string | ArrayBuffer;
}

/** The fake Dropbox's answer, to be given byte for byte. */
export function dropboxAnswer({ status, headers, arrayBuffer }: HttpResponse): ServerAnswer {
	return { status, headers, body: arrayBuffer };
}

/** An answer of the server's own that says in one line why the request got no other. */
export function errorAnswer(status: number, reason: string, headers: Readonly<Record<string, string>> = {}): ServerAnswer {
	return { status, headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" }, body: reason };
}

/**
 * Answers with `answer`, and closes the connection: Chromium, which Obsidian
 * runs on, silently sends a request again when the connection it reused
 * closes without a response, so a "lost response" would be served twice.
 */
export function sendAnswer(outgoing: ServerResponse, { status, headers, body }: ServerAnswer): void {
	const bytes = typeof body === "string" ? new TextEncoder().encode(body) : new Uint8Array(body);
	outgoing.writeHead(status, { ...headers, "Content-Length": bytes.byteLength, Connection: "close" });
	outgoing.end(bytes);
}
