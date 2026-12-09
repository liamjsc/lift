import { describe, expect, it } from 'vitest';
import { consentCovers, describeScopes, effectiveScopes, parseScopes } from '$lib/server/scopes';

// The scope string every live claude.ai token held on 2026-12-09, and the two connectors'
// real client registration dates.
const CLAUDE_GRANT = parseScopes('openid profile email offline_access');
const LIAM_CLIENT = new Date('2026-07-01T07:00:00Z');
const BROTHER_CLIENT = new Date('2026-07-06T07:00:00Z');
const NEW_CLIENT = new Date('2026-12-10T00:00:00Z');

describe('effectiveScopes', () => {
	it('keeps full access for connectors registered before scopes were enforced', () => {
		for (const registered of [LIAM_CLIENT, BROTHER_CLIENT]) {
			const scopes = effectiveScopes(CLAUDE_GRANT, registered);
			expect(scopes).toContain('lift.read');
			expect(scopes).toContain('lift.write');
		}
	});

	it('gives a new client only what it was granted', () => {
		expect(effectiveScopes(['openid'], NEW_CLIENT)).toEqual(['openid']);
		expect(effectiveScopes(CLAUDE_GRANT, NEW_CLIENT)).not.toContain('lift.read');
	});

	it('honors explicit lift scopes as granted, even on an old client', () => {
		expect(effectiveScopes(['openid', 'lift.read'], LIAM_CLIENT)).toEqual(['openid', 'lift.read']);
	});

	it('treats an unknown client as new', () => {
		expect(effectiveScopes(CLAUDE_GRANT, null)).toEqual(CLAUDE_GRANT);
	});
});

describe('consentCovers', () => {
	it('needs every requested scope', () => {
		const given = parseScopes('openid profile lift.read');
		expect(consentCovers(given, ['openid', 'lift.read'])).toBe(true);
		expect(consentCovers(given, ['openid', 'lift.write'])).toBe(false);
	});
});

describe('describeScopes', () => {
	it('explains each lift scope in plain words and passes unknown ones through', () => {
		const rows = describeScopes(['lift.write', 'custom']);
		expect(rows[0].description).toMatch(/change/);
		expect(rows[1]).toEqual({ scope: 'custom', description: 'custom' });
	});
});
