import { describe, expect, it } from "vitest";
import { dropboxUrl, serverUrl } from "./addresses";

describe("the addresses of a server", () => {
	it.each([
		["https://www.dropbox.com/oauth2/authorize?client_id=a%20b&x=1", "http://127.0.0.1:8080/www/oauth2/authorize?client_id=a%20b&x=1"],
		["https://api.dropboxapi.com/2/files/list_folder", "http://127.0.0.1:8080/api/2/files/list_folder"],
		["https://content.dropboxapi.com/2/files/upload", "http://127.0.0.1:8080/content/2/files/upload"],
	])("stand for %s", (dropbox, server) => {
		expect(serverUrl("http://127.0.0.1:8080", dropbox)).toBe(server);
		expect(dropboxUrl(server.slice("http://127.0.0.1:8080".length))).toBe(dropbox);
	});

	it("stand for nothing but Dropbox's hosts", () => {
		expect(() => serverUrl("http://127.0.0.1:8080", "https://www.dropbox.com.example.com/a")).toThrow(
			"not an address of Dropbox: https://www.dropbox.com.example.com/a",
		);
		expect(dropboxUrl("/")).toBeUndefined();
		expect(dropboxUrl("/apiary/2/files/upload")).toBeUndefined();
	});
});
