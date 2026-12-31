import type { HttpRequest, HttpResponse } from "../../src/providers/dropbox/http";
import type { FakeDropboxAccount } from "./fake-dropbox-account";
import { conflict, json, routeError, status, tagPath, writeErrorAnswer, type Tagged } from "./fake-dropbox-answers";
import type { FakeDropboxNumbers } from "./fake-dropbox-numbers";
import { contentArg } from "./fake-dropbox-requests";
import { refusedTarget } from "./fake-dropbox-write-errors";

/**
 * The uploads of `FakeDropbox`, on `content.dropboxapi.com/2/`:
 * `files/upload` and the sequential upload session routes
 * (`upload_session/start`, `append_v2`, `finish`, with offset checks). The
 * argument is in the `Dropbox-API-Arg` header, which must be ASCII, as HTTP
 * headers are.
 */
export class FakeDropboxUploads {
	/** Upload sessions not finished yet, by session id. */
	private readonly sessions = new Map<string, FakeSession>();

	/**
	 * @param refusedWrite the WriteError tag to refuse every commit with, if
	 *   the service has one, read at every commit
	 * @param writeRefusals the service's WriteError tags still to answer with,
	 *   which each commit takes the next of
	 * @param numbers the service's numbers, for session ids and revisions
	 */
	constructor(
		private readonly refusedWrite: () => string | undefined,
		private readonly writeRefusals: string[],
		private readonly numbers: FakeDropboxNumbers,
	) {}

	/**
	 * `files/upload` in one request, honouring the write `mode` and
	 * `strict_conflict`; the argument must arrive as ASCII-only JSON.
	 */
	upload(account: FakeDropboxAccount, request: HttpRequest): HttpResponse {
		const content = contentArg<CommitInfo>(request);
		if ("response" in content) return content.response;
		const committed = this.commit(account, content.arg, content.body);
		if ("response" in committed) return committed.response;
		// UploadError.path is a struct (UploadWriteFailed), so its fields sit beside the tag.
		return routeError(`path/${tagPath(committed.writeError)}`, {
			".tag": "path",
			reason: committed.writeError,
			upload_session_id: "session",
		});
	}

	/** `files/upload_session/start`: a sequential session holding the first chunk. */
	startSession(request: HttpRequest): HttpResponse {
		const content = contentArg<{ session_type?: string }>(request);
		if ("response" in content) return content.response;
		if (content.arg.session_type !== undefined && content.arg.session_type !== "sequential") {
			return status(400, "only sequential sessions are faked");
		}
		const sessionId = `session-${this.numbers.next()}`;
		this.sessions.set(sessionId, { data: [new Uint8Array(content.body)] });
		return json(200, { session_id: sessionId });
	}

	/**
	 * `files/upload_session/append_v2`: appends a chunk at the cursor's
	 * offset, which must be the session's length so far.
	 */
	appendSession(request: HttpRequest): HttpResponse {
		const content = contentArg<{ cursor: SessionCursor }>(request);
		if ("response" in content) return content.response;
		const session = this.lookUpSession(content.arg.cursor);
		if ("error" in session) return routeError(`${session.error[".tag"]}/`, session.error);
		session.data.push(new Uint8Array(content.body));
		return json(200, null);
	}

	/**
	 * `files/upload_session/finish`: appends the last chunk at the cursor's
	 * offset and commits the session's bytes as `files/upload` would. A
	 * commit refused keeps the session with the chunk appended, as Dropbox
	 * says: "Please retry with empty data body and updated offset."
	 */
	finishSession(account: FakeDropboxAccount, request: HttpRequest): HttpResponse {
		const content = contentArg<{ cursor: SessionCursor; commit: CommitInfo }>(request);
		if ("response" in content) return content.response;
		const session = this.lookUpSession(content.arg.cursor);
		if ("error" in session) {
			return routeError(`lookup_failed/${session.error[".tag"]}/`, { ".tag": "lookup_failed", lookup_failed: session.error });
		}
		session.data.push(new Uint8Array(content.body));
		const whole = new Uint8Array(sessionLength(session));
		let offset = 0;
		for (const chunk of session.data) {
			whole.set(chunk, offset);
			offset += chunk.byteLength;
		}
		const committed = this.commit(account, content.arg.commit, whole.buffer);
		if (!("response" in committed)) {
			// UploadSessionFinishError.path is a union (WriteError), so it nests under its tag.
			return writeErrorAnswer("path", committed.writeError);
		}
		this.sessions.delete(content.arg.cursor.session_id);
		return committed.response;
	}

	/**
	 * The session at `cursor`, or the UploadSessionLookupError Dropbox
	 * answers: `not_found`, or `incorrect_offset` with the offset it
	 * expects.
	 */
	private lookUpSession(cursor: SessionCursor): FakeSession | { readonly error: Tagged } {
		const session = this.sessions.get(cursor.session_id);
		if (!session) return { error: { ".tag": "not_found" } };
		const length = sessionLength(session);
		if (cursor.offset !== length) return { error: { ".tag": "incorrect_offset", correct_offset: length } };
		return session;
	}

	/**
	 * Writes `data` to the commit's path as `files/upload` does, honouring
	 * the write `mode` and `strict_conflict`: the new metadata, or the
	 * WriteError refusing it: `refusedTarget`'s first, then the next of
	 * `writeRefusals`.
	 */
	private commit(
		account: FakeDropboxAccount,
		commit: CommitInfo,
		data: ArrayBuffer,
	): { readonly response: HttpResponse } | { readonly writeError: Tagged } {
		const refused = refusedTarget(commit.path, this.refusedWrite());
		if (refused) return { writeError: refused };
		const refusal = this.writeRefusals.shift();
		if (refusal !== undefined) return { writeError: { ".tag": refusal } };
		const mode = typeof commit.mode === "string" ? { ".tag": commit.mode } : (commit.mode ?? { ".tag": "add" });
		const existing = account.get(commit.path);
		if (existing?.kind === "folder") return { writeError: conflict("folder") };
		if (account.hasFileAbove(commit.path)) return { writeError: conflict("file_ancestor") };
		if (existing && !commit.strict_conflict && existing.data && sameBytes(existing.data, data)) {
			// Identical content is no conflict unless strict_conflict is set.
			return { response: json(200, account.metadata(commit.path)) };
		}
		if (mode[".tag"] === "add" && existing) return { writeError: conflict("file") };
		if (mode[".tag"] === "update" && existing?.rev !== mode.update) return { writeError: conflict("file") };
		account.putFile(commit.path, data.slice(0), this.numbers.nextRevision());
		return { response: json(200, account.metadata(commit.path)) };
	}
}

/** The `files/upload` argument, and a session's `commit`. */
interface CommitInfo {
	readonly path: string;
	readonly mode?: string | { readonly ".tag": string; readonly update?: string };
	readonly autorename?: boolean;
	readonly strict_conflict?: boolean;
}

/** Where an upload session request appends. */
interface SessionCursor {
	readonly session_id: string;
	readonly offset: number;
}

/** An upload session: the chunks received so far. */
interface FakeSession {
	readonly data: Uint8Array[];
}

/** The bytes an upload session holds so far. */
function sessionLength(session: FakeSession): number {
	return session.data.reduce((total, chunk) => total + chunk.byteLength, 0);
}

/** Whether `a` and `b` hold the same bytes. */
function sameBytes(a: ArrayBuffer, b: ArrayBuffer): boolean {
	const left = new Uint8Array(a);
	const right = new Uint8Array(b);
	return left.length === right.length && left.every((byte, index) => byte === right[index]);
}
