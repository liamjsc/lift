import { redirect, fail } from '@sveltejs/kit';
import { getDashboard } from '$lib/server/dashboard';
import {
	getTrends,
	listPerformedExercises,
	starExercise,
	unstarExercise
} from '$lib/server/progress';
import { hasCompletedSessions, todayString, resolveExerciseByName } from '$lib/server/workout';
import { getTodayNutrition, NUTRITION_TARGETS } from '$lib/server/meals';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) throw redirect(303, '/login?redirect=/');
	const [dashboard, trends, hasHistory, exercises, nutrition] = await Promise.all([
		getDashboard(locals.user.id),
		getTrends(locals.user.id),
		hasCompletedSessions(locals.user.id),
		listPerformedExercises(locals.user.id),
		getTodayNutrition(locals.user.id)
	]);
	return {
		dashboard,
		trends,
		hasHistory,
		exercises,
		// Today's fuel — a two-line card, not a second dashboard. The day view lives at /meals.
		nutrition,
		nutritionTargets: NUTRITION_TARGETS,
		today: todayString(),
		name: locals.user.name ?? locals.user.email ?? ''
	};
};

// Favorite Lifts star/unstar — moved here from /progress with the section itself (2026-08-17).
// The per-exercise ☆ Track toggle on each exercise-history page is a separate path.
export const actions: Actions = {
	// Star a lift onto the home page by name (the picker datalist holds the user's performed
	// lifts, but any catalog-resolvable name works).
	star: async ({ request, locals }) => {
		if (!locals.user) throw redirect(303, '/login?redirect=/');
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
		if (!locals.user) throw redirect(303, '/login?redirect=/');
		const form = await request.formData();
		const exerciseId = String(form.get('exerciseId') ?? '');
		if (!exerciseId) return fail(400, { problems: ['missing exercise'] });
		await unstarExercise(locals.user.id, exerciseId);
		return { starred: false };
	}
};
