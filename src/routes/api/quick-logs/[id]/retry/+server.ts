import { error, json } from '@sveltejs/kit';
import { retryQuickLog } from '$lib/server/quickLog';
import type { RequestHandler } from './$types';

/** POST /api/quick-logs/:id/retry queues a fresh attempt for a failed log. */
export const POST: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	const log = await retryQuickLog(locals.user.id, params.id);
	if (log === 'missing') return json({ error: 'quick_log_not_found' }, { status: 404 });
	if (log === 'not_failed') return json({ error: 'quick_log_not_failed', problems: ['only a failed log can be retried'] }, { status: 409 });
	return json({ log });
};
