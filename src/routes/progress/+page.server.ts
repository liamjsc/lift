import { redirect } from '@sveltejs/kit';
import { listSessions } from '$lib/server/history';
import type { PageServerLoad } from './$types';

// /progress is the SESSION LOG now (2026-08-17). Trends (→ "Favorite Lifts") and Frequency moved
// to the home page's Progress section, which is the main view; their star/unstar actions moved
// with them. The route keeps its path so old links and the nav's Log tab still land somewhere.
// Activity quick-log was removed 2026-07-06 (agents post activities; the app UI logs workouts).
export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) throw redirect(303, '/login?redirect=/progress');
	const sessions = await listSessions(locals.user.id);
	return { sessions };
};
