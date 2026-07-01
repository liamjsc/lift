import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getTemplate, deleteTemplate } from '$lib/server/templates';

/**
 * GET    /api/templates/:id — one template with its target exercises.
 * DELETE /api/templates/:id — remove it. (Structural edits = delete + recreate in v1.)
 */
export const GET: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	const template = await getTemplate(locals.user.id, params.id);
	if (!template) throw error(404, 'template not found');
	return json({ template });
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	const ok = await deleteTemplate(locals.user.id, params.id);
	if (!ok) throw error(404, 'template not found');
	return json({ ok: true });
};
