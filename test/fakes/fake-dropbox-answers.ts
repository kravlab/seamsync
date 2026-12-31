import type { HttpResponse } from "../../src/providers/dropbox/http";

/** A Dropbox union value: its tag plus the tag's fields. */
export interface Tagged {
	readonly ".tag": string;
	readonly [field: string]: unknown;
}

/** A response with a JSON body. */
export function json(code: number, body: unknown): HttpResponse {
	return response(code, JSON.stringify(body), "application/json");
}

/** A response with a plain-text body. */
export function status(code: number, body: string): HttpResponse {
	return response(code, body, "text/plain; charset=utf-8");
}

/** A `requestUrl`-shaped response carrying `text` as its body. */
function response(code: number, text: string, contentType: string): HttpResponse {
	const encoded = new TextEncoder().encode(text);
	return {
		status: code,
		headers: { "content-type": contentType },
		text,
		arrayBuffer: encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength),
	};
}

/** A 409 route error, as Dropbox sends it. */
export function routeError(summary: string, error: unknown): HttpResponse {
	return json(409, { error_summary: summary, error });
}

/** The route error for a `path` argument that names no entry of the kind the route needs. */
export function pathNotFound(): HttpResponse {
	return routeError("path/not_found/", { ".tag": "path", path: { ".tag": "not_found" } });
}

/** A 401 auth error. */
export function authError(tag: string): HttpResponse {
	return json(401, { error_summary: `${tag}/`, error: { ".tag": tag } });
}

/** A 400 OAuth error from the token endpoint. */
export function invalidGrant(description: string): HttpResponse {
	return json(400, { error: "invalid_grant", error_description: description });
}

/**
 * A route error with `error`, a WriteError, nested under the field its
 * route gives it: `path` (`upload_session/finish`, `create_folder_v2`),
 * `path_write` (`delete_v2`) or `to` (`move_v2`). `files/upload` has a
 * shape of its own.
 */
export function writeErrorAnswer(field: "path" | "path_write" | "to", error: Tagged): HttpResponse {
	return routeError(`${field}/${tagPath(error)}`, { ".tag": field, [field]: error });
}

/** A WriteError conflict with what is in the way. */
export function conflict(kind: "file" | "folder" | "file_ancestor"): Tagged {
	return { ".tag": "conflict", conflict: { ".tag": kind } };
}

/** The tags of a nested union value as an `error_summary` path, e.g. `conflict/file/`. */
export function tagPath(value: Tagged): string {
	const nested = Object.values(value).find((field): field is Tagged => typeof field === "object" && field !== null && ".tag" in field);
	return `${value[".tag"]}/${nested ? tagPath(nested) : ""}`;
}
