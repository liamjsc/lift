import { describe, expect, it } from 'vitest';
import { crossSiteRefusal } from '$lib/server/crossSite';

const self = 'https://lift.weathertop.dev';
const req = (over: Partial<Parameters<typeof crossSiteRefusal>[0]>) =>
	crossSiteRefusal({ method: 'POST', path: '/', origin: self, contentType: null, selfOrigin: self, ...over });
const FORM = 'application/x-www-form-urlencoded';

describe('crossSiteRefusal', () => {
	it('refuses a cross-origin form POST to a session-authed route', () => {
		expect(req({ path: '/', origin: 'https://evil.example', contentType: FORM })).toBe(403);
		expect(req({ path: '/api/goals', origin: 'https://evil.example', contentType: 'application/json' })).toBe(403);
		expect(req({ path: '/oauth/consent', origin: 'https://lift-cyan.vercel.app', contentType: FORM })).toBe(403);
	});

	it('refuses a form POST with no Origin, as SvelteKit did', () => {
		expect(req({ path: '/', origin: null, contentType: 'multipart/form-data; boundary=x' })).toBe(403);
	});

	it('lets the app post to itself', () => {
		expect(req({ path: '/', contentType: FORM })).toBeNull();
		expect(req({ path: '/workout/api', contentType: 'application/json' })).toBeNull();
		expect(req({ path: '/api/templates/1/load' })).toBeNull();
	});

	it('lets servers reach the OAuth endpoints and /mcp from anywhere', () => {
		expect(req({ path: '/api/auth/mcp/token', origin: null, contentType: FORM })).toBeNull();
		expect(req({ path: '/api/auth/mcp/token', origin: 'https://claude.ai', contentType: FORM })).toBeNull();
		expect(req({ path: '/api/auth/device/token', origin: null, contentType: 'application/json' })).toBeNull();
		expect(req({ path: '/mcp', origin: 'https://claude.ai', contentType: 'application/json' })).toBeNull();
	});

	it('lets CLIs with no Origin write JSON or bodiless requests', () => {
		expect(req({ path: '/api/workouts', origin: null, contentType: 'application/json' })).toBeNull();
		expect(req({ method: 'DELETE', path: '/api/workouts', origin: null })).toBeNull();
	});

	it('requires JSON bodies on the JSON APIs', () => {
		expect(req({ path: '/api/meals', origin: null, contentType: 'text/plain' })).toBe(403);
		expect(req({ path: '/api/meals', contentType: 'text/plain' })).toBe(415);
		expect(req({ path: '/mcp', origin: null, contentType: FORM })).toBe(415);
		expect(req({ path: '/progress/api', contentType: FORM })).toBe(415);
	});

	it('never blocks reads', () => {
		expect(req({ method: 'GET', origin: 'https://evil.example', contentType: FORM })).toBeNull();
	});
});
