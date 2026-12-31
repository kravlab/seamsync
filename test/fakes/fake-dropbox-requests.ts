import type { HttpRequest, HttpResponse } from "../../src/providers/dropbox/http";
// In jsdom the global `ArrayBuffer` is the window's while Node's built-ins make Node's buffers: `instanceof` tells them apart.
import { isArrayBuffer } from "../../src/obsidian/is-array-buffer";
import { status } from "./fake-dropbox-answers";

/** Marks a request body that is not valid JSON. */
export const invalid = Symbol("invalid");

/**
 * The Content-Type an RPC request arrives with. Without one, Obsidian's
 * `requestUrl` on Android was seen to send a POST as
 * `application/x-www-form-urlencoded`, which Dropbox refuses, so the fake
 * takes it the same way.
 */
function contentTypeOf(request: HttpRequest): string {
	return request.contentType ?? "application/x-www-form-urlencoded";
}

/**
 * Dropbox's answer to an RPC request whose Content-Type is not JSON, as it
 * was seen on Android; undefined for a JSON one.
 */
export function badContentType(route: string, request: HttpRequest): HttpResponse | undefined {
	const contentType = contentTypeOf(request);
	if (contentType === "application/json") return undefined;
	return status(
		400,
		`Error in call to API function "${route}": Bad HTTP "Content-Type" header: "${contentType}".  Expecting one of "application/json", "application/json; charset=utf-8", "text/plain; charset=dropbox-cors-hack".`,
	);
}

/** The JSON argument of an RPC request, `null` for a route without one. */
export function parseBody(request: HttpRequest): unknown {
	if (typeof request.body !== "string") return invalid;
	try {
		return JSON.parse(request.body) as unknown;
	} catch {
		return invalid;
	}
}

/**
 * The `Dropbox-API-Arg` header of a content route, empty when there is
 * none, or the 400 for one that is not ASCII.
 */
export function apiArgHeader(request: HttpRequest): { readonly header: string } | { readonly response: HttpResponse } {
	const header = request.headers?.["Dropbox-API-Arg"] ?? "";
	// HTTP headers carry only ASCII; the real service mangles anything else.
	if (/[^\x20-\x7e]/.test(header)) return { response: status(400, "Dropbox-API-Arg is not ASCII") };
	return { header };
}

/**
 * The argument of a content-upload route, from its ASCII-only
 * `Dropbox-API-Arg` header, and its octet-stream body; or the 400 the
 * service answers to a request without them.
 */
export function contentArg<Arg>(
	request: HttpRequest,
): { readonly arg: Arg; readonly body: ArrayBuffer } | { readonly response: HttpResponse } {
	const argument = apiArgHeader(request);
	if ("response" in argument) return argument;
	const { body } = request;
	if (request.contentType !== "application/octet-stream" || !isArrayBuffer(body)) {
		return { response: status(400, "expected an application/octet-stream body") };
	}
	return { arg: JSON.parse(argument.header) as Arg, body };
}
