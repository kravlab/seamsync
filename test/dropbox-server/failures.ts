/** The failures a developer can turn on in the running server. */
import type { FakeDropbox } from "../fakes/fake-dropbox";

/** What a developer sets when turning a failure on. */
export type FailureSetting = {
	/** What the page calls it. */
	readonly label: string;
	/** What it is unless changed. */
	readonly initial: string;
} & (SecondsSetting | ChoiceSetting);

/** A number of seconds. */
export interface SecondsSetting {
	readonly kind: "seconds";
	readonly min: number;
	readonly max: number;
	/** Whether only whole seconds will do. */
	readonly whole: boolean;
}

/** One of several values, each with the words the page shows for it. */
export interface ChoiceSetting {
	readonly kind: "choice";
	readonly choices: readonly { readonly value: string; readonly words: string }[];
}

/** Names a failure in the code. */
export type FailureId =
	| "no-network"
	| "lost-response"
	| "slow-response"
	| "refused-write"
	| "rate-limit"
	| "server-error"
	| "expired-access-token"
	| "reset-change-cursor"
	| "revoked-login";

/** A failure as the failures page shows it. */
export interface Failure {
	/** Names it in the page's form. */
	readonly id: FailureId;
	readonly name: string;
	/** One sentence on what it does. */
	readonly effect: string;
	readonly setting?: FailureSetting;
	/** What it was turned on with, "" without a setting; undefined while it is off. */
	readonly on: string | undefined;
}

/** A failure there is; one the fake Dropbox plays itself also says how to `apply` it: with what it is turned on with, or undefined for off. */
interface Kind extends Omit<Failure, "on"> {
	readonly apply?: (dropbox: FakeDropbox, on: string | undefined) => void;
}

/** The longest time a failure may be set to, in seconds: an hour. */
const MAX_SECONDS = 3600;

/** The failures there are, in the page's order. */
const KINDS: readonly Kind[] = [
	{ id: "no-network", name: "no network", effect: "Every request is cut off at once, before Dropbox sees it." },
	{ id: "lost-response", name: "lost response", effect: "Dropbox does what a request asks, but its response never arrives." },
	{
		id: "slow-response",
		name: "slow response",
		effect: "Every response that arrives comes this much later.",
		setting: { label: "Seconds later", initial: "5", kind: "seconds", min: 0, max: MAX_SECONDS, whole: false },
	},
	{
		id: "refused-write",
		name: "refused write",
		effect: "Dropbox refuses every upload, new folder, move and deletion, for this reason.",
		setting: {
			label: "Reason",
			initial: "insufficient_space",
			kind: "choice",
			choices: [
				{ value: "insufficient_space", words: "the account is full" },
				{ value: "no_write_permission", words: "no permission to write" },
				{ value: "disallowed_name", words: "the name is not allowed" },
			],
		},
		apply: (dropbox, on) => {
			dropbox.refusedWrite = on;
		},
	},
	{
		id: "rate-limit",
		name: "rate limit",
		effect: "Dropbox answers every request that there are too many, and asks to wait this long.",
		setting: { label: "Seconds to wait", initial: "5", kind: "seconds", min: 1, max: MAX_SECONDS, whole: true },
	},
	{ id: "server-error", name: "server error", effect: "Dropbox answers every request with an error of its own (500)." },
	{
		id: "expired-access-token",
		name: "expired access token",
		effect: "The access tokens issued before this is turned on count as expired; they work again when it is off.",
		apply: (dropbox, on) => dropbox.refuseIssued("accessTokens", on !== undefined),
	},
	{
		id: "reset-change-cursor",
		name: "reset change cursor",
		effect: "The change feed cursors issued before this is turned on are no longer known; they work again when it is off.",
		apply: (dropbox, on) => dropbox.refuseIssued("cursors", on !== undefined),
	},
	{
		id: "revoked-login",
		name: "revoked login",
		effect: "The logins made before this is turned on count as revoked; they work again when it is off.",
		apply: (dropbox, on) => dropbox.refuseIssued("logins", on !== undefined),
	},
];

/** The failure `id`, if there is one. */
function kindOf(id: string): Kind | undefined {
	return KINDS.find((kind) => kind.id === id);
}

/** What to say about an `id` that names no failure. */
function unknownFailure(id: string): string {
	return `there is no failure "${id}"`;
}

/** Why `setting` does not take `value`; undefined if it does. */
function wrongValue(setting: FailureSetting, value: string): string | undefined {
	if (setting.kind === "choice") {
		return setting.choices.some((choice) => choice.value === value) ? undefined : `"${value}" is none of the choices`;
	}
	const { label, min, max, whole } = setting;
	const seconds = value.trim() === "" ? NaN : Number(value);
	if (seconds >= min && seconds <= max && (!whole || Number.isInteger(seconds))) return undefined;
	return `${label}: a ${whole ? "whole " : ""}number from ${min} to ${max}, not "${value}"`;
}

/** What is to become of an API request: */
export type Fate =
	/** cut off at once and not served; */
	| { readonly kind: "cut" }
	/** not served, but told to come back after `retryAfter` seconds; */
	| ({ readonly kind: "rateLimit"; readonly retryAfter: number } & Answered)
	/** not served, but answered as an error of the service; */
	| ({ readonly kind: "serverError" } & Answered)
	/** served, and with `loseResponse` cut off then instead of answered. */
	| ({ readonly kind: "serve"; readonly loseResponse: boolean } & Answered);

/** What holds for every request that gets an answer. */
interface Answered {
	/** How much later the answer is given, in ms. */
	readonly delayMs: number;
}

/** The fate of a request that no failure concerns. */
export const UNDISTURBED: Fate = { kind: "serve", loseResponse: false, delayMs: 0 };

/** Which failures of a fake Dropbox are on; none when made. */
export class Failures {
	/** What each failure that is on was turned on with, by id. */
	private readonly on = new Map<FailureId, string>();

	/** @param dropbox plays the failures that are its own answers */
	constructor(private readonly dropbox: FakeDropbox) {}

	/** Every failure and its state now. */
	list(): readonly Failure[] {
		return KINDS.map(({ id, name, effect, setting }) => ({ id, name, effect, setting, on: this.on.get(id) }));
	}

	/**
	 * Turns the failure `id` on with `value` for its setting, which is
	 * ignored for one without; on again, it only takes the new value.
	 * Returns why not, having changed nothing, on a failure there is not or a
	 * value its setting does not take.
	 */
	turnOn(id: string, value: string): string | undefined {
		const kind = kindOf(id);
		if (!kind) return unknownFailure(id);
		const wrong = kind.setting && wrongValue(kind.setting, value);
		if (wrong !== undefined) return wrong;
		const on = kind.setting ? value : "";
		this.on.set(kind.id, on);
		kind.apply?.(this.dropbox, on);
		return undefined;
	}

	/** Turns the failure `id` off. Returns why not on a failure there is not. */
	turnOff(id: string): string | undefined {
		const kind = kindOf(id);
		if (!kind) return unknownFailure(id);
		this.on.delete(kind.id);
		kind.apply?.(this.dropbox, undefined);
		return undefined;
	}

	/** What the failures on now make of a request that arrives; which of them counts when several are on is decided here. */
	fate(): Fate {
		if (this.on.has("no-network")) return { kind: "cut" };
		const retryAfter = this.on.get("rate-limit");
		const delayMs = Number(this.on.get("slow-response") ?? 0) * 1000;
		if (retryAfter !== undefined) return { kind: "rateLimit", retryAfter: Number(retryAfter), delayMs };
		if (this.on.has("server-error")) return { kind: "serverError", delayMs };
		return { kind: "serve", loseResponse: this.on.has("lost-response"), delayMs };
	}
}
