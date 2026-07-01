import type { LayoutServerLoad } from './$types';

// Expose just whether someone is signed in, so the root layout can decide to render the app nav.
export const load: LayoutServerLoad = async ({ locals }) => ({
	user: locals.user ? { name: locals.user.name ?? locals.user.email ?? '' } : null
});
