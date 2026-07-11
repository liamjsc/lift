import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getFeed, postFeed } from '$lib/server/templates';

/**
 * GET    /api/feed     — the user's coach feed (most recent first).
 * POST   /api/feed     — post a coach note `{ body, data?, type? }` (author defaults to "coach").
 * DELETE /api/feed/:id — delete one note (see ./[id]/+server.ts).
 * The agent posts daily eval / nudge notes here; they surface in the mew digest — the app's Home
 * no longer renders them. Session/bearer-authed.
 */
export const GET: RequestHandler = async ({ locals, url }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 30));
	return json({ feed: await getFeed(locals.user.id, limit) });
};

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		throw error(400, 'invalid JSON body');
	}
	const b = (body ?? {}) as Record<string, unknown>;
	if ((typeof b.body !== 'string' || !b.body.trim()) && b.data == null) {
		return json(
			{ error: 'invalid_feed_item', problems: ['a "body" (text) or "data" is required'] },
			{ status: 400 }
		);
	}
	const { id } = await postFeed(locals.user.id, {
		body: typeof b.body === 'string' ? b.body : null,
		data: b.data ?? null,
		type: typeof b.type === 'string' ? b.type : undefined
	});
	return json({ id }, { status: 201 });
};
