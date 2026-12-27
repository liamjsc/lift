import { error, json } from '@sveltejs/kit';
import { isDateString } from '$lib/server/meals';
import { createQuickLog, listQuickLogs, validateQuickLogInput } from '$lib/server/quickLog';
import { todayString } from '$lib/server/workout';
import type { RequestHandler } from './$types';

/**
 * Quick log, the in-app "type what you ate" box. Session-authed and scoped to the user.
 *
 *   GET  /api/quick-logs?date=  that day's logs with their status, oldest first
 *   POST /api/quick-logs        { kind: "nutrition", text, date } stores the log and starts Claude
 *
 * The answer comes back before Claude's does, so a new log is `pending`, or `failed` when the user
 * is past the day's cap. Agents estimate macros themselves and log through /api/meals instead.
 */

export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	const date = url.searchParams.get('date') ?? todayString();
	if (!isDateString(date)) return json({ error: 'invalid_date', problems: ['"date" must be YYYY-MM-DD'] }, { status: 400 });
	return json({ date, logs: await listQuickLogs(locals.user.id, date) });
};

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	const body = await request.json().catch(() => null);
	const v = validateQuickLogInput(body);
	if ('problems' in v) return json({ error: 'invalid_quick_log', problems: v.problems }, { status: 400 });
	const log = await createQuickLog(locals.user.id, v.input.kind, v.input.text, v.input.date);
	return json({ log }, { status: 201 });
};
