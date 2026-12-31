import type { SettingsStrings } from "./en";

/** Russian strings of the settings tab, part of `ru`; the type holds them to the keys of `settingsEn`. */
export const settingsRu: SettingsStrings = {
	settingsDropbox: "Dropbox",
	settingsNotConnected: "Это устройство не подключено.",
	settingsConnectedAs: "Подключено как {device}.",
	settingsSyncNow: "Выгрузить новые и изменённые файлы этого устройства, затем загрузить файлы других устройств.",
	settingsEditPause: "Пауза после правки (с)",
	settingsEditPauseDescription: "Сколько секунд ждать после правки перед синхронизацией, от 1 до 60.",
	settingsEditPauseInvalid: "Введите целое число от 1 до 60.",
	settingsPollInterval: "Интервал опроса (с)",
	settingsPollIntervalDescription: "Как часто проверять изменения с других устройств, от 10 до 3600 секунд.",
	settingsPollIntervalInvalid: "Введите целое число от 10 до 3600.",
	settingsCancelWait: "Ожидание при отмене (с)",
	settingsCancelWaitDescription:
		"Сколько секунд отменённая синхронизация может завершать текущий файл, прежде чем её бросят, от 1 до 600.",
	settingsCancelWaitInvalid: "Введите целое число от 1 до 600.",
	settingsRequestTimeout: "Тайм-аут запроса (мин)",
	settingsRequestTimeoutDescription:
		"Сколько минут ждать ответа Dropbox на один запрос, прежде чем устройство перейдёт в офлайн, от 1 до 60.",
	settingsRequestTimeoutInvalid: "Введите целое число от 1 до 60.",
	settingsRequestLimit: "Предел на запрос (МиБ)",
	settingsRequestLimitDescription:
		"Файлы крупнее передаются частями такого размера, от 1 до 19 МиБ. Уменьшите его, если приложение закрывается при синхронизации больших файлов.",
	settingsRequestLimitInvalid: "Введите целое число от 1 до 19.",
	settingsGuardFiles: "Защита от удалений: файлы",
	settingsGuardFilesDescription: "Спрашивать, прежде чем синхронизация удалит на одной стороне больше файлов, от 1 до 100000.",
	settingsGuardFilesInvalid: "Введите целое число от 1 до 100000.",
	settingsGuardPercent: "Защита от удалений: проценты",
	settingsGuardPercentDescription:
		"Спрашивать, прежде чем синхронизация удалит на одной стороне большую долю синхронизированных файлов, от 1 до 100 процентов.",
	settingsGuardPercentInvalid: "Введите целое число от 1 до 100.",
	settingsSharedHeading: "Для всех устройств",
	settingsSharedUnknown: "Синхронизируйте это устройство один раз, чтобы увидеть общие настройки.",
	settingsNamePolicy: "Имена, которые Dropbox не хранит",
	settingsNamePolicyDescription:
		"Пропускать такие файлы и показывать их списком или хранить под именами с похожими символами. Правило меняется, только пока в Dropbox нет файлов, которые оно назвало бы иначе.",
	settingsTextExtensions: "Текстовые файлы",
	settingsTextExtensionsDescription:
		"Расширения файлов, которые сливаются построчно, через запятую. Для других изменённых файлов создаются копии конфликта.",
	settingsIgnoreList: "Список исключений",
	settingsIgnoreListDescription: "Пути, которые никогда не синхронизируются, по одному шаблону на строку, как в файле .gitignore.",
	settingsSizeCeiling: "Предел размера (МиБ)",
	settingsSizeCeilingDescription: "Файлы крупнее пропускаются и показываются списком.",
	settingsSizeCeilingInvalid: "Введите целое число, не меньше 1.",
	settingsApplyShared: "Применить для всех устройств",
	settingsApplySharedDescription:
		"Эти настройки одинаковы на всех устройствах. При применении они записываются в Dropbox и запускается синхронизация.",
	settingsDevicesHeading: "Другие устройства",
	settingsDeviceDescription: "Забывайте устройство, только если оно больше никогда не будет синхронизироваться.",
	settingsNoOtherDevices: "Других устройств нет.",
	settingsDevicesUnavailable: "Не удалось прочитать устройства из Dropbox.",
	settingsConfigurationHeading: "Папка конфигурации",
	settingsCategorySettings: "Синхронизировать настройки и горячие клавиши",
	settingsCategorySettingsDescription:
		"Основные настройки этого устройства, горячие клавиши и настройки встроенных плагинов. Расположение панелей не синхронизируется никогда. Пришедшие настройки применяются после перезапуска.",
	settingsCategoryThemes: "Синхронизировать темы и сниппеты",
	settingsCategoryThemesDescription: "Темы, CSS-сниппеты и настройки оформления, которые их выбирают.",
	settingsCategoryPlugins: "Синхронизировать плагины",
	settingsCategoryPluginsDescription:
		"Другие плагины с их настройками и список включённых плагинов. Внимание: настройки других плагинов могут содержать секреты, например ключи API или пароли, и они копируются в Dropbox.",
	settingsHelp: "Справка",
	settingsHelpDescription: "Как избежать конфликтов и что плагин с ними делает.",
};
