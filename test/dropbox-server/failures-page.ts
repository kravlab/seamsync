/** The server's own page, where a developer turns failures on and off. */
import type { ChoiceSetting, Failure, FailureSetting, SecondsSetting } from "./failures";
import { html, page, type Html } from "./html";

/** Shows where the files of `accounts` are, and each of `failures` with a form that turns it on or off. */
export function failuresPage(
	accounts: readonly { readonly name: string; readonly folder: string }[],
	failures: readonly Failure[],
): Html {
	return page(
		"Fake Dropbox",
		html`<h2>Accounts</h2>
			<p>
				Each account's files are in its folder on this computer. What is changed there by hand counts as a change by another device.
			</p>
			<ul>
				${accounts.map(({ name, folder }) => html`<li>${name}: ${folder}</li>`)}
			</ul>
			<h2>Failures</h2>
			<p>A failure concerns what devices ask Dropbox, not these pages. Several can be on at once.</p>
			${failures.map(failureSection)}`,
	);
}

/**
 * What one failure does, its state, and the form that changes it: it sends
 * the failure's id as `failure`, `on` or `off` as `turn`, and its setting
 * as `value`.
 */
function failureSection({ id, name, effect, setting, on }: Failure): Html {
	const isOn = on !== undefined;
	return html`<section>
		<h3>${name}</h3>
		<p>${effect}</p>
		<form method="post" action="/">
			<input type="hidden" name="failure" value="${id}" />
			${setting && !isOn ? settingField(setting) : ""}
			<p>
				Now ${isOn ? "on" : "off"}${setting && isOn ? html` (${setting.label.toLowerCase()}: ${on})` : ""}.
				<button name="turn" value="${isOn ? "off" : "on"}">Turn ${isOn ? "off" : "on"}: ${name}</button>
			</p>
		</form>
	</section>`;
}

/** The field for `setting`, holding its initial value. */
function settingField(setting: FailureSetting): Html {
	return html`<p>
		<label>${setting.label} ${setting.kind === "seconds" ? secondsField(setting) : choiceField(setting)}</label>
	</p>`;
}

/** The field for a number of seconds. */
function secondsField({ initial, min, max, whole }: FailureSetting & SecondsSetting): Html {
	const step = whole ? 1 : "any";
	return html`<input type="number" name="value" value="${initial}" min="${min}" max="${max}" step="${step}" required />`;
}

/** The field for a choice, with the initial value chosen. */
function choiceField({ initial, choices }: FailureSetting & ChoiceSetting): Html {
	const options = choices.map(
		({ value, words }) => html`<option value="${value}" ${value === initial ? "selected" : ""}>${words} (${value})</option>`,
	);
	return html`<select name="value">
		${options}
	</select>`;
}
