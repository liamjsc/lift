import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { parseExerciseQuery } from '$lib/exerciseQuery';
import { findExercises } from '$lib/server/exercises';

const MAX_LIMIT = 1000;

/**
 * GET /api/exercises → the exercise catalog, filtered and ranked for the signed-in user.
 *   q       name or alias contains it, or it names a muscle ("rhomboids")
 *   group   a Big-6 group; matches primary or secondary muscle, primary first
 *   muscle  specific muscles (repeat or comma-separate), within `group` if both are given
 *   force   push | pull | static
 *   sort    name (default, catalog order) | used (this user's most-done first, then starred)
 *   limit   default 30, at most 1000
 * Every result carries usedCount, lastUsed, starred, primaryMuscle, and force.
 * Session-authed (cookie or bearer). Bad parameters get 400 with a `problems` list.
 */
export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	const p = url.searchParams;
	const parsed = parseExerciseQuery({
		q: p.get('q'),
		group: p.get('group'),
		muscle: p.getAll('muscle'),
		force: p.get('force'),
		sort: p.get('sort')
	});
	const limitRaw = p.get('limit');
	const limit = limitRaw == null ? 30 : Number(limitRaw);
	const problems = 'problems' in parsed ? [...parsed.problems] : [];
	if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
		problems.push(`limit must be an integer from 1 to ${MAX_LIMIT}`);
	}
	if (problems.length || 'problems' in parsed) return json({ problems }, { status: 400 });
	return json({ results: await findExercises(locals.user.id, parsed.query, limit) });
};
