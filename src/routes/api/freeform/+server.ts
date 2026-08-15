import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { logFreeform, validateFreeformInput } from '$lib/server/freeform';

/**
 * POST /api/freeform — log LIFTING sessions that weren't tracked set-by-set: which muscle
 * groups got worked and how hard ("Back + Arms, medium"). Session/bearer-authed, scoped to the
 * authed user. Idempotent per (date, muscle-group set), so agent retries are safe.
 *
 * Body: a single entry { muscleGroups, intensity?, date?, title?, notes? } or a batch
 *       { entries: [ ... ] } (≤ 366 per call).
 *   muscleGroups — Big-6 names, or everyday words we resolve ("biceps" → Arms, "lats" → Back)
 *   intensity    — light | medium | heavy (default medium)
 *   date         — YYYY-MM-DD it happened; omit for today
 *
 * For non-lifting work (a run, hoops) use POST /api/activity instead.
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
		return json(
			{ error: 'invalid_freeform', problems: ['"entries" must be a non-empty array'] },
			{ status: 400 }
		);
	}
	if (raw.length > 366) {
		return json(
			{ error: 'invalid_freeform', problems: ['"entries" is capped at 366 per call'] },
			{ status: 400 }
		);
	}
	const problems: string[] = [];
	const inputs = raw.map((e, i) => {
		const v = validateFreeformInput(e);
		if ('problems' in v) {
			problems.push(...v.problems.map((p) => `entries[${i}]: ${p}`));
			return null;
		}
		return v.input;
	});
	if (problems.length) return json({ error: 'invalid_freeform', problems }, { status: 400 });

	try {
		let logged = 0;
		let skipped = 0;
		const sessionIds: string[] = [];
		for (const input of inputs) {
			const r = await logFreeform(locals.user.id, input!, 'agent');
			sessionIds.push(r.sessionId);
			r.logged ? logged++ : skipped++;
		}
		return json({ logged, skipped, sessionIds, url: '/progress' }, { status: 201 });
	} catch (e) {
		console.error('[api/freeform] POST', e);
		throw error(500, e instanceof Error ? e.message : 'failed');
	}
};
