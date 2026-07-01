import { redirect } from '@sveltejs/kit';
import { getDashboard } from '$lib/server/dashboard';
import { hasCompletedSessions } from '$lib/server/workout';
import { getFeed } from '$lib/server/templates';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) throw redirect(303, '/login?redirect=/');
	const [dashboard, hasHistory, feed] = await Promise.all([
		getDashboard(locals.user.id),
		hasCompletedSessions(locals.user.id),
		getFeed(locals.user.id, 5)
	]);
	return { dashboard, hasHistory, feed, name: locals.user.name ?? locals.user.email ?? '' };
};
