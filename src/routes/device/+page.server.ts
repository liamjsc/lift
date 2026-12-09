import { redirect } from '@sveltejs/kit';
import { DEVICE_GRANT_SCOPES, loadDeviceRequest } from '$lib/server/device';
import { describeScopes } from '$lib/server/scopes';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url, setHeaders }) => {
	setHeaders({ 'x-frame-options': 'DENY', 'content-security-policy': "frame-ancestors 'none'" });
	const userCode = url.searchParams.get('user_code') ?? '';
	if (!locals.user) {
		const dest = `/device${userCode ? `?user_code=${encodeURIComponent(userCode)}` : ''}`;
		throw redirect(303, `/login?redirect=${encodeURIComponent(dest)}`);
	}
	return {
		userCode,
		request: userCode ? await loadDeviceRequest(userCode) : null,
		scopes: describeScopes(DEVICE_GRANT_SCOPES),
		who: locals.user.name ?? locals.user.email ?? 'your account'
	};
};
