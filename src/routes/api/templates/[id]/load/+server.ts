import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { loadTemplate } from '$lib/server/templates';

/**
 * POST /api/templates/:id/load — load this template into the upcoming (planned) workout, pre-filled
 * from its current baseline (targets snapshotted onto the session). Replaces any existing upcoming.
 * Used by the app's "Load" button (and available to the agent). Session/bearer-authed.
 */
export const POST: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	const res = await loadTemplate(locals.user.id, params.id);
	if (!res) throw error(404, 'template not found');
	return json({ sessionId: res.sessionId, status: 'planned', url: '/workout' }, { status: 201 });
};
