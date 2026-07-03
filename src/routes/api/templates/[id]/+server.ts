import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	getTemplate,
	updateTemplate,
	deleteTemplate,
	validateTemplatePatch
} from '$lib/server/templates';
import { UnresolvedExercisesError } from '$lib/server/workout';

/**
 * GET    /api/templates/:id — one template with its target exercises.
 * PATCH  /api/templates/:id — structural edit in place: `{ name?, notes?, exercises? }`.
 *         `exercises` REPLACES the whole list (same shape as create); the template keeps its id,
 *         regimen slot, and order. For everyday target nudges use PATCH :id/progress instead.
 * DELETE /api/templates/:id — remove it.
 */
export const GET: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	const template = await getTemplate(locals.user.id, params.id);
	if (!template) throw error(404, 'template not found');
	return json({ template });
};

export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		throw error(400, 'invalid JSON body');
	}
	const validated = validateTemplatePatch(body);
	if ('problems' in validated) {
		return json(
			{ error: 'invalid_template', problems: validated.problems, schema: '/llms.txt' },
			{ status: 400 }
		);
	}
	try {
		const template = await updateTemplate(locals.user.id, params.id, validated.patch);
		if (!template) throw error(404, 'template not found');
		return json({ template });
	} catch (e) {
		if (e instanceof UnresolvedExercisesError) {
			return json({ error: 'unresolved_exercises', unresolved: e.unresolved }, { status: 422 });
		}
		throw e;
	}
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	const ok = await deleteTemplate(locals.user.id, params.id);
	if (!ok) throw error(404, 'template not found');
	return json({ ok: true });
};
