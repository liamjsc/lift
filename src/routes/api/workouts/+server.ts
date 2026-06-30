import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	clearUpcomingWorkout,
	createUpcomingWorkout,
	getUpcomingWorkout,
	UnresolvedExercisesError,
	UpcomingExistsError,
	validateUpcomingSpec
} from '$lib/server/workout';

/**
 * Agent-facing upcoming-workout API (Phase 4c). Authenticates via the Better Auth session —
 * either a cookie (browser) or `Authorization: Bearer <session token>` (agent, via the bearer
 * plugin). All actions are scoped to the authenticated user.
 *
 *   POST   /api/workouts          → set the upcoming (planned) workout from a spec
 *   GET    /api/workouts          → fetch the current upcoming workout (or null)
 *   DELETE /api/workouts          → clear the upcoming workout
 */

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		throw error(400, 'invalid JSON body');
	}
	const validated = validateUpcomingSpec(body);
	if ('problems' in validated) {
		return json(
			{ error: 'invalid_workout', problems: validated.problems, schema: '/llms.txt' },
			{ status: 400 }
		);
	}
	try {
		const { sessionId } = await createUpcomingWorkout(locals.user.id, validated.spec);
		return json({ sessionId, status: 'planned', url: '/workout' }, { status: 201 });
	} catch (e) {
		if (e instanceof UnresolvedExercisesError) {
			return json({ error: 'unresolved_exercises', unresolved: e.unresolved }, { status: 422 });
		}
		if (e instanceof UpcomingExistsError) {
			return json({ error: 'upcoming_exists', hint: 'pass replace:true to overwrite' }, { status: 409 });
		}
		console.error('[api/workouts] POST', e);
		throw error(500, e instanceof Error ? e.message : 'failed');
	}
};

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	const upcoming = await getUpcomingWorkout(locals.user.id);
	return json({ upcoming });
};

export const DELETE: RequestHandler = async ({ locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	const cleared = await clearUpcomingWorkout(locals.user.id);
	return json({ cleared });
};
