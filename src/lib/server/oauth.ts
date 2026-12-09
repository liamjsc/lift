import { and, eq } from 'drizzle-orm';
import { auth } from './auth';
import { db } from './db';
import { oauthApplication, oauthConsent } from './db/schema';
import { consentCovers, parseScopes } from './scopes';

/** A pending authorization waiting on the user's Approve or Deny, as Better Auth stored it. */
export type ConsentRequest = {
	clientId: string;
	clientName: string;
	redirectURI: string;
	scopes: string[];
	state: string | null;
};

const registeredAt = new Map<string, Date | null>();

export async function clientRegisteredAt(clientId: string): Promise<Date | null> {
	if (registeredAt.has(clientId)) return registeredAt.get(clientId)!;
	const [row] = await db!
		.select({ createdAt: oauthApplication.createdAt })
		.from(oauthApplication)
		.where(eq(oauthApplication.clientId, clientId));
	const at = row?.createdAt ?? null;
	registeredAt.set(clientId, at);
	return at;
}

export async function hasConsent(userId: string, clientId: string, requested: string[]) {
	const rows = await db!
		.select({ scopes: oauthConsent.scopes })
		.from(oauthConsent)
		.where(
			and(
				eq(oauthConsent.userId, userId),
				eq(oauthConsent.clientId, clientId),
				eq(oauthConsent.consentGiven, true)
			)
		);
	return consentCovers(rows.flatMap((r) => parseScopes(r.scopes)), requested);
}

/**
 * Reads the authorization behind a consent code. Returns null unless it is unexpired, still
 * waiting on consent, and belongs to `userId`: Better Auth's consent endpoint checks none of the
 * last, so the page and its actions check it here.
 */
export async function loadConsentRequest(code: string, userId: string): Promise<ConsentRequest | null> {
	if (!code) return null;
	const ctx = await auth.$context;
	const row = await ctx.internalAdapter.findVerificationValue(code);
	if (!row || row.expiresAt < new Date()) return null;
	const value = JSON.parse(row.value) as {
		clientId: string;
		redirectURI: string;
		scope: string[];
		userId: string;
		requireConsent: boolean;
		state: string | null;
	};
	if (!value.requireConsent || value.userId !== userId) return null;
	const [client] = await db!
		.select({ name: oauthApplication.name })
		.from(oauthApplication)
		.where(eq(oauthApplication.clientId, value.clientId));
	if (!client) return null;
	return {
		clientId: value.clientId,
		clientName: client.name,
		redirectURI: value.redirectURI,
		scopes: parseScopes(value.scope),
		state: value.state
	};
}
