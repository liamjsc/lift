import { getActiveUserId, getWorkoutData } from '$lib/server/workout';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	const userId = await getActiveUserId();
	const workout = await getWorkoutData(userId);
	return { workout };
};
