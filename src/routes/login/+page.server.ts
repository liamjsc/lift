import { redirect } from '@sveltejs/kit';
import { safeRedirect } from '$lib/server/redirect';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const redirectTo = safeRedirect(url.searchParams.get('redirect'));
	// Already signed in → go straight through.
	if (locals.user) throw redirect(303, redirectTo);
	return { redirectTo };
};
