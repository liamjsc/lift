import { betterAuth } from 'better-auth';
import { bearer, deviceAuthorization, jwt, mcp } from 'better-auth/plugins';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { getRequestEvent } from '$app/server';
import { env } from '$env/dynamic/private';
import { db } from './db';
import {
	account,
	deviceCode,
	jwks,
	oauthAccessToken,
	oauthApplication,
	oauthConsent,
	rateLimit,
	session,
	user,
	verification
} from './db/schema';
import { deviceClientName } from './device';
import { LIFT_SCOPES, OAUTH_SCOPES } from './scopes';

/**
 * Better Auth (Phase 4b) — Discord OAuth, self-hosted on Neon via the Drizzle adapter.
 *
 * Key choices:
 *  - Adopts the EXISTING `user` table (id is a uuid). `generateId: false` lets Postgres
 *    generate ids via the columns' `defaultRandom()`, so auth users + the `account`/`session`/
 *    `verification` rows all stay uuid — matching the workout tables' FKs to `user.id`.
 *  - Discord email is verified, so we trust it for account linking.
 *  - Google is a ~5-line add here later; all workout data already FKs internal `user.id`.
 */
if (!db) throw new Error('DATABASE_URL not configured — auth requires a database');

const mcpOptions = {
	loginPage: '/login',
	resource: `${env.BETTER_AUTH_URL}/mcp`,
	// The authorization-server metadata spreads this in, though MCPOptions doesn't declare it.
	// Clients request what `scopes_supported` lists, so new connectors ask for the lift scopes.
	metadata: { scopes_supported: OAUTH_SCOPES },
	oidcConfig: {
		loginPage: '/login',
		consentPage: '/oauth/consent',
		allowDynamicClientRegistration: true,
		scopes: [...LIFT_SCOPES],
		metadata: { scopes_supported: OAUTH_SCOPES }
	}
};

export const auth = betterAuth({
	// Multi-origin (2026-07-18): lift answers on BOTH lift-cyan.vercel.app (canonical for MCP
	// connectors + device pairing) and lift.weathertop.dev. Better Auth derives its route gate
	// (isAuthPath) AND the OAuth redirect_uri from baseURL — so a SINGLE pinned origin makes every
	// /api/auth/* route 404 on the OTHER domain, and even past that the redirect_uri + state cookie
	// would land on a different origin than the callback, breaking Discord login. A DYNAMIC baseURL
	// resolves per request to the requesting origin when it's allow-listed, keeping each login
	// flow's state cookie + callback on ONE origin. Requests to lift-cyan resolve to lift-cyan
	// exactly as before (connectors unaffected); allowedHosts are auto-added to trustedOrigins for
	// CSRF, so no separate trustedOrigins list is needed. The env.BETTER_AUTH_URL literals below
	// (device verificationUri, MCP resource) stay pinned to lift-cyan so connector/pairing URLs
	// don't churn. See brain-roadmap weathertop-dns migration plan.
	baseURL: {
		allowedHosts: ['lift-cyan.vercel.app', 'lift.weathertop.dev'],
		fallback: env.BETTER_AUTH_URL
	},
	secret: env.BETTER_AUTH_SECRET,
	database: drizzleAdapter(db, {
		provider: 'pg',
		schema: {
			user,
			session,
			account,
			verification,
			deviceCode,
			jwks,
			oauthApplication,
			oauthAccessToken,
			oauthConsent,
			rateLimit
		}
	}),
	// Counters in Postgres, shared by every serverless instance; in memory each instance kept its
	// own. Production only (Better Auth's default), keyed by client IP and path.
	rateLimit: { storage: 'database' },
	socialProviders: {
		discord: {
			clientId: env.DISCORD_CLIENT_ID ?? '',
			clientSecret: env.DISCORD_CLIENT_SECRET ?? ''
		}
	},
	account: {
		accountLinking: { enabled: true, trustedProviders: ['discord'] }
	},
	advanced: {
		// Our uuid columns use defaultRandom(); let the DB mint ids instead of Better Auth.
		database: { generateId: false }
	},
	// Phase 4c agent pairing: `deviceAuthorization` implements the RFC 8628 device grant
	// (CLI → browser approval → CLI polls for a session token). `bearer` lets that token
	// authenticate API calls. `sveltekitCookies` MUST stay last.
	plugins: [
		deviceAuthorization({
			// Only lift's own CLI may pair. The token it gets is a full session, so codes stay
			// short-lived and /device names the client before the user approves.
			validateClient: (clientId) => deviceClientName(clientId) !== null,
			expiresIn: '15m',
			interval: '5s',
			// CLI opens this (+ ?user_code=…) in the browser to approve.
			verificationUri: `${env.BETTER_AUTH_URL}/device`
		}),
		bearer(),
		// The OIDC provider (below, via mcp) signs tokens with the `jwt` plugin's key pair
		// (stored in the `jwks` table) and serves the JWKS endpoint.
		jwt(),
		// MCP server (2026-07-01): turns Better Auth into an OAuth 2.1 provider so ANY Claude
		// client (claude.ai connector or Claude Code) can add lift and act for its user. Built
		// on the OIDC provider — Dynamic Client Registration (claude.ai registers itself),
		// auth-code + PKCE, opaque access tokens in `oauth_access_token`. `loginPage` is the
		// existing Discord sign-in; `resource` is the MCP endpoint clients get a token for.
		// The plugin only shows `consentPage` when the request says `prompt=consent`, so
		// hooks.server.ts adds that until the user has approved the client for those scopes.
		mcp(mcpOptions),
		// sveltekitCookies MUST stay last.
		sveltekitCookies(getRequestEvent)
	]
});

export type Auth = typeof auth;
