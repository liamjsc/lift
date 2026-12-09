import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { readJsonCapped } from '$lib/server/body';
import {
	IMPORT_MAX_BYTES,
	importHistory,
	validateImportSpec,
	UnresolvedExercisesError
} from '$lib/server/workout';

/**
 * POST /api/import — batch-ingest a user's PAST workouts as completed history. For onboarding: a
 * user's fitness agent transforms their old logs (from anywhere — a Claude project, a Strong/Hevy
 * export, a spreadsheet) into our schema and uploads them in one call. Session/bearer-authed,
 * scoped to the authed user. Idempotent per (date, title) / (date, activity) / (date, muscle
 * groups); pass `replace:true` to overwrite.
 *
 * Body: { replace?: boolean, workouts: [ { date:"YYYY-MM-DD", title?, exercises:[ { name,
 *         sets:[ {weight?,reps?} ] } ] }                         // lifting workout
 *       | { date, activity:"Running", durationMin?, notes? }     // non-lifting activity
 *       | { date, muscleGroups:["Back","Arms"], intensity? } ] } // freeform lifting (no sets)
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	const read = await readJsonCapped(request, IMPORT_MAX_BYTES);
	if ('status' in read && read.status === 413) {
		return json(
			{ error: 'too_large', problems: [`the body is capped at ${IMPORT_MAX_BYTES} bytes — split it into batches`] },
			{ status: 413 }
		);
	}
	if ('status' in read) throw error(400, 'invalid JSON body');
	const validated = validateImportSpec(read.body);
	if ('problems' in validated) {
		return json(
			{ error: 'invalid_import', problems: validated.problems, schema: '/llms.txt' },
			{ status: 400 }
		);
	}
	try {
		const res = await importHistory(locals.user.id, validated.spec);
		return json(
			{ imported: res.imported, skipped: res.skipped, sets: res.sets, url: '/history' },
			{ status: 201 }
		);
	} catch (e) {
		if (e instanceof UnresolvedExercisesError) {
			return json({ error: 'unresolved_exercises', unresolved: e.unresolved }, { status: 422 });
		}
		console.error('[api/import] POST', e);
		throw error(500, e instanceof Error ? e.message : 'failed');
	}
};
