/**
 * The kinds of rows of the settings tab: what each one says, and how it is
 * drawn into Obsidian's `Setting`, the same on both of the tab's drawing
 * paths.
 */
import type { Setting } from "obsidian";

/** A number setting of the tab: what its row says and how a typed value is kept. */
export interface NumberField {
	readonly name: string;
	readonly description: string;
	/** What the row says instead while the typed value is not one the setting takes. */
	readonly invalid: string;
	/** The stored value, as the field shows it. */
	readonly current: () => number;
	/** Stores the typed value if the setting takes it; returns whether it did. */
	readonly save: (typed: string) => boolean;
}

/**
 * Draws `field` into `row`: a text field holding the stored value, saved
 * as it is typed. While the typed value is not one the setting takes, the
 * stored one stays and the row says why, without a notice per keystroke.
 */
export function drawNumberField(row: Setting, field: NumberField): void {
	row.setName(field.name).setDesc(field.description);
	row.addText((text) =>
		text.setValue(String(field.current())).onChange((typed) => {
			row.setDesc(field.save(typed) ? field.description : field.invalid);
		}),
	);
}

/** An on/off setting of the tab: what its row says and how a change is kept. */
export interface ToggleField {
	readonly name: string;
	readonly description: string;
	/** The stored value, as the toggle shows it. */
	readonly current: () => boolean;
	/** Stores the value the toggle was switched to. */
	readonly save: (on: boolean) => void;
}

/** Draws `field` into `row`: a toggle showing the stored value, saved as it is switched. */
export function drawToggleField(row: Setting, field: ToggleField): void {
	row.setName(field.name).setDesc(field.description);
	row.addToggle((toggle) => toggle.setValue(field.current()).onChange(field.save));
}

/** A row of the tab that draws its own controls: what it says, and how it draws them. */
export interface CustomField {
	readonly name: string;
	readonly description: string;
	/**
	 * Adds the row's controls to `row`, which already says what the field
	 * does. May return a cleanup, for what has to stop when the row is torn
	 * down; only Obsidian 1.13 and later run it.
	 */
	readonly render: (row: Setting) => void | (() => void);
}

/** Draws `field` into `row`, and returns the cleanup its drawing gives, if any. */
export function drawCustomField(row: Setting, field: CustomField): void | (() => void) {
	row.setName(field.name).setDesc(field.description);
	return field.render(row);
}

/** One row of the tab: its name, what it says and what its button does. */
export interface Row {
	readonly name: string;
	readonly description: string;
	readonly button: string;
	readonly action: () => void;
}
