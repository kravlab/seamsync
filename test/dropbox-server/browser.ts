/**
 * The server's pages as a browser shows and uses them, without its layout.
 * The tests run in Node's own environment, as the server does, so only the
 * pages are given to jsdom.
 */
import { vi } from "vitest";
import { send, type Answer } from "./http-client";

/** What is used of a page's window. */
interface PageWindow {
	readonly document: Document;
	readonly FormData: typeof FormData;
}

/** What is used of jsdom, which comes without types. */
interface Jsdom {
	readonly JSDOM: new (html: string) => { readonly window: PageWindow };
}

// Vitest's import takes the types from here; a plain one fails to compile without jsdom's own.
const { JSDOM } = await vi.importActual<Jsdom>("jsdom");

/** A page a browser is on. */
export class Page {
	private readonly window: PageWindow;

	/**
	 * @param url where the page is
	 * @param answer what the server gave for it
	 */
	private constructor(
		readonly url: string,
		private readonly answer: Answer,
	) {
		this.window = new JSDOM(answer.text).window;
	}

	/** What jsdom made of the page's HTML. */
	private get document(): Document {
		return this.window.document;
	}

	/** Goes to `url`. */
	static async open(url: string): Promise<Page> {
		return new Page(url, await send("GET", url));
	}

	/** The HTTP status the page came with. */
	get status(): number {
		return this.answer.status;
	}

	/** The page's HTML as it arrived. */
	get html(): string {
		return this.answer.text;
	}

	/** What the page says, each run of white space as one space. */
	get text(): string {
		return this.document.body.textContent.replace(/\s+/g, " ").trim();
	}

	/** The login code the page shows. */
	get code(): string {
		const code = this.document.querySelector("code")?.textContent;
		if (!code) throw new Error(`no login code on the page: ${this.text}`);
		return code;
	}

	/** The words of every button, in order. */
	get buttons(): string[] {
		return this.allButtons().map(({ textContent }) => textContent.trim());
	}

	/**
	 * Presses the only button that says `words`, and goes where its form
	 * leads; with `value`, puts it into the form's only visible field first.
	 */
	async press(words: string, value?: string): Promise<Page> {
		const found = this.allButtons().filter(({ textContent }) => textContent.trim() === words);
		const [button] = found;
		if (!button?.form || found.length > 1) throw new Error(`${found.length} buttons say "${words}": ${this.buttons.join(", ")}`);
		if (value !== undefined) {
			const fields = button.form.querySelectorAll<HTMLInputElement | HTMLSelectElement>("select, input:not([type=hidden])");
			const [field] = fields;
			if (!field || fields.length > 1) throw new Error(`the form of "${words}" has ${fields.length} fields`);
			field.value = value;
		}
		return this.submit(button.form, button);
	}

	/** Submits `form` with `button`, as a browser does: to the page's own URL if the form names none, following a redirect. */
	private async submit(form: HTMLFormElement, button: HTMLButtonElement): Promise<Page> {
		if (form.method !== "post") throw new Error("the form is not sent with POST");
		const url = new URL(form.getAttribute("action") ?? this.url, this.url).href;
		const fields = new URLSearchParams();
		new this.window.FormData(form).forEach((value, name) => {
			if (typeof value !== "string") throw new Error(`the form sends a file as ${name}`);
			fields.append(name, value);
		});
		if (button.name) fields.append(button.name, button.value);
		const answer = await send("POST", url, {
			headers: { "Content-Type": "application/x-www-form-urlencoded" },
			body: fields.toString(),
		});
		if (answer.status !== 303) return new Page(url, answer);
		return Page.open(new URL(answer.headers.location ?? "", url).href);
	}

	/** Every button of the page. */
	private allButtons(): HTMLButtonElement[] {
		return [...this.document.querySelectorAll("button")];
	}
}
