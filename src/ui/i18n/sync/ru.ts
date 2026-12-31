import type { SyncStrings } from "./en";

/** Russian strings of syncing, part of `ru`; the type holds them to the keys of `syncEn`. */
export const syncRu: SyncStrings = {
	statusNotConnected: "Не подключено",
	statusConnected: "Подключено",
	statusSyncing: "Синхронизация…",
	statusCancelling: "Отмена…",
	statusSynced: "Синхронизировано",
	statusOffline: "Офлайн",
	statusSyncFailed: "Ошибка синхронизации",
	statusReconnectNeeded: "Нужно подключиться заново",
	statusDeletionsOnHold: "Пауза (подтвердите удаления)",
	statusFirstSyncWaiting: "Первая синхронизация ждёт вашего решения",
	statusSettingsCollision: "Пауза (выберите общие настройки)",
	statusSyncCancelled: "Пауза (синхронизация отменена)",

	syncNow: "Синхронизировать сейчас",
	fullReconcile: "Полная сверка",
	cancelSync: "Отменить",
	cancelSyncCommand: "Отменить синхронизацию",
};
