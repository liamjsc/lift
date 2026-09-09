import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	listMealDays,
	logMeals,
	validateMealInput,
	NUTRITION_TARGETS,
	type MealInput
} from '$lib/server/meals';
import { todayString } from '$lib/server/workout';

/**
 * Meal log API — plain-language macro tracking. Session/bearer-authed exactly like /api/goals and
 * /api/import, scoped to the authenticated user.
 *
 *   GET  /api/meals?from=&to=  → days (newest first), each with its meals + totals, plus targets
 *   POST /api/meals            → log one meal or a batch
 *
 * The CALLER owns the macro estimate: lift stores the user's raw words in `description` and the
 * agent's numbers alongside them. There is no food database here and no lookup — an omitted macro
 * stays null rather than being guessed at.
 */

const MAX_BATCH = 100;

export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	const to = url.searchParams.get('to') ?? url.searchParams.get('from') ?? todayString();
	const from = url.searchParams.get('from') ?? to;
	for (const [name, v] of [
		['from', from],
		['to', to]
	] as const) {
		if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) {
			return json(
				{ error: 'invalid_range', problems: [`"${name}" must be YYYY-MM-DD`] },
				{ status: 400 }
			);
		}
	}
	const days = await listMealDays(locals.user.id, { from, to });
	return json({ from, to, days, targets: NUTRITION_TARGETS });
};

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		throw error(400, 'invalid JSON body');
	}
	const raw = (body as Record<string, unknown>)?.meals ?? (body as Record<string, unknown>)?.entries ?? [body];
	if (!Array.isArray(raw) || raw.length === 0) {
		return json(
			{ error: 'invalid_meals', problems: ['"meals" must be a non-empty array'] },
			{ status: 400 }
		);
	}
	if (raw.length > MAX_BATCH) {
		return json(
			{ error: 'invalid_meals', problems: [`"meals" is capped at ${MAX_BATCH} per call`] },
			{ status: 400 }
		);
	}
	const problems: string[] = [];
	const inputs: MealInput[] = [];
	raw.forEach((m, i) => {
		const v = validateMealInput(m);
		if ('problems' in v) problems.push(...v.problems.map((p) => `meals[${i}]: ${p}`));
		else inputs.push(v.input);
	});
	if (problems.length) return json({ error: 'invalid_meals', problems }, { status: 400 });

	try {
		const r = await logMeals(locals.user.id, inputs, 'agent');
		return json({ logged: r.logged, mealIds: r.mealIds, url: '/meals' }, { status: 201 });
	} catch (e) {
		console.error('[api/meals] POST', e);
		throw error(500, e instanceof Error ? e.message : 'failed');
	}
};
