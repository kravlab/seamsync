// Builds the plugin into dist/ as plugin-build.mjs says.
// `node scripts/esbuild.config.mjs production`, run from the repository
// root as every path here is, builds once, minified; without an argument it
// watches and rebuilds with inline source maps.
import esbuild from "esbuild";
import process from "node:process";
import { existsSync } from "node:fs";
import { pluginBuildOptions } from "./plugin-build.mjs";

const production = process.argv[2] === "production";

// The Dropbox app key is never written in the repository. It comes from the
// environment or from a git-ignored .env file (the environment wins), and
// esbuild bundles it into main.js in place of SEAMSYNC_DROPBOX_APP_KEY.
// Without one the build bundles an empty key, and the plugin it makes says
// it cannot connect to Dropbox instead of opening a login (ADR 0005); the
// build warns on stderr, so an empty variable is not missed.
if (existsSync(".env")) process.loadEnvFile(".env");
const dropboxAppKey = process.env.SEAMSYNC_DROPBOX_APP_KEY ?? "";
if (dropboxAppKey === "") console.warn("SEAMSYNC_DROPBOX_APP_KEY is not set: this build cannot connect to Dropbox.");

const context = await esbuild.context(pluginBuildOptions({ appKey: dropboxAppKey, production }));

if (production) {
	await context.rebuild();
	await context.dispose();
} else {
	await context.watch();
}
