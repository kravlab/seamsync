/**
 * Thrown in place of a result when a test makes the device "crash": the
 * app was killed between two steps. It is not a ProviderError, so no
 * engine code may treat it as a provider failure; the test drops the
 * engine and starts a new one over the same stores.
 */
export class SimulatedCrash extends Error {
	override readonly name = "SimulatedCrash";
}

/** Work a test runs at one step of a device. */
interface StepHook {
	/** The step: counted, or the next one of that name. */
	readonly at: number | string;
	readonly when: "before" | "after";
	readonly hook: () => Promise<void>;
}

/**
 * The steps of one device at which a test can make it crash: its
 * provider's operations, and the engine's vault writes and Device store
 * saves. They count together, so "the `n`th step" crosses all three. After
 * `countReads` the engine's reads of the vault, the Device store and the
 * kept configuration versions are steps too, all but the load of the
 * Connection: the engine loads it before it shows Syncing…, where a cancel
 * does nothing by design.
 */
export class CrashPoints {
	/** Steps taken so far. */
	private count = 0;
	private crash: { readonly at: number; readonly when: "before" | "after" } | undefined;
	private stepHook: StepHook | undefined;
	/** Whether `read` takes a step. */
	private countsReads = false;

	/** Makes every read from now a step, for a test that cuts a sync at its reads too. */
	countReads(): void {
		this.countsReads = true;
	}

	/** Runs `effect`, one read named `name`: a step only after `countReads`, so that other tests count none. */
	read<T>(name: string, effect: () => Promise<T>): Promise<T> {
		return this.countsReads ? this.step(name, effect) : effect();
	}

	/** Makes the `n`th step from now throw SimulatedCrash without taking effect. */
	crashBefore(n: number): void {
		this.crash = { at: this.count + n, when: "before" };
	}

	/** Makes the `n`th step from now take effect, then throw SimulatedCrash. */
	crashAfter(n: number): void {
		this.crash = { at: this.count + n, when: "after" };
	}

	/**
	 * Runs `hook` once at `step`, the `n`th from now or the next one so
	 * named: before it takes effect, or after, before its result is given.
	 * A hook that never settles leaves the step without an answer.
	 */
	atStep(step: number | string, when: "before" | "after", hook: () => Promise<void>): void {
		this.stepHook = { at: typeof step === "number" ? this.count + step : step, when, hook };
	}

	/** Takes one step named `name`, running `effect` unless the device crashes before it. */
	async step<T>(name: string, effect: () => Promise<T>): Promise<T> {
		this.count += 1;
		const crashesHere = this.crash?.at === this.count ? this.crash.when : undefined;
		const hooked = this.stepHook?.at === this.count || this.stepHook?.at === name ? this.stepHook : undefined;
		if (hooked !== undefined) this.stepHook = undefined;
		if (crashesHere === "before") throw new SimulatedCrash(`crash before ${name}`);
		if (hooked?.when === "before") await hooked.hook();
		const result = await effect();
		if (hooked?.when === "after") await hooked.hook();
		if (crashesHere === "after") throw new SimulatedCrash(`crash after ${name}`);
		return result;
	}
}
