import type { HttpRequest, HttpResponse } from "../../src/providers/dropbox/http";
import type { FakeDropboxAccount } from "./fake-dropbox-account";
import { pathNotFound, status } from "./fake-dropbox-answers";
import { apiArgHeader } from "./fake-dropbox-requests";

/**
 * `files/download`: the file's bytes, or `path/not_found` for a path
 * holding no file. With `Range: bytes=start-end` it answers `206` with
 * those bytes and `Content-Range`, as on both mobile platforms; a range
 * past the end gets `416`, which Dropbox does not document.
 *
 * The argument is in the `Dropbox-API-Arg` header, which must be ASCII, as
 * HTTP headers are; the metadata comes back in `Dropbox-API-Result`.
 */
export function download(account: FakeDropboxAccount, request: HttpRequest): HttpResponse {
	const argument = apiArgHeader(request);
	if ("response" in argument) return argument.response;
	if (request.body !== undefined) return status(400, "a download has no body");
	const { path } = JSON.parse(argument.header) as { path: string };
	const entry = account.read(path);
	if (entry?.kind !== "file" || !entry.data) {
		return pathNotFound();
	}
	const { data } = entry;
	const headers = {
		"content-type": "application/octet-stream",
		"dropbox-api-result": JSON.stringify(account.metadataOf(entry)).replace(
			/[\u007f-\uffff]/g,
			(character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`,
		),
	};
	const range = request.headers?.Range;
	if (range === undefined) return { status: 200, headers, text: "", arrayBuffer: data.slice(0) };
	const bounds = /^bytes=(\d+)-(\d+)$/.exec(range);
	if (!bounds) return status(400, `unsupported Range: ${range}`);
	const start = Number(bounds[1]);
	const end = Math.min(Number(bounds[2]), data.byteLength - 1);
	if (start > end) return status(416, "range not satisfiable");
	return {
		status: 206,
		headers: { ...headers, "content-range": `bytes ${start}-${end}/${data.byteLength}` },
		text: "",
		arrayBuffer: data.slice(start, end + 1),
	};
}
