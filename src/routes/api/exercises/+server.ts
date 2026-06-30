import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { searchExercises } from '$lib/server/workout';

/**
 * GET /api/exercises?q=...  → catalog search so an agent can resolve / disambiguate exercise
 * names before posting an upcoming workout. Session-authed (cookie or bearer).
 */
export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	const results = await searchExercises(url.searchParams.get('q') ?? '');
	return json({ results });
};
