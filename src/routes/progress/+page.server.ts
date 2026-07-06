import { redirect, fail } from '@sveltejs/kit';
import { getProgress } from '$lib/server/progress';
import { todayString } from '$lib/server/workout';
import { logActivity, listActivityTypes, validateActivityInput } from '$lib/server/activity';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) throw redirect(303, '/login?redirect=/progress');
	const progress = await getProgress(locals.user.id);
	const activityTypes = await listActivityTypes(locals.user.id);
	return { progress, today: todayString(), activityTypes };
};

export const actions: Actions = {
	// Quick-log a non-lifting activity session ("Hoops") straight into completed history.
	logActivity: async ({ request, locals }) => {
		if (!locals.user) throw redirect(303, '/login?redirect=/progress');
		const form = await request.formData();
		const v = validateActivityInput({
			type: form.get('type'),
			date: form.get('date') || undefined,
			durationMin: form.get('durationMin') || undefined,
			notes: form.get('notes') || undefined
		});
		if ('problems' in v) return fail(400, { problems: v.problems });
		const r = await logActivity(locals.user.id, v.input, 'manual');
		return { logged: r.logged, duplicate: !r.logged };
	}
};
