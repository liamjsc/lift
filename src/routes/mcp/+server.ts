import { createMcpHandler, getPublicOrigin, withMcpAuth } from 'mcp-handler';
import { requireScopes, type ServerContext } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { auth } from '$lib/server/auth';
import { DEVICE_GRANT_SCOPES } from '$lib/server/device';
import { clientRegisteredAt } from '$lib/server/oauth';
import { effectiveScopes, parseScopes, type LiftAccess } from '$lib/server/scopes';
import {
	createUpcomingWorkout,
	getUpcomingWorkout,
	clearUpcomingWorkout,
	validateUpcomingSpec,
	importHistory,
	validateImportSpec,
	UnresolvedExercisesError,
	UpcomingExistsError
} from '$lib/server/workout';
import {
	listRegimens,
	getTemplate,
	createRegimen,
	updateRegimen,
	createTemplate,
	validateTemplateSpec,
	updateTemplate,
	validateTemplatePatch,
	deleteTemplate,
	nudgeTemplate,
	reorderTemplates,
	loadTemplate
} from '$lib/server/templates';
import { getGoals, setGoals, validateGoalsInput } from '$lib/server/dashboard';
import { findExercises } from '$lib/server/exercises';
import { parseExerciseQuery } from '$lib/exerciseQuery';
import { BIG6 } from '$lib/muscles';
import { getReviewSessions } from '$lib/server/history';
import { logActivity, validateActivityInput } from '$lib/server/activity';
import { logFreeform, validateFreeformInput } from '$lib/server/freeform';
import {
	logMeals,
	listMealDays,
	updateMeal,
	deleteMeal,
	validateMealInput,
	validateMealPatch,
	NUTRITION_TARGETS,
	type MealInput
} from '$lib/server/meals';

/**
 * MCP server (M1, 2026-07-01). Streamable-HTTP MCP endpoint at `/mcp` so any Claude client can add
 * lift as a connector and drive the user's training. Each tool is a thin proxy to the same
 * `$lib/server/*` functions the REST API uses — no business logic is reimplemented here. The server
 * `instructions` carry the onboarding + coaching *behavior* (the connector's equivalent of the
 * copilot skill), so a connected agent knows to onboard a new user and own progression.
 *
 * Auth: `withMcpAuth` challenges unauthenticated calls (401 → resource-metadata pointer → DCR +
 * auth-code/PKCE), then validates the bearer via Better Auth's `getMcpSession`; the resolved
 * `user.id` reaches each tool through `ctx.http.authInfo.extra.userId`. M3 (2026-07-22) widened
 * the check: a bearer that isn't an OIDC-minted MCP token falls back to `getSession`, so the RFC 8628
 * device-grant session token (lift-agent.mjs / the `lift-mcp` stdio bridge) authenticates `/mcp`
 * exactly like it already does `/api/*` — one token, both surfaces.
 *
 * Scopes: each tool declares `read` or `write` and needs `lift.read` or `lift.write`; a call
 * without it gets a 403 `insufficient_scope` challenge. A device-grant session is the user's own
 * login, so it holds both. See `effectiveScopes` for connectors registered before scopes existed.
 */

const INSTRUCTIONS = `You are connected to **lift**, the user's strength-training app, as their training copilot. You set lift up from whatever the user already has, keep their plan current, and help them progress. lift is where they tap through the actual workout; you plan and progress it.

FIRST, orient: call get_sessions and list_regimens to see whether they've used lift before.

ONBOARDING — if they have little/no history or no active regimen, offer to import their training. Ask where it lives (another app's export like Strong/Hevy/FitBod, Apple Health, a spreadsheet, notes, or just what they tell you) and TRANSLATE it into lift's shape yourself — never make them reformat:
- import_workouts: their PAST training becomes history (each entry needs a date) — lifting workouts as exercises+sets, non-lifting history (runs, hoops) as activity entries, and lifting days they can only describe loosely as freeform entries (muscleGroups + intensity), all in the same batch.
- create_regimen + create_template: their current plan as one active regimen of named templates ("Mon – Chest & Delts"); each template exercise is a fixed target sets×reps@weight (omit weight for bodyweight; supersetGroup pairs A1/A2).
- set_goals: weekly set targets per Big-6 group if you know their volume plan.
Always resolve exercise names with search_exercises first — unknown names are rejected with suggestions.

ONGOING — you own progression. The template is the baseline: reps are fixed and WEIGHT is the lever. Read new sessions with get_sessions (each set carries the actuals AND the target it was loaded with). When they cleanly beat a target, nudge_template to bump the weight; hold or deload on an off day; never over-react to one session. To restructure a day (swap/add/remove exercises, re-pair supersets, rename), update_template edits it in place. Queue their next workout with load_template.

ACTIVITIES — non-lifting exercise ("Hoops", "Running", "Stretching") is its own classification: log_activity records it straight to history and the frequency calendar (no exercises/sets). When the user mentions they played/ran/stretched, log it with their usual class name — reuse their existing spelling (get_sessions shows it as activityType) so classes stay consistent. Activity days are context for coaching (fatigue, conditioning), not progression events.

FREEFORM LIFTING — when they lifted but don't have the sets and reps ("did pull-ups and curls last night, biceps and upper back, felt great"), do NOT push them to reconstruct numbers and do NOT log it as an activity (that classification means non-lifting). Call log_activity with muscleGroups instead of type: the Big-6 groups worked plus intensity light|medium|heavy — **default to medium unless they say otherwise**. Everyday words resolve ("biceps"/"lats"/"quads"), and the exercises they named belong in notes. It lands as a completed LIFT day and counts a flat 3 sets per group toward that week's tracking — intensity is a recorded label for you to read, NOT set math, so nothing scales off a number the user never gave. get_sessions returns muscleGroups + intensity. Treat these as real work with unknown load — never a progression event (there are no targets to compare) and never a rest day.

MEALS / MACROS — the user tells you what they ate in plain English; YOU turn it into numbers. lift has NO food database and does NO lookup: log_meals stores their exact words alongside the calories + protein/carbs/fat grams **you** estimate, so the estimate is yours to own and yours to revise. Log as they mention it (one entry per meal or snack; "slot" is a free-text label — "breakfast", "midnight snack"), estimate from typical portions when they are vague ("not-huge plate of chicken, potatoes and broccoli"), and put the itemized breakdown in "items" so a later correction has something to work from. Never interrogate them for grams or brands — a rough estimate logged beats a precise one they never gave. get_meals reads a date range with per-day totals against their targets; update_meal revises an estimate (or the description) and delete_meal removes a mis-log. Repeat log_meals calls ADD entries — they are NOT idempotent, so check get_meals before re-logging a day.

Weights are in pounds. Be honest and specific. Keep the user's durable profile (goals, injuries, equipment, preferences) in your own notes and read it to coach — lift stores the plan and the log, not the profile.`;

// ---- helpers -------------------------------------------------------------------------------
function uid(ctx: ServerContext): string {
	const u = ctx.http?.authInfo?.extra?.userId;
	if (typeof u !== 'string') throw new Error('unauthenticated');
	return u;
}
const ok = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data) }] });
const fail = (data: unknown) => ({
	content: [{ type: 'text' as const, text: JSON.stringify(data) }],
	isError: true as const
});
type ToolResult = ReturnType<typeof ok> | ReturnType<typeof fail>;

// ---- shared zod pieces ---------------------------------------------------------------------
const zSet = z.object({
	weight: z.number().nullable().optional().describe('pounds; omit/null for bodyweight'),
	reps: z.number().int().nullable().optional()
});
const zExercise = z.object({
	name: z.string().describe('exercise name — resolved via the catalog + aliases'),
	sets: z.array(zSet).describe('one entry per set')
});

const mcpHandler = createMcpHandler(
	(server) => {
		const tool = <S extends z.ZodRawShape>(
			access: LiftAccess,
			name: string,
			description: string,
			shape: S,
			run: (args: z.infer<z.ZodObject<S>>, userId: string) => Promise<ToolResult>
		) =>
			server.registerTool(
				name,
				{ description, inputSchema: z.object(shape), scopeChallenge: requireScopes(`lift.${access}`) },
				(args, ctx) => run(args, uid(ctx))
			);

		// ----- catalog -----
		tool(
			'read',
			'search_exercises',
			"Search the lift exercise catalog to resolve or disambiguate an exercise name before writing a workout or template, or to list exercises by muscle and push/pull. Returns canonical names with their muscles, force, and the user's usedCount (sessions in the last year), lastUsed, and starred.",
			{
				query: z
					.string()
					.optional()
					.describe('Partial or full exercise name, e.g. "incline press", or a muscle word like "rhomboids"'),
				group: z.enum(BIG6).optional().describe('Big-6 group; matches primary or secondary muscle, primary first'),
				muscle: z
					.string()
					.optional()
					.describe('specific muscle(s), comma-separated, e.g. "lats" or "middle back, traps"; synonyms like "upper back" work'),
				force: z.enum(['push', 'pull', 'static']).optional()
			},
			async (args, userId) => {
				const parsed = parseExerciseQuery({ q: args.query, group: args.group, muscle: args.muscle, force: args.force });
				if ('problems' in parsed) return fail({ error: 'invalid_search', problems: parsed.problems });
				return ok({ results: await findExercises(userId, parsed.query) });
			}
		);

		// ----- read the user's training -----
		tool(
			'read',
			'get_sessions',
			"Read the user's recent COMPLETED sessions with per-set ACTUALS and the prescription TARGET (+ the template each came from). Use this to see prior training and to decide progression nudges.",
			{
				since: z.string().optional().describe('YYYY-MM-DD — only sessions on/after this date'),
				limit: z.number().int().optional().describe('max sessions (default 10)')
			},
			async (args, userId) =>
				ok({
					sessions: await getReviewSessions(userId, {
						since: args.since as string | undefined,
						limit: args.limit as number | undefined
					})
				})
		);

		// ----- onboarding: import past workouts -----
		tool(
			'write',
			'import_workouts',
			"Import the user's PAST training as completed history (onboarding). You translate their data (from any source) into this shape. THREE entry kinds, freely mixed in one batch: lifting workouts carry exercises+sets; non-lifting history (runs, hoops) are activity entries; a lifting day whose sets/reps were never recorded is a freeform entry (muscleGroups + intensity). Idempotent per (date,title) / (date,activity) / (date,muscleGroups); pass replace:true to overwrite.",
			{
				replace: z.boolean().optional(),
				workouts: z
					.array(
						z.object({
							date: z.string().describe('YYYY-MM-DD — the day it happened (required)'),
							title: z.string().optional(),
							exercises: z
								.array(zExercise)
								.optional()
								.describe('lifting workout — omit for an activity entry'),
							activity: z
								.string()
								.optional()
								.describe('non-lifting class, e.g. "Running" — instead of exercises'),
							muscleGroups: z
								.array(z.string())
								.optional()
								.describe(
									'freeform lifting day (sets/reps unknown): Big-6 groups worked — instead of exercises'
								),
							intensity: z
								.enum(['light', 'medium', 'heavy'])
								.optional()
								.describe('freeform effort level — defaults to medium'),
							durationMin: z.number().int().optional().describe('activity length in minutes'),
							notes: z.string().optional()
						})
					)
					.describe('up to 500 workouts and 10,000 sets per call')
			},
			async (args, userId) => {
				const v = validateImportSpec(args);
				if ('problems' in v) return fail({ error: 'invalid_import', problems: v.problems });
				try {
					const r = await importHistory(userId, v.spec);
					return ok({ imported: r.imported, skipped: r.skipped, sets: r.sets });
				} catch (e) {
					if (e instanceof UnresolvedExercisesError)
						return fail({ error: 'unresolved_exercises', unresolved: e.unresolved });
					throw e;
				}
			}
		);

		// ----- activities (non-lifting sessions) -----
		tool(
			'write',
			'log_activity',
			'Log a session that has no set-by-set detail, as completed history — it shows in the session log and frequency calendar. TWO shapes: (a) pass `type` for a NON-LIFTING activity ("Hoops", "Running", "Stretching"), reusing the user\'s existing class names; (b) pass `muscleGroups` (+ optional `intensity`, default medium) for a FREEFORM LIFTING session — they lifted but don\'t have the sets/reps. Freeform lands as a lift day and feeds estimated weekly sets; an activity does not. Idempotent per (date, type) / (date, muscle groups).',
			{
				type: z
					.string()
					.optional()
					.describe(
						'NON-LIFTING activity class, e.g. "Hoops" — reuse existing spellings. Omit when passing muscleGroups.'
					),
				muscleGroups: z
					.array(z.string())
					.optional()
					.describe(
						'FREEFORM LIFTING: Big-6 groups worked (Chest, Back, Shoulders, Arms, Legs, Core); everyday words resolve ("biceps" → Arms, "lats" → Back)'
					),
				intensity: z
					.enum(['light', 'medium', 'heavy'])
					.optional()
					.describe('freeform effort level — defaults to medium'),
				title: z.string().optional().describe('freeform only; defaults to "Back + Arms — medium"'),
				date: z.string().optional().describe('YYYY-MM-DD it happened; omit for today'),
				durationMin: z.number().int().optional().describe('activity only: length in minutes'),
				notes: z
					.string()
					.optional()
					.describe('freeform: put the exercises they named here, e.g. "pull-ups, EZ-bar curls"')
			},
			async (args, userId) => {
				const a = args as Record<string, unknown>;
				// muscleGroups present → freeform LIFTING session; otherwise a non-lifting activity.
				if (a.muscleGroups != null || (a.intensity != null && a.type == null)) {
					const v = validateFreeformInput(args);
					if ('problems' in v) return fail({ error: 'invalid_freeform', problems: v.problems });
					const r = await logFreeform(userId, v.input, 'agent');
					return ok({
						sessionId: r.sessionId,
						logged: r.logged,
						kind: 'freeform',
						muscleGroups: v.input.muscleGroups,
						intensity: v.input.intensity,
						url: '/progress'
					});
				}
				const v = validateActivityInput(args);
				if ('problems' in v) return fail({ error: 'invalid_activity', problems: v.problems });
				const r = await logActivity(userId, v.input, 'agent');
				return ok({ sessionId: r.sessionId, logged: r.logged, kind: 'activity', url: '/progress' });
			}
		);

		// ----- the upcoming (one-off) workout -----
		tool(
			'write',
			'set_upcoming_workout',
			'Set the user\'s single upcoming workout, pre-filled and ready for them to Start in the app. For a one-off; for a recurring plan use templates instead.',
			{
				title: z.string().optional(),
				date: z.string().optional().describe('YYYY-MM-DD (optional hint)'),
				replace: z.boolean().optional().describe('overwrite an existing upcoming (else 409)'),
				exercises: z.array(zExercise)
			},
			async (args, userId) => {
				const v = validateUpcomingSpec(args);
				if ('problems' in v) return fail({ error: 'invalid_workout', problems: v.problems });
				try {
					const { sessionId } = await createUpcomingWorkout(userId, v.spec);
					return ok({ sessionId, status: 'planned', url: '/workout' });
				} catch (e) {
					if (e instanceof UnresolvedExercisesError)
						return fail({ error: 'unresolved_exercises', unresolved: e.unresolved });
					if (e instanceof UpcomingExistsError)
						return fail({ error: 'upcoming_exists', hint: 'pass replace:true to overwrite' });
					throw e;
				}
			}
		);
		tool(
			'read',
			'get_upcoming_workout',
			'Get the user\'s current upcoming (planned) workout, or null.',
			{},
			async (_args, userId) => ok({ upcoming: await getUpcomingWorkout(userId) })
		);
		tool(
			'write',
			'clear_upcoming_workout',
			'Clear the user\'s upcoming (planned) workout.',
			{},
			async (_args, userId) => ok({ cleared: await clearUpcomingWorkout(userId) })
		);

		// ----- regimens & templates (the plan you own) -----
		tool(
			'read',
			'list_regimens',
			"List the user's regimens (which is active) with nested templates and per-exercise targets.",
			{},
			async (_args, userId) => ok({ regimens: await listRegimens(userId) })
		);
		tool(
			'write',
			'create_regimen',
			'Create a regimen (the active plan). activate defaults true → it becomes the single active one.',
			{
				name: z.string(),
				notes: z.string().optional(),
				activate: z.boolean().optional()
			},
			async (args, userId) =>
				ok(
					await createRegimen(userId, {
						name: args.name as string,
						notes: args.notes as string | undefined,
						activate: args.activate as boolean | undefined
					})
				)
		);
		tool(
			'write',
			'update_regimen',
			'Rename a regimen, set notes, or make it the active one (isActive:true deactivates the others).',
			{
				id: z.string(),
				name: z.string().optional(),
				notes: z.string().optional(),
				isActive: z.boolean().optional()
			},
			async (args, userId) => {
				const okd = await updateRegimen(userId, args.id as string, {
					name: args.name as string | undefined,
					notes: args.notes as string | undefined,
					isActive: args.isActive as boolean | undefined
				});
				return okd ? ok({ ok: true }) : fail({ error: 'regimen_not_found' });
			}
		);
		tool(
			'write',
			'create_template',
			'Create a Workout Template under a regimen. Each exercise has a fixed target sets×reps@weight (omit weight for bodyweight; supersetGroup pairs A1/A2). Names resolve via the catalog.',
			{
				regimenId: z.string(),
				name: z.string().describe('e.g. "Mon – Chest & Delts"'),
				notes: z.string().optional(),
				exercises: z.array(
					z.object({
						name: z.string(),
						sets: z.number().int().optional().describe('target sets (default 3)'),
						reps: z.number().int().nullable().optional().describe('target reps (fixed)'),
						weight: z.number().nullable().optional().describe('target pounds; omit for bodyweight'),
						supersetGroup: z.string().optional().describe('same letter = performed back-to-back')
					})
				)
			},
			async (args, userId) => {
				const v = validateTemplateSpec(args);
				if ('problems' in v) return fail({ error: 'invalid_template', problems: v.problems });
				try {
					return ok(await createTemplate(userId, v.spec));
				} catch (e) {
					if (e instanceof UnresolvedExercisesError)
						return fail({ error: 'unresolved_exercises', unresolved: e.unresolved });
					if (e instanceof Error && e.message === 'regimen not found')
						return fail({ error: 'regimen_not_found' });
					throw e;
				}
			}
		);
		tool(
			'read',
			'get_template',
			'Get one Workout Template with its target exercises.',
			{ id: z.string() },
			async (args, userId) => {
				const t = await getTemplate(userId, args.id as string);
				return t ? ok({ template: t }) : fail({ error: 'template_not_found' });
			}
		);
		tool(
			'write',
			'update_template',
			'Structurally edit a Workout Template in place: rename, re-note, and/or REPLACE its whole exercise list (same shape as create_template). Keeps the template id and its regimen order, so past-session labels survive. For everyday target changes use nudge_template instead.',
			{
				id: z.string(),
				name: z.string().optional(),
				notes: z.string().optional(),
				exercises: z
					.array(
						z.object({
							name: z.string(),
							sets: z.number().int().optional().describe('target sets (default 3)'),
							reps: z.number().int().nullable().optional().describe('target reps (fixed)'),
							weight: z.number().nullable().optional().describe('target pounds; omit for bodyweight'),
							supersetGroup: z.string().optional().describe('same letter = performed back-to-back')
						})
					)
					.optional()
					.describe('replaces the ENTIRE exercise list — include every exercise you want to keep')
			},
			async (args, userId) => {
				const { id, ...rest } = args as Record<string, unknown>;
				const v = validateTemplatePatch(rest);
				if ('problems' in v) return fail({ error: 'invalid_template', problems: v.problems });
				try {
					const t = await updateTemplate(userId, id as string, v.patch);
					return t ? ok({ template: t }) : fail({ error: 'template_not_found' });
				} catch (e) {
					if (e instanceof UnresolvedExercisesError)
						return fail({ error: 'unresolved_exercises', unresolved: e.unresolved });
					throw e;
				}
			}
		);
		tool(
			'write',
			'delete_template',
			'Delete a Workout Template (removes it from the regimen; past sessions keep their data). To restructure one, prefer update_template.',
			{ id: z.string() },
			async (args, userId) => {
				const okd = await deleteTemplate(userId, args.id as string);
				return okd ? ok({ ok: true }) : fail({ error: 'template_not_found' });
			}
		);
		tool(
			'write',
			'nudge_template',
			'Progress a template: change per-exercise targets (weight is the lever; reps usually stay fixed). Bumps the template version. This is the everyday coaching write.',
			{
				id: z.string(),
				exercises: z.array(
					z.object({
						name: z.string(),
						weight: z.number().nullable().optional(),
						reps: z.number().int().nullable().optional(),
						sets: z.number().int().optional()
					})
				)
			},
			async (args, userId) => {
				const t = await nudgeTemplate(
					userId,
					args.id as string,
					args.exercises as { name: string; weight?: number | null; reps?: number | null; sets?: number }[]
				);
				return t ? ok({ template: t }) : fail({ error: 'template_not_found' });
			}
		);
		tool(
			'write',
			'reorder_templates',
			"Set the order of a regimen's templates (their sequence, e.g. Day A, B, C). Pass templateIds in the desired order.",
			{ regimenId: z.string(), templateIds: z.array(z.string()) },
			async (args, userId) => {
				const done = await reorderTemplates(userId, args.regimenId as string, args.templateIds as string[]);
				return done ? ok({ ok: true }) : fail({ error: 'regimen_not_found' });
			}
		);
		tool(
			'write',
			'load_template',
			"Load a template into the user's upcoming workout, pre-filled from its current baseline (replaces any existing upcoming). They open the app and tap Start.",
			{ id: z.string() },
			async (args, userId) => {
				const r = await loadTemplate(userId, args.id as string);
				return r ? ok({ sessionId: r.sessionId, status: 'planned', url: '/workout' }) : fail({ error: 'template_not_found' });
			}
		);

		// ----- meals / macros (the agent estimates; lift stores + totals) -----
		tool(
			'write',
			'log_meals',
			"Log what the user ate. YOU OWN THE MACRO ESTIMATE: lift has no food database and does no lookup — read their plain-English description and supply calories + protein/carbs/fat grams yourself. Store their OWN WORDS verbatim in `description` (that is the durable record; your macros are an estimate and are revisable with update_meal). One entry per meal or snack; `slot` is a free-text label ('breakfast', 'midnight snack'), `date` defaults to today. Estimate from typical portions rather than asking for grams. NOT idempotent — repeat calls add more entries; read get_meals first if you might be re-logging a day.",
			{
				meals: z
					.array(
						z.object({
							description: z
								.string()
								.describe("what the user said they ate, in THEIR words — kept verbatim"),
							slot: z
								.string()
								.optional()
								.describe("free-text label: 'breakfast', 'lunch', 'dessert', 'midnight snack'"),
							date: z.string().optional().describe('YYYY-MM-DD it was eaten; omit for today'),
							calories: z.number().nullable().optional().describe('your kcal estimate; null if you truly cannot say'),
							proteinG: z.number().nullable().optional().describe('protein grams — the number that matters most here'),
							carbsG: z.number().nullable().optional(),
							fatG: z.number().nullable().optional(),
							items: z
								.array(
									z.object({
										name: z.string(),
										qty: z.string().optional().describe("free text: '0.25 lb', '3', '1 cup'"),
										calories: z.number().nullable().optional(),
										proteinG: z.number().nullable().optional(),
										carbsG: z.number().nullable().optional(),
										fatG: z.number().nullable().optional()
									})
								)
								.optional()
								.describe('how you got to the totals — the itemized breakdown, so a later correction can start from it'),
							notes: z.string().optional()
						})
					)
					.describe('one or more meals, up to 100 per call')
			},
			async (args, userId) => {
				const raw = (args as { meals?: unknown[] }).meals;
				if (!Array.isArray(raw) || raw.length === 0)
					return fail({ error: 'invalid_meals', problems: ['"meals" must be a non-empty array'] });
				if (raw.length > 100)
					return fail({ error: 'invalid_meals', problems: ['"meals" is capped at 100 per call'] });
				const problems: string[] = [];
				const inputs: MealInput[] = [];
				raw.forEach((m, i) => {
					const v = validateMealInput(m);
					if ('problems' in v) problems.push(...v.problems.map((p) => `meals[${i}]: ${p}`));
					else inputs.push(v.input);
				});
				if (problems.length) return fail({ error: 'invalid_meals', problems });
				const r = await logMeals(userId, inputs, 'agent');
				return ok({ logged: r.logged, mealIds: r.mealIds, url: '/meals' });
			}
		);
		tool(
			'read',
			'get_meals',
			"Read the user's logged meals for a date range, grouped by day with per-day totals (calories + protein/carbs/fat) and their daily targets. Use it before re-logging a day (log_meals is not idempotent), to answer 'how much protein have I had?', and to find the mealId to correct.",
			{
				from: z.string().optional().describe('YYYY-MM-DD start of range; defaults to `to`'),
				to: z.string().optional().describe('YYYY-MM-DD end of range; defaults to today')
			},
			async (args, userId) => {
				const a = args as { from?: string; to?: string };
				for (const [name, v] of [['from', a.from], ['to', a.to]] as const) {
					if (v != null && !/^\d{4}-\d{2}-\d{2}$/.test(v))
						return fail({ error: 'invalid_range', problems: [`"${name}" must be YYYY-MM-DD`] });
				}
				const days = await listMealDays(userId, { from: a.from, to: a.to });
				return ok({ days, targets: NUTRITION_TARGETS });
			}
		);
		tool(
			'write',
			'update_meal',
			"Correct a logged meal (get its id from get_meals). Only the fields you send change; send null to CLEAR a macro. Revising your own estimate is the normal case — the description is what the user said, so only change it if they correct the food itself.",
			{
				id: z.string().describe('mealId from get_meals'),
				description: z.string().optional(),
				slot: z.string().nullable().optional(),
				date: z.string().optional().describe('YYYY-MM-DD — move it to another day'),
				calories: z.number().nullable().optional(),
				proteinG: z.number().nullable().optional(),
				carbsG: z.number().nullable().optional(),
				fatG: z.number().nullable().optional(),
				notes: z.string().nullable().optional()
			},
			async (args, userId) => {
				const { id, ...rest } = args as Record<string, unknown>;
				const v = validateMealPatch(rest);
				if ('problems' in v) return fail({ error: 'invalid_meal', problems: v.problems });
				const meal = await updateMeal(userId, id as string, v.patch);
				return meal ? ok({ meal, url: '/meals' }) : fail({ error: 'meal_not_found' });
			}
		);
		tool(
			'write',
			'delete_meal',
			'Delete a logged meal (get its id from get_meals) — mis-logged, or logged twice. To fix numbers, prefer update_meal.',
			{ id: z.string().describe('mealId from get_meals') },
			async (args, userId) => {
				const deleted = await deleteMeal(userId, args.id as string);
				return deleted ? ok({ deleted: true }) : fail({ error: 'meal_not_found' });
			}
		);

		// ----- goals (dashboard rings) -----
		tool(
			'read',
			'get_goals',
			'Get the current weekly set targets per Big-6 muscle group (defaults merged).',
			{},
			async (_args, userId) => ok({ goals: await getGoals(userId) })
		);
		tool(
			'write',
			'set_goals',
			'Set weekly set targets per Big-6 group (Chest, Back, Shoulders, Arms, Legs, Core; any subset; positive ints).',
			{ goals: z.record(z.string(), z.number().int()).describe('e.g. { "Chest": 14, "Back": 18 }') },
			async (args, userId) => {
				const v = validateGoalsInput(args);
				if ('problems' in v) return fail({ error: 'invalid_goals', problems: v.problems });
				return ok({ goals: await setGoals(userId, v.goals) });
			}
		);
	},
	{ serverInfo: { name: 'lift', version: '0.2.0' }, instructions: INSTRUCTIONS }
);

const RESOURCE_METADATA_PATH = '/.well-known/oauth-protected-resource';

const authedHandler = withMcpAuth(
	mcpHandler,
	async (req, bearerToken) => {
		if (!bearerToken) return undefined;
		// Only the bearer reaches Better Auth. With the request's cookies, a failed bearer would
		// fall back to the browser session, and /mcp is exempt from the cross-site check on the
		// premise that only a bearer authenticates here.
		const headers = new Headers({ authorization: `Bearer ${bearerToken}` });
		const resourceMetadataUrl = `${getPublicOrigin(req)}${RESOURCE_METADATA_PATH}`;
		// OIDC path (M0/M1): opaque MCP access token from the DCR + PKCE flow (claude.ai connector).
		const mcpSession = await auth.api.getMcpSession({ headers });
		if (mcpSession) {
			return {
				token: bearerToken,
				clientId: mcpSession.clientId,
				scopes: effectiveScopes(
					parseScopes(mcpSession.scopes),
					await clientRegisteredAt(mcpSession.clientId)
				),
				resourceMetadataUrl,
				extra: { userId: mcpSession.userId }
			};
		}
		// Device-flow path (M3): the device grant issues a Better Auth *session* token (the same
		// bearer the `bearer` plugin already accepts on /api/*). Honoring it here lets the local
		// stdio bridge (mcp-stdio.mjs) forward to /mcp with no second auth system.
		const session = await auth.api.getSession({ headers });
		if (!session) return undefined;
		return {
			token: bearerToken,
			clientId: 'device',
			scopes: DEVICE_GRANT_SCOPES,
			resourceMetadataUrl,
			extra: { userId: session.user.id }
		};
	},
	{ required: true, resourceMetadataPath: RESOURCE_METADATA_PATH }
);

export const POST: RequestHandler = ({ request }) => authedHandler(request);
export const GET: RequestHandler = ({ request }) => authedHandler(request);
export const DELETE: RequestHandler = ({ request }) => authedHandler(request);
