import { redirect } from '@sveltejs/kit';
import { getDashboard } from '$lib/server/dashboard';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) throw redirect(303, '/login?redirect=/');
	const dashboard = await getDashboard(locals.user.id);
	return { dashboard, name: locals.user.name ?? locals.user.email ?? '' };
};
