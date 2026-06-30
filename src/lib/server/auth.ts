import { betterAuth } from 'better-auth';
import { bearer } from 'better-auth/plugins';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { getRequestEvent } from '$app/server';
import { env } from '$env/dynamic/private';
import { db } from './db';
import { account, session, user, verification } from './db/schema';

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
		schema: { user, session, account, verification }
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
	// `bearer` lets an agent authenticate with `Authorization: Bearer <session token>` instead
	// of a cookie (Phase 4c). `sveltekitCookies` MUST stay last.
	plugins: [bearer(), sveltekitCookies(getRequestEvent)]
});

export type Auth = typeof auth;
