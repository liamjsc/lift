import type { LayoutServerLoad } from './$types';

// Expose the signed-in user (name + avatar) so the layout can render the nav + account menu.
export const load: LayoutServerLoad = async ({ locals }) => ({
	user: locals.user
		? { name: locals.user.name ?? locals.user.email ?? '', image: locals.user.image ?? null }
		: null
});
