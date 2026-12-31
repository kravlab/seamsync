/** The rows of the settings tab for this device's configuration categories. */
import { CONFIGURATION_CATEGORIES, type ConfigurationCategory } from "../engine/configuration";
import type { ObsidianConfigurationCategoriesStore } from "../obsidian/configuration-categories-store";
import type { Strings } from "./i18n/strings";
import type { ToggleField } from "./settings-fields";

/**
 * This device's configuration categories, Plugins with the secrets
 * warning, kept in `categories`. Turning one on syncs at once with
 * `syncNow`, which brings its files together as a union, a First sync for
 * them; turning one off takes them out of the next sync.
 */
export function categoryFields(
	strings: Strings,
	categories: ObsidianConfigurationCategoriesStore,
	syncNow: () => void,
): ToggleField[] {
	const text: Record<ConfigurationCategory, { readonly name: string; readonly description: string }> = {
		settingsAndHotkeys: { name: strings.settingsCategorySettings, description: strings.settingsCategorySettingsDescription },
		themesAndSnippets: { name: strings.settingsCategoryThemes, description: strings.settingsCategoryThemesDescription },
		plugins: { name: strings.settingsCategoryPlugins, description: strings.settingsCategoryPluginsDescription },
	};
	return CONFIGURATION_CATEGORIES.map((category) => ({
		...text[category],
		current: () => categories.load()[category],
		save: (on) => {
			categories.save({ ...categories.load(), [category]: on });
			if (on) syncNow();
		},
	}));
}
