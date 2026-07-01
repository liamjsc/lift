import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createTemplate, validateTemplateSpec } from '$lib/server/templates';
import { UnresolvedExercisesError } from '$lib/server/workout';

/**
 * POST /api/templates — create a Workout Template under a regimen. Body:
 * `{ regimenId, name, notes?, exercises: [ { name|exerciseId, sets?, reps?, weight?, supersetGroup? } ] }`.
 * One fixed target per exercise (weight null = bodyweight). Names resolve via the catalog + aliases
 * (422 with suggestions on a miss). Session/bearer-authed; agent-managed.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		throw error(400, 'invalid JSON body');
	}
	const validated = validateTemplateSpec(body);
	if ('problems' in validated) {
		return json(
			{ error: 'invalid_template', problems: validated.problems, schema: '/llms.txt' },
			{ status: 400 }
		);
	}
	try {
		const { id } = await createTemplate(locals.user.id, validated.spec);
		return json({ id }, { status: 201 });
	} catch (e) {
		if (e instanceof UnresolvedExercisesError) {
			return json({ error: 'unresolved_exercises', unresolved: e.unresolved }, { status: 422 });
		}
		if (e instanceof Error && e.message === 'regimen not found') {
			throw error(404, 'regimen not found');
		}
		console.error('[api/templates] POST', e);
		throw error(500, e instanceof Error ? e.message : 'failed');
	}
};
