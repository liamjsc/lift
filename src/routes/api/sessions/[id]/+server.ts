import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { deleteSession } from '$lib/server/workout';

/**
 * DELETE /api/sessions/:id — delete a logged session (workout or activity) and its exercises/sets,
 * scoped to the authed user. Used to remove a mis-logged session (e.g. a queued/template workout
 * that finished with phantom un-done exercises still attached). Session/bearer-authed.
 */
export const DELETE: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	const ok = await deleteSession(locals.user.id, params.id);
	if (!ok) throw error(404, 'session not found');
	return json({ ok: true });
};
