import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { deleteFeedItem } from '$lib/server/templates';

/** DELETE /api/feed/:id — delete a coach-feed note (scoped to the authed user). */
export const DELETE: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	const ok = await deleteFeedItem(locals.user.id, params.id);
	if (!ok) throw error(404, 'feed item not found');
	return json({ ok: true });
};
