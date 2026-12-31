import type { Tagged } from "./fake-dropbox-answers";

/**
 * The WriteError `FakeDropbox` refuses a write to `path` with before it
 * looks at what the account holds, or undefined when it may go on:
 * `refusedWrite`, the service's own of that name, when there is one, then
 * `malformed_path`.
 *
 * Refusing `malformed_path` is a security boundary: a server answering with
 * this fake writes the paths it accepts to a disk, where `..` would lead
 * out of its folder. A path must be `/` and names, none of them empty, `.`
 * or `..`, with no backslash, which Windows takes for a separator, and no
 * NUL.
 */
export function refusedTarget(path: string, refusedWrite: string | undefined): Tagged | undefined {
	if (refusedWrite !== undefined) return { ".tag": refusedWrite };
	const [beforeRoot, ...names] = path.split("/");
	const wellFormed =
		beforeRoot === "" && names.length > 0 && !names.some((name) => ["", ".", ".."].includes(name) || /[\\\0]/.test(name));
	return wellFormed ? undefined : { ".tag": "malformed_path" };
}
