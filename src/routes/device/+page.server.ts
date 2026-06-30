import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const userCode = url.searchParams.get('user_code') ?? '';
	if (!locals.user) {
		const dest = `/device${userCode ? `?user_code=${encodeURIComponent(userCode)}` : ''}`;
		throw redirect(303, `/login?redirect=${encodeURIComponent(dest)}`);
	}
	return { userCode, who: locals.user.name ?? locals.user.email ?? 'your account' };
};
