import { sql } from 'drizzle-orm';
import { db } from './db';
import { todayString } from './workout';
import { BIG6, isBig6, type MuscleGroup } from '$lib/muscles';

/**
 * Freeform sessions (2026-08-15): a LIFTING session logged without set-by-set detail —
 * just which muscle groups got worked and how hard.
 *
 * The gap it fills: Liam trains without a phone in hand and later remembers "pull-ups, curls,
 * chin-ups — biceps and upper back, medium effort" but not the sets or reps. Before this, the
 * only shapes were a full template session (needs every set) or an *activity* session (which
 * means NON-lifting — "Hoops", "Running"). Logging real weight-room work as an activity would
 * lie about what it was; logging nothing loses the day entirely.
 *
 * A freeform session is a `workout_session` row with `muscle_groups` set, NO session_exercise
 * rows, `activity_type` null (it IS lifting), inserted directly as `completed` — so it flows
 * into history and the frequency calendar through the existing status='completed' queries, and
 * counts as a lift day, not an activity day.
 *
 * Two deliberate constraints, both so the data stays comparable to everything else:
 *  - **Groups are the Big-6** (`$lib/muscles` BIG6), not free text. That's the vocabulary the
 *    rings, goals and BIG6_CASE already speak, so a freeform session can feed the weekly rings.
 *    Everyday words ("biceps", "upper back", "quads") are resolved via MUSCLE_ALIASES rather
 *    than rejected — the user says what they did, we map it.
 *  - **Intensity is light|medium|heavy**, defaulting to medium (Liam, 2026-08-15: "Assume
 *    medium unless I correct that"). It's a recorded label for the coach, NOT set math: every
 *    freeform session counts a flat FREEFORM_SETS_PER_GROUP toward the weekly bars regardless
 *    of intensity. Nothing fabricates volume, reps or a PR — only a modest set count.
 */

function requireDb() {
	if (!db) throw new Error('DATABASE_URL not configured');
	return db;
}

/**
 * Bootstrap: add the freeform columns if they don't exist yet. Same story as
 * `ensureActivityColumns` in activity.ts — the box that shipped this has no DATABASE_URL, so
 * the first prod touch alters the table instead of a migration. Matches
 * drizzle/0011_freeform_sessions.sql exactly; that migration is IF-NOT-EXISTS-guarded, so
 * running `db:migrate` later is a no-op either way. Memoized per instance. Every query that
 * references `muscle_groups` / `intensity` must await this first.
 */
let ensured: Promise<void> | null = null;
export function ensureFreeformColumns(): Promise<void> {
	if (!ensured) {
		const d = requireDb();
		ensured = (async () => {
			await d.execute(sql`ALTER TABLE "workout_session" ADD COLUMN IF NOT EXISTS "muscle_groups" jsonb`);
			await d.execute(sql`ALTER TABLE "workout_session" ADD COLUMN IF NOT EXISTS "intensity" text`);
		})().catch((e) => {
			ensured = null; // let the next call retry
			throw e;
		});
	}
	return ensured;
}

export const INTENSITIES = ['light', 'medium', 'heavy'] as const;
export type Intensity = (typeof INTENSITIES)[number];
export const DEFAULT_INTENSITY: Intensity = 'medium';

/**
 * Working sets a freeform session contributes PER GROUP worked, for the weekly bars.
 * Flat — intensity does NOT scale it (Liam, 2026-08-15: "Log it as 3 sets for the weekly
 * tracking purposes … Simple", replacing a light-3/medium-6/heavy-9 ladder shipped hours
 * earlier). Intensity is still recorded and shown as a label; it just isn't set math.
 * Deliberately conservative: a day with no recorded sets should never out-weigh a day that
 * was actually logged set-by-set.
 */
export const FREEFORM_SETS_PER_GROUP = 3;

export function isIntensity(v: string): v is Intensity {
	return (INTENSITIES as readonly string[]).includes(v);
}

/**
 * Everyday muscle words → Big-6. Covers what a person actually says out loud ("biceps",
 * "upper back", "quads", "abs") plus the free-exercise-db muscle names, so the same vocabulary
 * works whether it comes from a human or a catalog lookup. Unknown words are rejected with the
 * Big-6 list rather than silently dropped.
 */
const MUSCLE_ALIASES: Record<string, MuscleGroup> = {
	// Chest
	chest: 'Chest',
	pecs: 'Chest',
	pectorals: 'Chest',
	push: 'Chest',
	// Back
	back: 'Back',
	'upper back': 'Back',
	'middle back': 'Back',
	'lower back': 'Back',
	lats: 'Back',
	latissimus: 'Back',
	traps: 'Back',
	trapezius: 'Back',
	rhomboids: 'Back',
	neck: 'Back',
	pull: 'Back',
	// Shoulders
	shoulders: 'Shoulders',
	shoulder: 'Shoulders',
	delts: 'Shoulders',
	deltoids: 'Shoulders',
	rear_delts: 'Shoulders',
	'rear delts': 'Shoulders',
	// Arms
	arms: 'Arms',
	arm: 'Arms',
	biceps: 'Arms',
	bicep: 'Arms',
	triceps: 'Arms',
	tricep: 'Arms',
	forearms: 'Arms',
	forearm: 'Arms',
	// Legs
	legs: 'Legs',
	leg: 'Legs',
	quads: 'Legs',
	quadriceps: 'Legs',
	hamstrings: 'Legs',
	hams: 'Legs',
	glutes: 'Legs',
	calves: 'Legs',
	abductors: 'Legs',
	adductors: 'Legs',
	// Core
	core: 'Core',
	abs: 'Core',
	abdominals: 'Core',
	obliques: 'Core'
};

/** Resolve one everyday muscle word to a Big-6 group, or null if we don't recognise it. */
export function resolveMuscleGroup(raw: string): MuscleGroup | null {
	const s = raw.trim().toLowerCase().replace(/\s+/g, ' ');
	if (!s) return null;
	// Already Big-6 (case-insensitive)?
	const exact = BIG6.find((g) => g.toLowerCase() === s);
	if (exact) return exact;
	return MUSCLE_ALIASES[s] ?? MUSCLE_ALIASES[s.replace(/s$/, '')] ?? null;
}

export type FreeformInput = {
	muscleGroups: MuscleGroup[];
	intensity: Intensity;
	date?: string; // YYYY-MM-DD, default today (app TZ); backdating allowed
	title?: string | null;
	notes?: string | null;
};

/**
 * Validate an agent/UI-supplied freeform body. Mirrors validateActivityInput: force the caller
 * to our shape and return precise field-level problems (→ 400) rather than guessing. Unknown
 * muscle words come back with the Big-6 list so the caller can retry without a docs lookup.
 */
export function validateFreeformInput(
	body: unknown
): { input: FreeformInput } | { problems: string[] } {
	const problems: string[] = [];
	if (body == null || typeof body !== 'object') return { problems: ['body must be a JSON object'] };
	const b = body as Record<string, unknown>;

	const rawGroups = b.muscleGroups ?? b.muscle_groups;
	const list = Array.isArray(rawGroups)
		? rawGroups
		: typeof rawGroups === 'string'
			? rawGroups.split(',')
			: null;
	const muscleGroups: MuscleGroup[] = [];
	if (!list || list.length === 0) {
		problems.push(`"muscleGroups" is required — one or more of: ${BIG6.join(', ')}`);
	} else {
		for (const raw of list) {
			const g = resolveMuscleGroup(String(raw));
			if (!g) {
				problems.push(
					`"${String(raw).trim()}" is not a muscle group we know — use one of: ${BIG6.join(', ')}`
				);
				continue;
			}
			if (!muscleGroups.includes(g)) muscleGroups.push(g);
		}
	}

	let intensity: Intensity = DEFAULT_INTENSITY;
	if (b.intensity != null) {
		const raw = String(b.intensity).trim().toLowerCase();
		if (!isIntensity(raw)) {
			problems.push(`"intensity" must be one of: ${INTENSITIES.join(', ')} (default medium)`);
		} else intensity = raw;
	}

	const date = b.date == null ? undefined : String(b.date);
	if (date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
		problems.push('"date" must be YYYY-MM-DD (the day it happened); omit for today');
	}

	const title = typeof b.title === 'string' && b.title.trim() ? b.title.trim() : null;
	if (title && title.length > 120) problems.push('"title" is capped at 120 characters');
	const notes = typeof b.notes === 'string' && b.notes.trim() ? b.notes.trim() : null;

	if (problems.length) return { problems };
	return { input: { muscleGroups, intensity, date, title, notes } };
}

/** Default title when the caller doesn't give one: "Back + Arms — medium". */
export function freeformTitle(input: FreeformInput): string {
	return `${input.muscleGroups.join(' + ')} — ${input.intensity}`;
}

/**
 * Log one freeform session as completed history. Idempotent per (date, muscle-group set) —
 * re-logging the same groups for the same day is a no-op (logged:false) rather than a
 * duplicate, so agent retries are safe; two DIFFERENT group combos on one day both land.
 * Mirrors logActivity's contract exactly, so callers treat them the same way.
 */
export async function logFreeform(
	userId: string,
	input: FreeformInput,
	source: 'manual' | 'agent' | 'import' = 'manual'
): Promise<{ sessionId: string; logged: boolean }> {
	const d = requireDb();
	await ensureFreeformColumns();
	const date = input.date ?? todayString();
	// Order-independent identity for the (date, groups) key.
	const key = [...input.muscleGroups].sort().join(',');
	const existing = await d.execute(sql`
		select id from workout_session
		where user_id = ${userId} and date = ${date} and muscle_groups is not null
			and (
				select string_agg(g, ',' order by g)
				from jsonb_array_elements_text(muscle_groups) as t(g)
			) = ${key}
		limit 1
	`);
	if (existing.rows.length) {
		return { sessionId: (existing.rows[0] as { id: string }).id, logged: false };
	}
	const loggedAt = new Date(`${date}T12:00:00Z`); // noon UTC — stable, no day-shift (import pattern)
	const res = await d.execute(sql`
		insert into workout_session (user_id, date, title, notes, status, source, muscle_groups, intensity, ended_at)
		values (${userId}, ${date}, ${input.title ?? freeformTitle(input)}, ${input.notes ?? null},
			'completed', ${source}, ${JSON.stringify(input.muscleGroups)}::jsonb, ${input.intensity},
			${loggedAt.toISOString()})
		returning id
	`);
	return { sessionId: (res.rows[0] as { id: string }).id, logged: true };
}

/**
 * Sets per Big-6 group contributed by freeform sessions in a date window, keyed by week-start
 * (Monday) — the same week bucketing the dashboard uses. FREEFORM_SETS_PER_GROUP per session
 * per group, so two freeform Back days in one week are 6, not 3.
 */
export async function getFreeformEstimates(
	userId: string,
	since: string
): Promise<Map<string, Map<MuscleGroup, number>>> {
	const d = requireDb();
	await ensureFreeformColumns();
	const res = await d.execute(sql`
		select to_char(date_trunc('week', date), 'YYYY-MM-DD') as wk, g as grp
		from workout_session, jsonb_array_elements_text(muscle_groups) as t(g)
		where user_id = ${userId} and status = 'completed'
			and muscle_groups is not null and date >= ${since}
	`);
	return freeformSetsByWeek(res.rows as { wk: string; grp: string }[]);
}

/** One row per (freeform session, group worked) → sets per group per week-start. */
export function freeformSetsByWeek(
	rows: { wk: string; grp: string }[]
): Map<string, Map<MuscleGroup, number>> {
	const byWeek = new Map<string, Map<MuscleGroup, number>>();
	for (const r of rows) {
		if (!isBig6(r.grp)) continue;
		let wk = byWeek.get(r.wk);
		if (!wk) byWeek.set(r.wk, (wk = new Map()));
		wk.set(r.grp, (wk.get(r.grp) ?? 0) + FREEFORM_SETS_PER_GROUP);
	}
	return byWeek;
}
