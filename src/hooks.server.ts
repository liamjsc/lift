import { building } from '$app/environment';
import { svelteKitHandler } from 'better-auth/svelte-kit';
import { oAuthDiscoveryMetadata, oAuthProtectedResourceMetadata } from 'better-auth/plugins';
import { auth } from '$lib/server/auth';
import type { Handle } from '@sveltejs/kit';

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
	if (!building) {
		const path = event.url.pathname;
		if (path === '/.well-known/oauth-authorization-server') {
			return oAuthDiscoveryMetadata(auth)(event.request);
		}
		if (path === '/.well-known/oauth-protected-resource' || path.startsWith('/.well-known/oauth-protected-resource/')) {
			return oAuthProtectedResourceMetadata(auth)(event.request);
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
	}
	return svelteKitHandler({ auth, event, resolve, building });
};
