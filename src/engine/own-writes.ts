/**
 * The engine's own changes to the vault, told apart from the user's: their
 * change hints are not edits, and their renames are not rename hints
 * (renames.ts).
 */
import { withVaultWrites, type LocalVault, type VaultPath } from "./local-vault";
import { isWithin, movedAlong } from "./paths";
import type { VaultRename } from "./renames";

/**
 * The vault writes of one sync. They are counted per sync, so a write an
 * abandoned sync still waits for hides no edit made after it; what such a
 * write brings late counts as an edit, for the next sync to look at.
 */
export interface OwnWrites {
	/** The vault with its writes marked as the engine's own. */
	readonly vault: LocalVault;
	/** Whether one of these writes is under way. */
	underWay(): boolean;
	/** Whether the rename of `from` to `to` is one of these, or inside a folder one of these renames. */
	isOwnRename(from: VaultPath, to: VaultPath): boolean;
}

/** The writes one sync makes to `vault`. */
export function ownWritesTo(vault: LocalVault): OwnWrites {
	let writes = 0;
	/** The renames under way. */
	const renames: VaultRename[] = [];

	/** Runs `work`, one of these writes. */
	async function ownWrite<T>(work: () => Promise<T>): Promise<T> {
		writes += 1;
		try {
			return await work();
		} finally {
			writes -= 1;
		}
	}

	return {
		vault: withVaultWrites(vault, {
			write: (path, data) => ownWrite(() => vault.write(path, data)),
			replace: (path, expected, data) => ownWrite(() => vault.replace(path, expected, data)),
			createFolder: (path) => ownWrite(() => vault.createFolder(path)),
			trash: (path) => ownWrite(() => vault.trash(path)),
			rename: async (from, to) => {
				const own = { from, to };
				renames.push(own);
				try {
					await ownWrite(() => vault.rename(from, to));
				} finally {
					renames.splice(renames.indexOf(own), 1);
				}
			},
		}),
		underWay: () => writes > 0,
		isOwnRename: (from, to) => renames.some((own) => isWithin(from, own.from) && to === movedAlong(from, own.from, own.to)),
	};
}
