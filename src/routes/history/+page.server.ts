import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

// History became the Progress page (2026-07-05); the session log lives at its bottom.
// Sub-routes (/history/[id], /history/exercise/[id]) still serve the detail views.
export const load: PageServerLoad = async () => {
	throw redirect(301, '/progress');
};
