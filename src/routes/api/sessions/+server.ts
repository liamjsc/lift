import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getReviewSessions } from '$lib/server/history';

/**
 * GET /api/sessions?limit=&since=YYYY-MM-DD — recent completed sessions with per-set ACTUALS and the
 * prescription TARGET (+ the template each came from). This is what the coaching agent reads in its
 * nightly review to compare done-vs-planned and decide template nudges. Session/bearer-authed.
 */
export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	const limit = Number(url.searchParams.get('limit')) || 10;
	const since = url.searchParams.get('since') ?? undefined;
	const sessions = await getReviewSessions(locals.user.id, { limit, since });
	return json({ sessions });
};
