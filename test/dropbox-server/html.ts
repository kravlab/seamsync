/** HTML in which nothing but this program's own markup can be markup. */

/** A piece of HTML, safe to put into a page as it is; only `html` makes one. */
export interface Html {
	readonly markup: string;
}

/**
 * The HTML of a template: `html` pieces go in as they are, and every other
 * value escaped, so text from a request or the disk stays text, between
 * tags and in a quoted attribute.
 */
export function html(parts: TemplateStringsArray, ...values: readonly (string | number | Html | readonly Html[])[]): Html {
	return { markup: parts.map((part, index) => part + markupOf(values[index] ?? "")).join("") };
}

/** The markup that stands for `value`. */
function markupOf(value: string | number | Html | readonly Html[]): string {
	if (typeof value === "string") return value.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
	if (typeof value === "number") return String(value);
	if ("markup" in value) return value.markup;
	return value.map(({ markup }) => markup).join("");
}

/** A whole page with `title` as its heading, readable on a phone and in light and dark. */
export function page(title: string, content: Html): Html {
	return html`<!doctype html>
		<html lang="en">
			<head>
				<meta charset="utf-8" />
				<meta name="viewport" content="width=device-width, initial-scale=1" />
				<title>${title}</title>
				<style>
					:root {
						color-scheme: light dark;
						font-family: system-ui, sans-serif;
						line-height: 1.5;
					}
					body {
						max-width: 40rem;
						margin: 0 auto;
						padding: 1rem;
						overflow-wrap: anywhere;
					}
					button,
					input,
					select {
						font: inherit;
						padding: 0.4rem 0.8rem;
						max-width: 100%;
						box-sizing: border-box;
					}
					section {
						border-top: 1px solid;
						padding-bottom: 1rem;
					}
					code {
						user-select: all;
					}
				</style>
			</head>
			<body>
				<h1>${title}</h1>
				${content}
			</body>
		</html>`;
}
