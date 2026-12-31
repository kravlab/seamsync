// How every build of the plugin is made: src/main.ts bundled into
// dist/main.js, the one script Obsidian loads, with copies of manifest.json
// and src/styles.css next to it, so dist/ holds exactly the files of
// <vault>/.obsidian/plugins/seamsync/. The builds are esbuild.config.mjs
// (`pnpm build` and `pnpm dev`) and dev-fake.mjs (`pnpm dev:fake`). Every
// path here is relative to the repository root, where they are run from.
import { copyFileSync } from "node:fs";
import { builtinModules } from "node:module";

const outdir = "dist";

// The files Obsidian loads besides main.js, each from its source to the name
// Obsidian looks for. They are copied after every successful build, so a
// watch rebuild also refreshes them; an edit to one of them alone triggers no
// rebuild.
const pluginFiles = { "manifest.json": "manifest.json", "src/styles.css": "styles.css" };

/** Copies pluginFiles into outdir once a build has written main.js. */
const copyPluginFiles = {
	name: "copy-plugin-files",
	setup(build) {
		build.onEnd((result) => {
			if (result.errors.length > 0) return;
			for (const [source, name] of Object.entries(pluginFiles)) copyFileSync(source, `${outdir}/${name}`);
		});
	},
};

// Obsidian provides these at runtime; bundling them would ship a second copy.
const external = [
	"obsidian",
	"electron",
	"@codemirror/autocomplete",
	"@codemirror/collab",
	"@codemirror/commands",
	"@codemirror/language",
	"@codemirror/lint",
	"@codemirror/search",
	"@codemirror/state",
	"@codemirror/view",
	"@lezer/common",
	"@lezer/highlight",
	"@lezer/lr",
	...builtinModules,
];

/**
 * The esbuild options of a build of the plugin.
 *
 * @param {object} build
 * @param {string} build.appKey the Dropbox app key bundled in place of
 *   SEAMSYNC_DROPBOX_APP_KEY; with an empty one the plugin cannot connect
 * @param {boolean} build.production minified, without source maps; otherwise
 *   readable, with inline ones
 * @param {import("esbuild").Plugin[]} [build.plugins] esbuild plugins of this
 *   build alone; at the end of a build they run after the files are copied
 * @returns {import("esbuild").BuildOptions}
 */
export function pluginBuildOptions({ appKey, production, plugins = [] }) {
	return {
		entryPoints: ["src/main.ts"],
		bundle: true,
		external,
		format: "cjs",
		target: "es2021",
		logLevel: "info",
		sourcemap: production ? false : "inline",
		treeShaking: true,
		outfile: `${outdir}/main.js`,
		minify: production,
		define: { SEAMSYNC_DROPBOX_APP_KEY: JSON.stringify(appKey) },
		plugins: [copyPluginFiles, ...plugins],
	};
}
