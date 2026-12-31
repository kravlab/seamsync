import { cpSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { makeTempDir, type TempDir } from "./support";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));

/** What every build of the plugin reads (scripts/plugin-build.mjs). */
const PLUGIN_SOURCES = ["scripts/plugin-build.mjs", "manifest.json", "tsconfig.json", "src"];

/**
 * A throwaway copy of what a build of the plugin reads, plus `sources`, the
 * files and folders its script needs besides (relative paths). It keeps a
 * developer's own .env and dist/ out of the test; node_modules is linked,
 * not copied.
 */
export function makeBuildDir(sources: readonly string[]): TempDir {
	const temp = makeTempDir("obsync-build-");
	for (const path of [...PLUGIN_SOURCES, ...sources]) cpSync(join(repoRoot, path), join(temp.dir, path), { recursive: true });
	symlinkSync(join(repoRoot, "node_modules"), join(temp.dir, "node_modules"));
	return temp;
}
