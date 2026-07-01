import { redirect } from '@sveltejs/kit';
import { getActiveRegimen } from '$lib/server/templates';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) throw redirect(303, '/login?redirect=/profile');
	const regimen = await getActiveRegimen(locals.user.id);
	return {
		name: locals.user.name ?? locals.user.email ?? '',
		image: locals.user.image ?? null,
		regimen
	};
};
