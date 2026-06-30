import { error, redirect } from '@sveltejs/kit';
import { getSessionDetail } from '$lib/server/history';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	if (!locals.user) throw redirect(303, `/login?redirect=/history/${params.id}`);
	const session = await getSessionDetail(locals.user.id, params.id);
	if (!session) throw error(404, 'workout not found');
	return { session };
};
