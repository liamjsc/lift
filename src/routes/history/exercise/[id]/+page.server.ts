import { error, redirect } from '@sveltejs/kit';
import { getExerciseHistory } from '$lib/server/history';
import { isStarred } from '$lib/server/progress';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	if (!locals.user) throw redirect(303, `/login?redirect=/history/exercise/${params.id}`);
	const exercise = await getExerciseHistory(locals.user.id, params.id);
	if (!exercise) throw error(404, 'exercise not found');
	const starred = await isStarred(locals.user.id, params.id);
	return { exercise, starred };
};
