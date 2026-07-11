import { redirect } from '@sveltejs/kit';
import { getDashboard } from '$lib/server/dashboard';
import { hasCompletedSessions } from '$lib/server/workout';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) throw redirect(303, '/login?redirect=/');
	const [dashboard, hasHistory] = await Promise.all([
		getDashboard(locals.user.id),
		hasCompletedSessions(locals.user.id)
	]);
	return { dashboard, hasHistory, name: locals.user.name ?? locals.user.email ?? '' };
};
