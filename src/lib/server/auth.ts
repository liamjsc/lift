import { betterAuth } from 'better-auth';
import { bearer, deviceAuthorization } from 'better-auth/plugins';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { getRequestEvent } from '$app/server';
import { env } from '$env/dynamic/private';
import { db } from './db';
import { account, deviceCode, session, user, verification } from './db/schema';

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

export const auth = betterAuth({
	baseURL: env.BETTER_AUTH_URL,
	secret: env.BETTER_AUTH_SECRET,
	database: drizzleAdapter(db, {
		provider: 'pg',
		schema: { user, session, account, verification, deviceCode }
	}),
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
			expiresIn: '15m',
			interval: '5s',
			// CLI opens this (+ ?user_code=…) in the browser to approve.
			verificationUri: `${env.BETTER_AUTH_URL}/device`
		}),
		bearer(),
		sveltekitCookies(getRequestEvent)
	]
});

export type Auth = typeof auth;
