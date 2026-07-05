import { redirect } from '@sveltejs/kit';
import { getProgress } from '$lib/server/progress';
import { todayString } from '$lib/server/workout';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) throw redirect(303, '/login?redirect=/progress');
	const progress = await getProgress(locals.user.id);
	return { progress, today: todayString() };
};
