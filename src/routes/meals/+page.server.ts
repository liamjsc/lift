import { redirect } from '@sveltejs/kit';
import { getMealDay, NUTRITION_TARGETS } from '$lib/server/meals';
import { todayString } from '$lib/server/workout';
import type { PageServerLoad } from './$types';

/**
 * /meals — one day of eating (2026-09-09). A day view, not a feed: what was eaten, what the
 * agent estimated it to be, and the day's total against the protein/calorie targets. Meals are
 * written by the agent (MCP `log_meals` / POST /api/meals) — the app reads and totals them, the
 * same split as regimens/templates. `?date=YYYY-MM-DD` picks the day; ‹ › walk it.
 */
function shiftDay(date: string, days: number): string {
	const [y, m, d] = date.split('-').map(Number);
	const dt = new Date(Date.UTC(y, m - 1, d + days));
	return dt.toISOString().slice(0, 10);
}

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.user) throw redirect(303, '/login?redirect=/meals');
	const today = todayString();
	const q = url.searchParams.get('date');
	const date = q && /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : today;
	const day = await getMealDay(locals.user.id, date);
	return {
		day,
		date,
		today,
		prev: shiftDay(date, -1),
		next: date >= today ? null : shiftDay(date, 1), // no walking into the future
		targets: NUTRITION_TARGETS
	};
};
