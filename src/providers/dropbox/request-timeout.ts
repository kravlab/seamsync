/**
 * The Request timeout (spec, "Request timeout"): a request to Dropbox that
 * gets no answer within it counts as no answer at all, so it fails
 * `transient`, as when the network is lost. Obsidian cannot abort a request
 * that was sent: its late answer or failure is ignored.
 */
import { ProviderError } from "../../engine/provider";
import type { HttpClient } from "./http";
import type { DropboxOptions } from "./options";

/**
 * A request that got no answer within the Request timeout: `transient`, told
 * apart from an ordinary lost network because it is not sent again within
 * the same sync.
 */
export class RequestTimedOut extends ProviderError {
	/** @param url where the request went */
	constructor(url: string) {
		super({ category: "transient" }, `no response from ${url} within the Request timeout`);
	}
}

/**
 * `http` with the Request timeout on each request: `requestTimeout` is read
 * when the request is sent, and the timer runs on `scheduler`.
 */
export function withRequestTimeout({
	http,
	scheduler,
	requestTimeout,
}: Pick<DropboxOptions, "http" | "scheduler" | "requestTimeout">): HttpClient {
	return async (request) => {
		let cancel: (() => void) | undefined;
		const timedOut = new Promise<never>((_, reject) => {
			cancel = scheduler.schedule(requestTimeout().ms, () => reject(new RequestTimedOut(request.url)));
		});
		try {
			// The race keeps a handler on the request, so a late rejection is not unhandled.
			return await Promise.race([http(request), timedOut]);
		} finally {
			cancel?.();
		}
	};
}
