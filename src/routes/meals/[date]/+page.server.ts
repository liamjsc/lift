import { error, redirect } from '@sveltejs/kit';
import { addDays, getMealDay, isDateString, NUTRITION_TARGETS } from '$lib/server/meals';
import { listQuickLogs } from '$lib/server/quickLog';
import { todayString } from '$lib/server/workout';
import type { PageServerLoad } from './$types';

/**
 * /meals/[date] — one day of eating (2026-09-09). A day view, not a feed: what was eaten, what the
 * agent estimated it to be, and the day's total against the protein/calorie targets. Meals are
 * written by the agent (MCP `log_meals` / POST /api/meals) — the app reads and totals them, the
 * same split as regimens/templates. ‹ › walk one day at a time; /meals is the overview above it.
 */
export const load: PageServerLoad = async ({ locals, params }) => {
	const date = params.date;
	if (!isDateString(date)) throw error(404, 'Not found');
	if (!locals.user) throw redirect(303, `/login?redirect=/meals/${date}`);
	const today = todayString();
	const [day, quickLogs] = await Promise.all([
		getMealDay(locals.user.id, date),
		listQuickLogs(locals.user.id, date)
	]);
	return {
		day,
		quickLogs,
		date,
		today,
		prev: addDays(date, -1),
		next: date >= today ? null : addDays(date, 1), // no walking into the future
		targets: NUTRITION_TARGETS
	};
};
