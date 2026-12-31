/** An upload of a plugin's device that the fake Dropbox leaves without an answer. */
import { vi } from "vitest";
import type { FakeDropbox } from "../fakes/fake-dropbox";

/** The upload held, from the moment the test asks for it. */
export interface HeldUpload {
	/** Whether the upload was sent, and so is waiting for its answer now or was. */
	sent(): boolean;
	/**
	 * Gives the late answer: the connection was lost and the file never
	 * arrived. A test calls it before it ends, so that no request stays
	 * under way for the devices' unload to wait for.
	 */
	lose(): void;
}

/**
 * Leaves the next one-request upload of a file named `name` to `dropbox`
 * without an answer until `lose`; every other request is served as usual.
 */
export function holdUpload(dropbox: FakeDropbox, name: string): HeldUpload {
	const serve = dropbox.requestUrl;
	let lose: (() => void) | undefined;
	vi.spyOn(dropbox, "requestUrl").mockImplementation((request) => {
		const arg = request.headers?.["Dropbox-API-Arg"] ?? "";
		if (lose !== undefined || !request.url.endsWith("/files/upload") || !arg.includes(`/${name}"`)) return serve(request);
		return new Promise((_resolve, reject) => {
			lose = () => reject(new Error("the connection was lost"));
		});
	});
	return {
		sent: () => lose !== undefined,
		lose: () => lose?.(),
	};
}
