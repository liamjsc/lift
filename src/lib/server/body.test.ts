import { describe, expect, it } from 'vitest';
import { readJsonCapped } from '$lib/server/body';

const post = (body: string, headers: Record<string, string> = {}) =>
	new Request('https://lift.test/api/import', { method: 'POST', body, headers });

describe('readJsonCapped', () => {
	it('parses a body under the cap', async () => {
		expect(await readJsonCapped(post('{"workouts":[]}'), 100)).toEqual({ body: { workouts: [] } });
	});

	it('refuses a body whose declared length is over the cap', async () => {
		expect(await readJsonCapped(post('{}', { 'content-length': '101' }), 100)).toEqual({ status: 413 });
	});

	it('refuses a body that streams past the cap with no length declared', async () => {
		expect(await readJsonCapped(post(JSON.stringify({ pad: 'x'.repeat(200) })), 100)).toEqual({ status: 413 });
	});

	it('reports malformed JSON', async () => {
		expect(await readJsonCapped(post('{nope'), 100)).toEqual({ status: 400 });
	});
});
