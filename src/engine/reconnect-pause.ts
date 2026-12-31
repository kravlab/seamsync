/**
 * The pause of a device whose login the provider refused (spec, "Status,
 * notices, guidance"): sync waits until the user logs in again.
 */
import { providerSecretId, type DeviceStore, type SecretStore } from "./ports";
import { statusOf } from "./status";
import type { SyncUi } from "./ui-port";

/** What pausing a device for a new login reaches. */
export interface ReconnectPorts {
	/** Holds the Connection, where the pause is stored. */
	readonly deviceStore: DeviceStore;
	readonly secretStore: SecretStore;
	/** Names the provider whose login was refused. */
	readonly providerId: string;
	readonly ui: Pick<SyncUi, "showStatus" | "showNotice">;
}

/**
 * Pauses sync until the user logs in again, after the provider refused
 * the secret `refused`, or none was stored (null): stores the pause with
 * the Connection, tells the user once, and shows Reconnect needed. A
 * secret replaced meanwhile, by a login during this sync, is not the one
 * refused, so it returns true, for the engine to sync again with it
 * instead, and a pause stored while that login ran is lifted again, since
 * the login could not see it to clear it; a Connection gone meanwhile, by
 * a disconnect, only has its status shown.
 */
export async function pauseForReconnect(refused: string | null, ports: ReconnectPorts): Promise<boolean> {
	const { deviceStore, secretStore, providerId, ui } = ports;
	/** Whether the user logged in again since the login refused. */
	const loggedInAgain = (): boolean => secretStore.getSecret(providerSecretId(providerId)) !== refused;
	const connection = await deviceStore.loadConnection();
	if (connection === null) {
		ui.showStatus(statusOf(connection));
		return false;
	}
	if (loggedInAgain()) return true;
	if (connection.reconnectNeeded !== true) {
		await deviceStore.saveConnection({ ...connection, reconnectNeeded: true });
		if (loggedInAgain()) {
			const current = await deviceStore.loadConnection();
			if (current !== null) await deviceStore.saveConnection({ ...current, reconnectNeeded: false });
			return true;
		}
		ui.showNotice({ kind: "reconnectNeeded" });
	}
	ui.showStatus({ state: "reconnectNeeded" });
	return false;
}
