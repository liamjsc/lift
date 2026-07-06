import { redirect, fail } from '@sveltejs/kit';
import {
	getProgress,
	listPerformedExercises,
	starExercise,
	unstarExercise
} from '$lib/server/progress';
import { todayString, resolveExerciseByName } from '$lib/server/workout';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) throw redirect(303, '/login?redirect=/progress');
	const progress = await getProgress(locals.user.id);
	const exercises = await listPerformedExercises(locals.user.id);
	return { progress, today: todayString(), exercises };
};

// Activity quick-log removed 2026-07-06 (Liam: agents post activities; the app UI logs only
// workouts). POST /api/activity + MCP log_activity are the write paths.
export const actions: Actions = {
	// Star a lift onto this page by name (the picker datalist holds the user's performed lifts,
	// but any catalog-resolvable name works).
	star: async ({ request, locals }) => {
		if (!locals.user) throw redirect(303, '/login?redirect=/progress');
		const form = await request.formData();
		const name = String(form.get('name') ?? '').trim();
		if (!name) return fail(400, { problems: ['pick an exercise to track'] });
		const exerciseId = await resolveExerciseByName(name);
		if (!exerciseId) {
			return fail(400, { problems: [`"${name}" isn't in the exercise catalog — pick from the list`] });
		}
		await starExercise(locals.user.id, exerciseId);
		return { starred: true };
	},
	unstar: async ({ request, locals }) => {
		if (!locals.user) throw redirect(303, '/login?redirect=/progress');
		const form = await request.formData();
		const exerciseId = String(form.get('exerciseId') ?? '');
		if (!exerciseId) return fail(400, { problems: ['missing exercise'] });
		await unstarExercise(locals.user.id, exerciseId);
		return { starred: false };
	}
};
