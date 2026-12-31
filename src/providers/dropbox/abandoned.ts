/**
 * The Provider of an abandoned sync (spec, "Engine: an abandoned sync") starts
 * nothing new on the Remote: it sends no further request, not the next part of
 * an upload, a retry, a token refresh or the next listing page. Obsidian cannot
 * abort a request already sent, which is left to end as it may.
 */
import { ProviderError } from "../../engine/provider";
import type { HttpClient } from "./http";

/**
 * `http` for the Provider of one sync: once `abandoned` is aborted, a request
 * is not sent but fails as `permanent`, so that it is not retried either.
 */
export function untilAbandoned(http: HttpClient, abandoned: AbortSignal): HttpClient {
	return (request) =>
		abandoned.aborted
			? Promise.reject(new ProviderError({ category: "permanent" }, `not sent, the sync was abandoned: ${request.url}`))
			: http(request);
}
