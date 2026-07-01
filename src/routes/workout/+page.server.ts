import { redirect } from '@sveltejs/kit';
import { getWorkoutData } from '$lib/server/workout';
import { getActiveRegimen } from '$lib/server/templates';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) throw redirect(303, '/login?redirect=/workout');
	const [workout, regimen] = await Promise.all([
		getWorkoutData(locals.user.id),
		getActiveRegimen(locals.user.id)
	]);
	return { workout, regimen };
};
