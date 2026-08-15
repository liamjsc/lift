import { sql, eq } from 'drizzle-orm';
import { db } from './db';
import { goal } from './db/schema';
import { todayString } from './workout';
import { getFreeformEstimates } from './freeform';

/**
 * Dashboard metrics (the logged-in landing page). All scoped to the authenticated user.
 *
 * Honest, metric-aware tracking (no faked tonnage for bodyweight work):
 *  - **rings** = working sets per Big-6 muscle group this week vs a target (bodyweight counts).
 *  - **progress charts** = per group over the last 12 weeks: loaded VOLUME (lb, from the
 *    set_volume view — already per-hand ×2 / bodyweight 0) AND bodyweight REPS (Σ reps on
 *    bodyweight sets), so calisthenics show as rep progress, never as 0 or fake pounds.
 *
 * A set counts once it's actually done: the session is completed (covers imported history) or
 * the set has a completed_at (a checked set in the active session). Planned sets don't count.
 * No schema change — `load_type` routes the metric.
 */

function requireDb() {
	if (!db) throw new Error('DATABASE_URL not configured');
	return db;
}

export const BIG6 = ['Chest', 'Back', 'Shoulders', 'Arms', 'Legs', 'Core'] as const;
export type MuscleGroup = (typeof BIG6)[number];

// Map free-exercise-db primary_muscle → Big-6. Anything else (cardio, neck-only, null) is ignored.
// Expects the exercise table aliased `e` in the consuming query (also used by progress.ts).
export const BIG6_CASE = sql`case
	when lower(e.primary_muscle) = 'chest' then 'Chest'
	when lower(e.primary_muscle) in ('back','lats','middle back','lower back','traps','neck') then 'Back'
	when lower(e.primary_muscle) = 'shoulders' then 'Shoulders'
	when lower(e.primary_muscle) in ('biceps','triceps','forearms') then 'Arms'
	when lower(e.primary_muscle) in ('quadriceps','hamstrings','glutes','calves','abductors','adductors') then 'Legs'
	when lower(e.primary_muscle) in ('abdominals') then 'Core'
	else null end`;

// Default weekly set targets per Big-6 group (groups aggregate several muscles, so they differ).
// Used per-group until the fitness brain sets an explicit target via POST /api/goals.
export const DEFAULT_TARGETS: Record<MuscleGroup, number> = {
	Chest: 12,
	Back: 16,
	Shoulders: 12,
	Arms: 14,
	Legs: 18,
	Core: 10
};

const BIG6_SET = new Set<string>(BIG6);
export function isBig6(g: string): g is MuscleGroup {
	return BIG6_SET.has(g);
}

/**
 * Per-user weekly set targets, defaults merged with any explicitly-set rows from the `goal`
 * table. Every Big-6 group is always present (a group with no row falls back to its default).
 */
export async function getGoals(userId: string): Promise<Record<MuscleGroup, number>> {
	const d = requireDb();
	const targets = { ...DEFAULT_TARGETS };
	const rows = await d
		.select({ group: goal.muscleGroup, target: goal.weeklySetTarget })
		.from(goal)
		.where(eq(goal.userId, userId));
	for (const r of rows) {
		if (isBig6(r.group)) targets[r.group] = r.target;
	}
	return targets;
}

/**
 * Upsert explicit weekly set targets for one or more Big-6 groups (the fitness brain owns these).
 * Only the provided groups are written; the rest keep falling back to defaults via getGoals.
 * Returns the full merged target set so the caller can echo current state.
 */
export async function setGoals(
	userId: string,
	goals: Partial<Record<MuscleGroup, number>>
): Promise<Record<MuscleGroup, number>> {
	const d = requireDb();
	const entries = Object.entries(goals) as [MuscleGroup, number][];
	if (entries.length > 0) {
		await d
			.insert(goal)
			.values(
				entries.map(([muscleGroup, weeklySetTarget]) => ({ userId, muscleGroup, weeklySetTarget }))
			)
			.onConflictDoUpdate({
				target: [goal.userId, goal.muscleGroup],
				set: { weeklySetTarget: sql`excluded.weekly_set_target`, updatedAt: sql`now()` }
			});
	}
	return getGoals(userId);
}

/**
 * Validate an agent-supplied goals body into a partial Big-6 → positive-int map. Mirrors
 * validateUpcomingSpec: we force the caller to our shape and return precise field-level
 * problems (→ 400) rather than guessing. Shape: `{ "goals": { "Chest": 14, "Back": 18 } }`.
 */
export function validateGoalsInput(
	body: unknown
): { goals: Partial<Record<MuscleGroup, number>> } | { problems: string[] } {
	const problems: string[] = [];
	if (body == null || typeof body !== 'object') return { problems: ['body must be a JSON object'] };
	const raw = (body as Record<string, unknown>).goals;
	if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) {
		return { problems: ['"goals" must be an object mapping Big-6 group → weekly set target'] };
	}
	const goals: Partial<Record<MuscleGroup, number>> = {};
	for (const [group, value] of Object.entries(raw)) {
		if (!isBig6(group)) {
			problems.push(`"${group}" is not a Big-6 group — use one of: ${BIG6.join(', ')}`);
			continue;
		}
		if (!Number.isInteger(value) || (value as number) <= 0) {
			problems.push(`goals.${group} must be a positive integer (weekly set target)`);
			continue;
		}
		goals[group] = value as number;
	}
	if (Object.keys(goals).length === 0 && !problems.length) {
		problems.push('"goals" is empty — provide at least one Big-6 group target');
	}
	if (problems.length) return { problems };
	return { goals };
}

export type Ring = {
	group: MuscleGroup;
	sets: number; // counted working sets — real, set-by-set logged work
	estSets: number; // ESTIMATED sets from freeform sessions (muscle group + intensity), kept
	// deliberately separate from `sets` so the honest count stays readable
	target: number;
	pct: number; // (sets + estSets) / target, capped at 1
	setsPct: number; // counted-only share of the bar, so the UI can render the estimate distinctly
};
export type GroupSeries = {
	group: MuscleGroup;
	volume: number[]; // loaded volume (lb) per week, aligned to weeks[]
	bwReps: number[]; // bodyweight reps per week
	hasBodyweight: boolean;
};
export type DashboardData = {
	weekStart: string; // current week's Monday (YYYY-MM-DD)
	totalSets: number;
	rings: Ring[];
	weeks: string[]; // 12 week-start dates, oldest → newest
	series: GroupSeries[];
};

export async function getDashboard(userId: string): Promise<DashboardData> {
	const d = requireDb();
	const today = todayString();

	// 12 week-start (Monday) dates, oldest → newest; the last is the current week.
	const weekRows = await d.execute(sql`
		select to_char(date_trunc('week', ${today}::date) - (n || ' weeks')::interval, 'YYYY-MM-DD') as wk
		from generate_series(0, 11) as n
		order by wk asc
	`);
	const weeks = (weekRows.rows as { wk: string }[]).map((r) => r.wk);
	const weekStart = weeks[weeks.length - 1];

	// Per (group, week): sets, loaded volume, bodyweight reps — for the last 12 weeks.
	const rows = await d.execute(sql`
		select
			to_char(date_trunc('week', ws.date), 'YYYY-MM-DD') as wk,
			${BIG6_CASE} as grp,
			count(*)::int as sets,
			coalesce(sum(sv.volume), 0)::float as volume,
			coalesce(sum(case when e.load_type in ('bodyweight','bodyweight_plus') then s.reps else 0 end), 0)::int as bw_reps
		from set_entry s
		join session_exercise se on se.id = s.session_exercise_id
		join workout_session ws on ws.id = se.session_id
		join exercise e on e.id = se.exercise_id
		left join set_volume sv on sv.set_entry_id = s.id
		where ws.user_id = ${userId}
			and (ws.status = 'completed' or s.completed_at is not null)
			and ws.date >= (date_trunc('week', ${today}::date) - interval '11 weeks')
			and ${BIG6_CASE} is not null
		group by wk, grp
	`);

	type Row = { wk: string; grp: MuscleGroup; sets: number; volume: number; bw_reps: number };
	const data = rows.rows as Row[];

	// index: group → week → row
	const byGroup = new Map<MuscleGroup, Map<string, Row>>();
	for (const g of BIG6) byGroup.set(g, new Map());
	for (const r of data) byGroup.get(r.grp)?.set(r.wk, r);

	const goals = await getGoals(userId);
	// Freeform sessions (muscle group + intensity, no sets logged) contribute ESTIMATED sets to
	// this week's rings — otherwise a real training day that wasn't logged set-by-set would read
	// as a rest day. Estimates ride alongside the counted sets, never merged into them.
	const estimates = (await getFreeformEstimates(userId, weeks[0])).get(weekStart);
	const rings: Ring[] = BIG6.map((g) => {
		const sets = byGroup.get(g)?.get(weekStart)?.sets ?? 0;
		const estSets = estimates?.get(g) ?? 0;
		const target = goals[g];
		const pct = target > 0 ? Math.min(1, (sets + estSets) / target) : 0;
		const setsPct = target > 0 ? Math.min(1, sets / target) : 0;
		return { group: g, sets, estSets, target, pct, setsPct };
	});
	const totalSets = rings.reduce((n, r) => n + r.sets + r.estSets, 0);

	const series: GroupSeries[] = BIG6.map((g) => {
		const wkMap = byGroup.get(g)!;
		const volume = weeks.map((w) => Math.round(wkMap.get(w)?.volume ?? 0));
		const bwReps = weeks.map((w) => wkMap.get(w)?.bw_reps ?? 0);
		return { group: g, volume, bwReps, hasBodyweight: bwReps.some((n) => n > 0) };
	});

	return { weekStart, totalSets, rings, weeks, series };
}
