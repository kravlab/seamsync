/** Real HTTP requests to the fake Dropbox server, for its tests. */
import { request as startRequest, type IncomingMessage } from "node:http";
import type { HttpClient } from "../../src/providers/dropbox/http";
import { serverUrl } from "./addresses";
import { readBody } from "./exchange";

/** What to send beside the method and the URL. */
export interface Sent {
	readonly headers?: Readonly<Record<string, string>>;
	/** The body's bytes, or its text as UTF-8; no body if left out. */
	readonly body?: string | ArrayBuffer;
}

/** A whole answer as it arrived. */
export interface Answer {
	readonly status: number;
	/** By lower-case name. */
	readonly headers: Readonly<Record<string, string>>;
	readonly text: string;
	readonly arrayBuffer: ArrayBuffer;
}

/**
 * Sends one request to `url` and resolves to its answer, whatever its
 * status. Rejects when no whole answer arrives.
 */
export async function send(method: string, url: string, { headers = {}, body }: Sent = {}): Promise<Answer> {
	const response = await new Promise<IncomingMessage>((resolve, reject) => {
		const request = startRequest(url, { method, headers }, resolve);
		request.on("error", reject);
		request.end(typeof body === "string" ? body : new Uint8Array(body ?? new ArrayBuffer(0)));
	});
	const arrayBuffer = await readBody(response);
	return {
		status: response.statusCode ?? 0,
		headers: Object.fromEntries(Object.entries(response.headers).map(([name, value]) => [name, String(value)])),
		text: new TextDecoder().decode(arrayBuffer),
		arrayBuffer,
	};
}

/** A device's HTTP client, and what went through it. */
export interface DeviceHttp {
	/** Sends each of Dropbox's requests to the server instead; rejects when no response arrives, as Obsidian's `requestUrl` does. */
	readonly send: HttpClient;
	/** The largest request or response body so far, in bytes. */
	largestBody(): number;
}

/** The HTTP client of a device whose Dropbox is the server at `address()`, asked at each request. */
export function deviceHttp(address: () => string): DeviceHttp {
	let largest = 0;
	return {
		send: async ({ url, method, contentType, body, headers }) => {
			const sent = typeof body === "string" ? new TextEncoder().encode(body).byteLength : (body?.byteLength ?? 0);
			largest = Math.max(largest, sent);
			const answer = await send(method, serverUrl(address(), url), {
				headers: { ...headers, ...(contentType === undefined ? {} : { "Content-Type": contentType }) },
				body,
			});
			largest = Math.max(largest, answer.arrayBuffer.byteLength);
			return answer;
		},
		largestBody: () => largest,
	};
}
