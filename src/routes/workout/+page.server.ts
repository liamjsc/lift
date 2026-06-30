import { redirect } from '@sveltejs/kit';
import { getWorkoutData } from '$lib/server/workout';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) throw redirect(303, '/login?redirect=/workout');
	const workout = await getWorkoutData(locals.user.id);
	return { workout };
};
