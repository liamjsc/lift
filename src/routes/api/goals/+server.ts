import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getGoals, setGoals, validateGoalsInput } from '$lib/server/dashboard';

/**
 * Agent-facing weekly-goals API (the dashboard rings' target line). The fitness brain owns these:
 * it sets per-Big-6 weekly set targets from the current program/phase. Authenticates via the
 * Better Auth session — cookie (browser) or `Authorization: Bearer <session token>` (agent) —
 * exactly like /api/workouts. Scoped to the authenticated user.
 *
 *   GET  /api/goals  → current targets (explicit rows merged over in-app defaults)
 *   POST /api/goals  → set targets for one or more Big-6 groups: { "goals": { "Chest": 14, … } }
 */

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	const goals = await getGoals(locals.user.id);
	return json({ goals });
};

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		throw error(400, 'invalid JSON body');
	}
	const validated = validateGoalsInput(body);
	if ('problems' in validated) {
		return json(
			{ error: 'invalid_goals', problems: validated.problems, schema: '/llms.txt' },
			{ status: 400 }
		);
	}
	const goals = await setGoals(locals.user.id, validated.goals);
	return json({ goals });
};
