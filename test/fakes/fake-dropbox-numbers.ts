/** What `FakeDropbox.refuseIssued` can refuse; see there. */
export type RefusableKind = "accessTokens" | "logins" | "cursors";

/**
 * The one growing counter of a `FakeDropbox`: every code, token, session
 * id, cursor and revision ends in a number of it. Since it only grows, it
 * also tells what was issued before a kind was refused.
 */
export class FakeDropboxNumbers {
	/** For each kind refused now, the last number issued when that began. */
	private readonly refusedUpTo = new Map<RefusableKind, number>();

	/** @param last the last number handed out before, 0 if none was */
	constructor(private last = 0) {}

	/** The last number handed out. */
	get lastIssued(): number {
		return this.last;
	}

	/** A number never handed out before. */
	next(): number {
		this.last += 1;
		return this.last;
	}

	/** The name of a new file revision, `rev` and a number never handed out before. */
	nextRevision(): string {
		return `rev${this.next()}`;
	}

	/** Begins or ends refusing `kind`: see `FakeDropbox.refuseIssued`. */
	refuseIssued(kind: RefusableKind, on: boolean): void {
		if (!on) this.refusedUpTo.delete(kind);
		else if (!this.refusedUpTo.has(kind)) this.refusedUpTo.set(kind, this.last);
	}

	/** Whether `issued`, a token or cursor of `kind` ending in its number, such as `cursor-7`, is refused now. */
	isRefused(kind: RefusableKind, issued: string): boolean {
		const upTo = this.refusedUpTo.get(kind);
		return upTo !== undefined && Number(issued.slice(issued.lastIndexOf("-") + 1)) <= upTo;
	}
}
