import { lstatSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { makeTempDir } from "../scripts/support";
import { rejection, reported } from "../support/assertions";
import { bytes } from "../support/bytes";
import { readText } from "../support/provider-read";
import { StoreOnDisk } from "./support";

describe("a name the disk refuses", () => {
	it("fails the write or move to it, loses nothing, and leaves what the disk holds", async () => {
		const disk = new StoreOnDisk();
		const provider = await disk.connect();
		// Too long for any disk, whether it counts 255 bytes in a name or 255 letters.
		const tooLong = "я".repeat(300);
		await provider.write("a.md", bytes("a"));
		await provider.write("notes/b.md", bytes("b"));

		await rejection(provider.write(tooLong, bytes("new")));
		expect((await provider.list()).entries.map(({ path }) => path)).toEqual(["a.md", "notes", "notes/b.md"]);
		await rejection(reported(provider.capabilities.fileMove).moveFile("a.md", tooLong));
		expect((await provider.list()).entries.map(({ path }) => path)).toEqual(["a.md", "notes", "notes/b.md"]);
		await rejection(reported(provider.capabilities.folderMove).moveFolder("notes", tooLong));

		expect((await provider.list()).entries.map(({ path }) => path)).toEqual(["a.md", "notes", "notes/b.md"]);
		expect(await readText(provider, "a.md")).toBe("a");
		expect(await readText(provider, "notes/b.md")).toBe("b");
		expect(readdirSync(disk.path("")).sort()).toEqual(["a.md", "notes"]);
		expect(readdirSync(join(disk.folder, "writing"))).toEqual([]);
	});
});

describe("requests sent at once", () => {
	it("are served one after the other, those after a failed one too", async () => {
		const disk = new StoreOnDisk();
		const provider = await disk.connect();
		await provider.createFolder("notes");
		symlinkSync("nowhere", disk.path("link.md"));

		const [first, failed, last, another] = await Promise.allSettled([
			provider.write("notes/first.md", bytes("first")),
			provider.write("link.md", bytes("refused")),
			provider.write("notes/last.md", bytes("last")),
			disk.connect("dbid:boris"),
		]);

		expect([first.status, failed.status, last.status, another.status]).toEqual(["fulfilled", "rejected", "fulfilled", "fulfilled"]);
		expect(readdirSync(disk.path("notes")).sort()).toEqual(["first.md", "last.md"]);
		expect(readFileSync(disk.path("notes/first.md"), "utf8")).toBe("first");
		expect(readFileSync(disk.path("notes/last.md"), "utf8")).toBe("last");
	});
});

describe("a link in an account's folder", () => {
	it("is no entry, and nothing is read or written through it or over it", async () => {
		const outside = makeTempDir("seamsync-outside-");
		onTestFinished(outside.remove);
		writeFileSync(join(outside.dir, "a.md"), "outside");
		const disk = new StoreOnDisk();
		const provider = await disk.connect();
		await provider.write("kept.md", bytes("kept"));
		symlinkSync(join(outside.dir, "a.md"), disk.path("link.md"));
		symlinkSync(outside.dir, disk.path("linked"));

		expect((await provider.list()).entries.map(({ path }) => path)).toEqual(["kept.md"]);
		await rejection(provider.write("link.md", bytes("changed")));
		await rejection(provider.write("linked/a.md", bytes("changed")));
		await rejection(provider.write("linked/new.md", bytes("new")));
		await rejection(provider.createFolder("linked"));

		expect((await provider.list()).entries.map(({ path }) => path)).toEqual(["kept.md"]);
		expect(readdirSync(disk.path("")).sort()).toEqual(["kept.md", "link.md", "linked"]);
		expect(lstatSync(disk.path("link.md")).isSymbolicLink()).toBe(true);
		expect(lstatSync(disk.path("linked")).isSymbolicLink()).toBe(true);
		expect(readdirSync(outside.dir)).toEqual(["a.md"]);
		expect(readFileSync(join(outside.dir, "a.md"), "utf8")).toBe("outside");
	});
});
