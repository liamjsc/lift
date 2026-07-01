import { error, redirect } from '@sveltejs/kit';
import { getWorkoutSummary } from '$lib/server/history';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	if (!locals.user) throw redirect(303, `/login?redirect=/workout/summary/${params.id}`);
	const summary = await getWorkoutSummary(locals.user.id, params.id);
	if (!summary) throw error(404, 'workout not found');
	return { summary };
};
