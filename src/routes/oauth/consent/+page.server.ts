import { error, redirect } from '@sveltejs/kit';
import { auth } from '$lib/server/auth';
import { clientRegisteredAt, loadConsentRequest } from '$lib/server/oauth';
import { describeScopes, effectiveScopes } from '$lib/server/scopes';
import type { Actions, PageServerLoad } from './$types';

/**
 * Approve-or-deny screen for an MCP client. Better Auth redirects here with `consent_code` when
 * authorize runs with `prompt=consent` (hooks.server.ts sets it until the user approves a client).
 * The redirect host comes from the stored request, not the query, so it is the host the code
 * would actually go to.
 */
export const load: PageServerLoad = async ({ locals, url, setHeaders }) => {
	setHeaders({
		'cache-control': 'no-store',
		'x-frame-options': 'DENY',
		'content-security-policy': "frame-ancestors 'none'"
	});
	if (!locals.user) throw redirect(303, `/login?redirect=${encodeURIComponent(url.pathname + url.search)}`);
	const consentCode = url.searchParams.get('consent_code') ?? '';
	const req = await loadConsentRequest(consentCode, locals.user.id);
	if (!req) throw error(400, 'This authorization request is invalid or has expired. Start again from the app.');
	return {
		consentCode,
		clientName: req.clientName,
		redirectHost: new URL(req.redirectURI).host,
		// What the token will be able to do, which for a client registered before scopes were
		// enforced is full access even when it asks only for OIDC scopes.
		scopes: describeScopes(effectiveScopes(req.scopes, await clientRegisteredAt(req.clientId))),
		who: locals.user.name ?? locals.user.email ?? 'your account'
	};
};

async function decide(accept: boolean, request: Request, userId: string | undefined) {
	const consentCode = String((await request.formData()).get('consent_code') ?? '');
	const req = userId ? await loadConsentRequest(consentCode, userId) : null;
	if (!req) throw error(400, 'This authorization request is invalid or has expired.');
	const { redirectURI } = await auth.api.oAuthConsent({
		body: { accept, consent_code: consentCode },
		headers: request.headers
	});
	const target = new URL(redirectURI);
	if (!accept && req.state) target.searchParams.set('state', req.state);
	throw redirect(303, target.toString());
}

export const actions: Actions = {
	approve: ({ request, locals }) => decide(true, request, locals.user?.id),
	deny: ({ request, locals }) => decide(false, request, locals.user?.id)
};
