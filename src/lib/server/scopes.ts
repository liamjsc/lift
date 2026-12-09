/**
 * OAuth scopes lift grants to MCP clients. Every MCP read tool needs `lift.read` and every write
 * tool needs `lift.write`; the other four are the OIDC scopes Better Auth's provider always offers.
 */
export const LIFT_SCOPES = ['lift.read', 'lift.write'] as const;
export type LiftAccess = 'read' | 'write';
export const OAUTH_SCOPES = ['openid', 'profile', 'email', 'offline_access', ...LIFT_SCOPES];

/**
 * When scope checks began. Before it lift advertised only the OIDC scopes, so every client
 * registered earlier (the live claude.ai connectors) holds grants with no `lift.*` scope. Those
 * clients keep full access. The rule keys on the client, not the token, because a refresh mints a
 * new token row that copies the original grant's scopes.
 */
export const SCOPES_ENFORCED_AT = new Date('2026-12-09T08:32:00Z');

export function parseScopes(scopes: string | string[] | null | undefined): string[] {
	if (Array.isArray(scopes)) return scopes.filter(Boolean);
	return (scopes ?? '').split(' ').filter(Boolean);
}

export function effectiveScopes(granted: string[], clientRegisteredAt: Date | null): string[] {
	if (granted.some((s) => s.startsWith('lift.'))) return granted;
	if (clientRegisteredAt && clientRegisteredAt < SCOPES_ENFORCED_AT) return [...granted, ...LIFT_SCOPES];
	return granted;
}

/** True when the scopes a user already consented to cover every scope a client now requests. */
export function consentCovers(consented: string[], requested: string[]): boolean {
	const have = new Set(consented);
	return requested.every((s) => have.has(s));
}

const SCOPE_DESCRIPTIONS: Record<string, string> = {
	openid: 'Confirm who you are',
	profile: 'See your name and profile picture',
	email: 'See your email address',
	offline_access: 'Stay connected until you revoke it',
	'lift.read': 'Read your workouts, plans, meals, and goals',
	'lift.write': 'Log, change, and delete your workouts, plans, meals, and goals'
};

export function describeScopes(scopes: string[]): { scope: string; description: string }[] {
	return scopes.map((scope) => ({ scope, description: SCOPE_DESCRIPTIONS[scope] ?? scope }));
}
