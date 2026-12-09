import { building } from '$app/environment';
import { svelteKitHandler } from 'better-auth/svelte-kit';
import { oAuthDiscoveryMetadata, oAuthProtectedResourceMetadata } from 'better-auth/plugins';
import { auth } from '$lib/server/auth';
import { crossSiteRefusal } from '$lib/server/crossSite';
import { hasConsent } from '$lib/server/oauth';
import { parseScopes } from '$lib/server/scopes';
import { text, type Handle } from '@sveltejs/kit';

/**
 * Resolve the Better Auth session into `locals` for every request, then let Better Auth's
 * SvelteKit handler own the `/api/auth/*` routes (and pass everything else through).
 *
 * The two root `.well-known/*` docs are served here (not as routes) because MCP/OAuth clients
 * fetch them at the origin root (RFC 8414 / RFC 9728), and SvelteKit ignores dot-prefixed route
 * dirs. `oAuthProtectedResourceMetadata` tells a client "to use /mcp, get a token from THIS auth
 * server"; `oAuthDiscoveryMetadata` is that auth server's endpoint map (authorize/token/register).
 */
export const handle: Handle = async ({ event, resolve }) => {
	const refusal = crossSiteRefusal({
		method: event.request.method,
		path: event.url.pathname,
		origin: event.request.headers.get('origin'),
		contentType: event.request.headers.get('content-type'),
		selfOrigin: event.url.origin
	});
	if (refusal === 403) return text('Cross-site request refused', { status: 403 });
	if (refusal === 415) return text('Send the body as application/json', { status: 415 });
	if (!building) {
		const path = event.url.pathname;
		if (path === '/.well-known/oauth-authorization-server') {
			return oAuthDiscoveryMetadata(auth)(event.request);
		}
		if (path === '/.well-known/oauth-protected-resource' || path.startsWith('/.well-known/oauth-protected-resource/')) {
			return protectedResourceMetadata(event.request, event.url.origin);
		}
		// better-auth's mcp plugin advertises jwks_uri at /api/auth/mcp/jwks, but the jwt plugin
		// registers the keys at /api/auth/jwks — alias the advertised path so clients that
		// validate the JWKS during connect don't 404 and hang at "Connecting…".
		if (path === '/api/auth/mcp/jwks') {
			return auth.handler(new Request(new URL('/api/auth/jwks', event.url.origin), event.request));
		}
	}
	if (!building) {
		const data = await auth.api.getSession({ headers: event.request.headers });
		event.locals.session = data?.session ?? null;
		event.locals.user = data?.user ?? null;
		if (event.url.pathname === '/api/auth/mcp/authorize' && event.request.method === 'GET') {
			// Better Auth reads a repeated key as an array, so `prompt=consent&prompt=consent` would
			// look like consent here and like no prompt there. Refuse any repeat.
			const keys = [...event.url.searchParams.keys()];
			if (new Set(keys).size !== keys.length) {
				return text('Repeated query parameters are not allowed', { status: 400 });
			}
			const consentGate = await requireConsent(event.url, event.locals.user?.id);
			if (consentGate) return auth.handler(new Request(consentGate, event.request));
		}
	}
	return svelteKitHandler({ auth, event, resolve, building });
};

/**
 * Better Auth's MCP authorize issues a code to the client's redirect URI at once unless the
 * request carries `prompt=consent`. Returns the authorize URL with that set, so the user sees
 * /oauth/consent, unless they already approved this client for these scopes. A signed-out user
 * always gets it: the plugin resumes this request after sign-in without passing through here.
 */
async function requireConsent(url: URL, userId: string | undefined): Promise<URL | null> {
	const clientId = url.searchParams.get('client_id');
	if (!clientId) return null;
	const requested = parseScopes(url.searchParams.get('scope') || 'openid');
	if (userId && (await hasConsent(userId, clientId, requested))) return null;
	const gated = new URL(url);
	gated.searchParams.set('prompt', 'consent');
	return gated;
}

/**
 * RFC 9728 metadata naming this host's /mcp as the resource. A client checks that `resource`
 * matches the URL it connected to, so each host names itself; Better Auth only allows one fixed
 * value. On lift-cyan, where the live connectors are, the output is what it was before.
 */
async function protectedResourceMetadata(request: Request, origin: string): Promise<Response> {
	const res = await oAuthProtectedResourceMetadata(auth)(request);
	const headers = new Headers(res.headers);
	headers.delete('content-length');
	const metadata = { ...(await res.json()), resource: `${origin}/mcp` };
	return new Response(JSON.stringify(metadata), { status: res.status, headers });
}
