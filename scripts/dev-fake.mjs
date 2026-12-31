// `pnpm dev:fake`: a fake Dropbox server on this computer
// (test/dropbox-server/) together with a development build of the plugin
// that talks to it instead of Dropbox. It runs from the repository root, as
// every path here is relative to it.
import esbuild from "esbuild";
import { readFileSync, rmSync } from "node:fs";
import { isIP, isIPv6 } from "node:net";
import { resolve } from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";
import { pluginBuildOptions } from "./plugin-build.mjs";

// Invented; the server accepts no other key, and nothing but this command's
// build carries it.
const appKey = "fake-dropbox-app-key";

const accounts = [
	{ id: "dbid:first", name: "first" },
	{ id: "dbid:second", name: "second" },
];

/** Only programs on this computer reach a server on it. */
const defaultHost = "127.0.0.1";
const exposedWarning =
	"Warning: anyone on the network can reach this server; it has no password and no encryption. Use it for test files only.";

/** The esbuild plugin that puts the server's addresses in place of Dropbox's, all of which are in one file. */
const useServer = {
	name: "use-fake-dropbox-server",
	setup(build) {
		let loaded = false;
		build.onStart(() => {
			loaded = false;
		});
		build.onEnd(({ errors }) => {
			if (errors.length > 0 || loaded) return undefined;
			// Already written, and it would talk to the real Dropbox.
			rmSync(build.initialOptions.outfile, { force: true });
			return { errors: [{ text: "the plugin no longer takes its addresses from src/providers/dropbox/addresses.ts" }] };
		});
		build.onLoad({ filter: /[\\/]src[\\/]providers[\\/]dropbox[\\/]addresses\.ts$/ }, ({ path }) => {
			loaded = true;
			const source = readFileSync(path, "utf8");
			const contents = source.replace(
				/(["'`])(https:\/\/.*?)\1/g,
				(literal, quote, url) => quote + serverUrl(server.address, url) + quote,
			);
			if (contents === source) return { errors: [{ text: "addresses.ts has no address to replace with the fake server's" }] };
			// An address written in another way than expected would leave the build talking to the real Dropbox.
			if (/["'`].*https:/.test(contents)) {
				return { errors: [{ text: "addresses.ts has an address that cannot be replaced with the fake server's" }] };
			}
			return { contents, loader: "ts" };
		});
	},
};

let reportFirstBuild;
/** Settles once the first build ended, failed or not. */
const firstBuild = new Promise((resolve) => (reportFirstBuild = resolve));
/** The esbuild plugin that settles `firstBuild`. */
const reportEnd = {
	name: "report-end",
	setup(build) {
		build.onEnd(() => reportFirstBuild());
	},
};

const { host, port } = options(process.argv.slice(2));
const { startDropboxServer, serverUrl } = await importServer();
const server = await startDropboxServer({
	host,
	port,
	log: (message) => console.error(message),
	folder: resolve(".e2e/fake-dropbox"),
	appKey,
	clock: { now: () => Date.now() },
	accounts,
}).catch((error) => fail(error.message));
// The server comes first: the build needs its address, which with port 0 is known only now.
const context = await esbuild
	.context(pluginBuildOptions({ appKey, production: false, plugins: [useServer, reportEnd] }))
	.catch(async (error) => {
		await server.close();
		return fail(error.message);
	});
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, stop);
await context.watch();
await firstBuild;
console.log(
	[
		`Fake Dropbox: ${server.address}/ (its page turns failures on and off)`,
		...server.accounts.map(({ name, folder }) => `Files of the account "${name}": ${folder}`),
		...(host === defaultHost ? [] : [exposedWarning]),
		"Stop with Ctrl+C.",
	].join("\n"),
);

/** The host and port that the command line `args` choose; ends the process, saying why, if they are wrong. */
function options(args) {
	try {
		const { values } = parseArgs({
			// `pnpm dev:fake -- --port 0` hands the "--" over too.
			args: args[0] === "--" ? args.slice(1) : args,
			options: { host: { type: "string", default: defaultHost }, port: { type: "string", default: "8793" } },
		});
		if (!isOneAddress(values.host)) {
			throw new Error("--host takes one IP address of this computer, which a device can open; not a name, 0.0.0.0 or ::");
		}
		if (!/^\d+$/.test(values.port) || Number(values.port) > 65535) {
			throw new Error("--port takes a number from 0 to 65535; 0 is a free port");
		}
		return { host: values.host, port: Number(values.port) };
	} catch (error) {
		return fail(`${error.message}\nUsage: pnpm dev:fake [--host <address>] [--port <port>]`);
	}
}

/**
 * Whether `host` is an IP address that fits in a URL, but not one that means
 * every address of the computer, however it is written: a URL gives each
 * address one spelling.
 */
function isOneAddress(host) {
	const url = `http://${isIPv6(host) ? `[${host}]` : host}`;
	if (isIP(host) === 0 || !URL.canParse(url)) return false;
	return !["0.0.0.0", "[::]", "[::ffff:0:0]"].includes(new URL(url).hostname);
}

/** Prints `message` and ends the process with status 1. */
function fail(message) {
	console.error(message);
	process.exit(1);
}

/** Ends the watching build and the server, letting the request being served finish on disk, and then the process. */
async function stop() {
	await Promise.all([context.dispose(), server.close()]);
	process.exit(0);
}

/**
 * The server's functions this command uses. The server is TypeScript, so it
 * is bundled in memory and imported from there; no file is written for it.
 */
async function importServer() {
	const { outputFiles } = await esbuild.build({
		stdin: {
			contents: `export { startDropboxServer } from "./server"; export { serverUrl } from "./addresses";`,
			resolveDir: resolve("test/dropbox-server"),
		},
		bundle: true,
		write: false,
		platform: "node",
		format: "esm",
	});
	return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`);
}
