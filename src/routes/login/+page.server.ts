import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	// Already signed in → go straight through.
	if (locals.user) throw redirect(303, url.searchParams.get('redirect') ?? '/workout');
	return { redirectTo: url.searchParams.get('redirect') ?? '/workout' };
};
