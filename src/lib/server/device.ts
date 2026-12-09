import { eq } from 'drizzle-orm';
import { db } from './db';
import { deviceCode } from './db/schema';
import { LIFT_SCOPES } from './scopes';

/**
 * Clients allowed to start the device flow, keyed by the `client_id` they send. A device grant
 * returns a session token, which is the user's full login, so the approval page states that.
 */
export const DEVICE_CLIENTS: Record<string, string> = {
	'lift-cli': 'lift CLI'
};
export const DEVICE_GRANT_SCOPES = [...LIFT_SCOPES];

export function deviceClientName(clientId: string | null): string | null {
	return clientId && Object.hasOwn(DEVICE_CLIENTS, clientId) ? DEVICE_CLIENTS[clientId] : null;
}

export type DeviceRequest = { userCode: string; clientName: string };

export function normalizeUserCode(code: string): string {
	return code.trim().toUpperCase().replace(/-/g, '');
}

/** A pending, unexpired device request for a known client, or null. */
export async function loadDeviceRequest(userCode: string): Promise<DeviceRequest | null> {
	const code = normalizeUserCode(userCode);
	if (!code) return null;
	const [row] = await db!
		.select({ clientId: deviceCode.clientId, status: deviceCode.status, expiresAt: deviceCode.expiresAt })
		.from(deviceCode)
		.where(eq(deviceCode.userCode, code));
	if (!row || row.status !== 'pending' || row.expiresAt < new Date()) return null;
	const clientName = deviceClientName(row.clientId);
	return clientName ? { userCode: code, clientName } : null;
}
