import { describe, expect, it } from 'vitest';
import { safeRedirect } from '$lib/server/redirect';

describe('safeRedirect', () => {
	it('keeps same-site paths, with their query', () => {
		expect(safeRedirect('/')).toBe('/');
		expect(safeRedirect('/device?user_code=ABCD1234')).toBe('/device?user_code=ABCD1234');
		expect(safeRedirect('/oauth/consent?consent_code=x&scope=openid')).toBe(
			'/oauth/consent?consent_code=x&scope=openid'
		);
	});

	it('falls back to /workout for anything off-site or missing', () => {
		for (const target of [
			null,
			'',
			'https://example.com',
			'//example.com',
			'/\\example.com',
			'/\t/example.com',
			'/\n/example.com',
			'\\\\example.com',
			'javascript:alert(1)',
			'workout'
		]) {
			expect(safeRedirect(target)).toBe('/workout');
		}
	});
});
