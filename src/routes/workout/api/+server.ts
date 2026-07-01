import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	addExercise,
	addSet,
	deleteSet,
	finishWorkout,
	removeExercise,
	reorderExercises,
	searchExercises,
	startWorkout,
	updateSet
} from '$lib/server/workout';

/** GET /workout/api?q=...  → exercise catalog search for the add-exercise picker. */
export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	const q = url.searchParams.get('q') ?? '';
	const results = await searchExercises(q);
	return json({ results });
};

/**
 * POST /workout/api  → single mutation dispatcher. Body: { action, ...args }.
 * Every action is scoped server-side to the authenticated user's current session.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	const userId = locals.user.id;
	let body: { action?: string; [k: string]: unknown };
	try {
		body = await request.json();
	} catch {
		throw error(400, 'invalid JSON body');
	}
	const { action } = body;

	try {
		switch (action) {
			case 'addExercise': {
				const card = await addExercise(userId, String(body.exerciseId));
				return json({ card });
			}
			case 'removeExercise': {
				await removeExercise(userId, String(body.sessionExerciseId));
				return json({ ok: true });
			}
			case 'reorderExercises': {
				await reorderExercises(userId, body.orderedIds as string[]);
				return json({ ok: true });
			}
			case 'addSet': {
				const set = await addSet(userId, String(body.sessionExerciseId), {
					weight: (body.weight as string | null) ?? undefined,
					reps: (body.reps as number | null) ?? undefined
				});
				return json({ set });
			}
			case 'updateSet': {
				const patch: { weight?: string | null; reps?: number | null; completed?: boolean } = {};
				if ('weight' in body) patch.weight = (body.weight as string) || null;
				if ('reps' in body) patch.reps = body.reps == null ? null : Number(body.reps);
				if ('completed' in body) patch.completed = Boolean(body.completed);
				const set = await updateSet(userId, String(body.setId), patch);
				return json({ set });
			}
			case 'deleteSet': {
				await deleteSet(userId, String(body.setId));
				return json({ ok: true });
			}
			case 'startWorkout': {
				await startWorkout(userId);
				return json({ ok: true });
			}
			case 'finishWorkout': {
				const sessionId = await finishWorkout(userId);
				return json({ ok: true, sessionId });
			}
			default:
				throw error(400, `unknown action: ${action}`);
		}
	} catch (e) {
		if (e && typeof e === 'object' && 'status' in e) throw e; // re-throw SvelteKit errors
		console.error('[workout/api]', action, e);
		throw error(500, e instanceof Error ? e.message : 'mutation failed');
	}
};
