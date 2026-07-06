import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { logActivity, validateActivityInput } from '$lib/server/activity';

/**
 * POST /api/activity — log non-lifting activity sessions ("Hoops", "Running") as completed
 * history. Session/bearer-authed, scoped to the authed user. Idempotent per (date, type), so
 * agent backfills are safe to retry.
 *
 * Body: a single entry { type, date?, durationMin?, notes? } or a batch
 *       { entries: [ { type, date?, durationMin?, notes? }, ... ] } (≤ 366 per call).
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		throw error(400, 'invalid JSON body');
	}
	const raw = (body as Record<string, unknown>)?.entries ?? [body];
	if (!Array.isArray(raw) || raw.length === 0) {
		return json({ error: 'invalid_activity', problems: ['"entries" must be a non-empty array'] }, { status: 400 });
	}
	if (raw.length > 366) {
		return json({ error: 'invalid_activity', problems: ['"entries" is capped at 366 per call'] }, { status: 400 });
	}
	const problems: string[] = [];
	const inputs = raw.map((e, i) => {
		const v = validateActivityInput(e);
		if ('problems' in v) {
			problems.push(...v.problems.map((p) => `entries[${i}]: ${p}`));
			return null;
		}
		return v.input;
	});
	if (problems.length) return json({ error: 'invalid_activity', problems }, { status: 400 });

	try {
		let logged = 0;
		let skipped = 0;
		const sessionIds: string[] = [];
		for (const input of inputs) {
			const r = await logActivity(locals.user.id, input!, 'agent');
			sessionIds.push(r.sessionId);
			r.logged ? logged++ : skipped++;
		}
		return json({ logged, skipped, sessionIds, url: '/progress' }, { status: 201 });
	} catch (e) {
		console.error('[api/activity] POST', e);
		throw error(500, e instanceof Error ? e.message : 'failed');
	}
};
