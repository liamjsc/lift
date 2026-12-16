import { redirect } from '@sveltejs/kit';
import { getNutritionOverview, isDateString } from '$lib/server/meals';
import { listQuickLogs } from '$lib/server/quickLog';
import { todayString } from '$lib/server/workout';
import type { PageServerLoad } from './$types';

/**
 * /meals — recent eating at a glance (2026-12-13): protein per day for the last 14 days and a
 * line per week for the last 4. No meal descriptions here; each day links to /meals/[date].
 */
export const load: PageServerLoad = async ({ locals, url }) => {
	const legacyDate = url.searchParams.get('date');
	if (legacyDate && isDateString(legacyDate)) throw redirect(301, `/meals/${legacyDate}`);
	if (!locals.user) throw redirect(303, '/login?redirect=/meals');
	const today = todayString();
	const [overview, quickLogs] = await Promise.all([
		getNutritionOverview(locals.user.id, today),
		listQuickLogs(locals.user.id, today)
	]);
	return { overview, quickLogs, today };
};
