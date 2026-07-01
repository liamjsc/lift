import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { nudgeTemplate } from '$lib/server/templates';

/**
 * PATCH /api/templates/:id/progress — the everyday coaching write: nudge per-exercise targets.
 * Body: `{ exercises: [ { name|exerciseId, weight?, reps?, sets? } ] }`. Only the provided fields
 * change; the template's `version` bumps so the app can flag "changed since last time". Returns the
 * updated template. Session/bearer-authed.
 */
export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		throw error(400, 'invalid JSON body');
	}
	const b = (body ?? {}) as Record<string, unknown>;
	if (!Array.isArray(b.exercises) || b.exercises.length === 0) {
		return json(
			{ error: 'invalid_progress', problems: ['"exercises" must be a non-empty array'] },
			{ status: 400 }
		);
	}
	const changes = (b.exercises as Record<string, unknown>[]).map((c) => ({
		name: typeof c.name === 'string' ? c.name : undefined,
		exerciseId: typeof c.exerciseId === 'string' ? c.exerciseId : undefined,
		weight: c.weight === null || typeof c.weight === 'number' || typeof c.weight === 'string' ? (c.weight as number | string | null) : undefined,
		reps: c.reps === null || Number.isInteger(c.reps) ? (c.reps as number | null) : undefined,
		sets: Number.isInteger(c.sets) ? (c.sets as number) : undefined
	}));
	const template = await nudgeTemplate(locals.user.id, params.id, changes);
	if (!template) throw error(404, 'template not found');
	return json({ template });
};
