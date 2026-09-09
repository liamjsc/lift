import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { updateMeal, deleteMeal, validateMealPatch } from '$lib/server/meals';

/**
 * Corrections to a logged meal. Same auth as the rest of the API; a meal that isn't the authed
 * user's reads as 404 (never as someone else's row).
 *
 *   PATCH  /api/meals/:id  → change any subset of { slot, description, calories, proteinG,
 *                            carbsG, fatG, items, notes, date }. Send null to CLEAR an estimate.
 *   DELETE /api/meals/:id  → remove it (mis-logged, or logged twice).
 *
 * Revising the numbers is the expected case — they're an agent's estimate. The `description`
 * stays whatever the user actually said unless they correct that too.
 */

export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		throw error(400, 'invalid JSON body');
	}
	const v = validateMealPatch(body);
	if ('problems' in v) return json({ error: 'invalid_meal', problems: v.problems }, { status: 400 });
	const meal = await updateMeal(locals.user.id, params.id, v.patch);
	if (!meal) return json({ error: 'meal_not_found' }, { status: 404 });
	return json({ meal, url: '/meals' });
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	const deleted = await deleteMeal(locals.user.id, params.id);
	if (!deleted) return json({ error: 'meal_not_found' }, { status: 404 });
	return json({ deleted: true });
};
