import { building } from '$app/environment';
import { svelteKitHandler } from 'better-auth/svelte-kit';
import { auth } from '$lib/server/auth';
import type { Handle } from '@sveltejs/kit';

/**
 * Resolve the Better Auth session into `locals` for every request, then let Better Auth's
 * SvelteKit handler own the `/api/auth/*` routes (and pass everything else through).
 */
export const handle: Handle = async ({ event, resolve }) => {
	if (!building) {
		const data = await auth.api.getSession({ headers: event.request.headers });
		event.locals.session = data?.session ?? null;
		event.locals.user = data?.user ?? null;
	}
	return svelteKitHandler({ auth, event, resolve, building });
};
