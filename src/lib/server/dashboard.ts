import { sql, eq } from 'drizzle-orm';
import { db } from './db';
import { goal } from './db/schema';
import { todayString } from './workout';
import { getFreeformEstimates } from './freeform';
import { ensureActivityColumns } from './activity';

/**
 * Dashboard metrics (the logged-in landing page). All scoped to the authenticated user.
 *
 * ONE proxy measure for training, everywhere: **working sets** per Big-6 muscle group, plus
 * **sessions** for non-lifting activity (Hoops). Liam, 2026-08-17: "a single proxy measure for
 * activity generally per muscle group, plus hoops … I mostly want to see that I'm consistently
 * hitting targets, and targets are broadly rising."
 *  - **rings** = sets per group THIS week vs target (the weekly completion bars).
 *  - **series** = the same sets metric per week over the last 12 weeks, carrying the target so
 *    the chart can draw a target line and render anything above it as visible overflow.
 *  - **activities** = completed non-lifting sessions per week, per class ("Hoops"). No target —
 *    it's attendance, not prescription.
 *
 * Volume (lb) and bodyweight-rep series were the old home charts; they're gone from the home
 * view (2026-08-17). Per-lift LOAD progression is the Favorite Lifts section (progress.ts),
 * which is where "targets rising" is legible; sets-vs-target is where consistency is.
 *
 * A set counts once it's actually done: the session is completed (covers imported history) or
 * the set has a completed_at (a checked set in the active session). Planned sets don't count.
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
	// Working sets this week: sets logged set-by-set PLUS the flat 3-per-group each freeform
	// session contributes. One number by Liam's call (2026-08-15) — the split-out estimate and
	// its hatched bar segment shipped and were cut the same day for being over-clever.
	sets: number;
	target: number;
	pct: number;
};
export type GroupSeries = {
	group: MuscleGroup;
	sets: number[]; // working sets per week (incl. freeform's flat 3/group), aligned to weeks[]
	target: number; // current weekly set target — the line the chart draws
	weeksHit: number; // completed weeks in the window that reached target
	weeksCounted: number; // completed weeks in the window (excludes the in-progress one)
};
export type ActivitySeries = {
	type: string; // activity class as the user spells it ("Hoops")
	sessions: number[]; // completed sessions per week, aligned to weeks[]
	total: number; // sessions across the whole window
};
export type DashboardData = {
	weekStart: string; // current week's Monday (YYYY-MM-DD)
	totalSets: number;
	rings: Ring[];
	weeks: string[]; // 12 week-start dates, oldest → newest
	series: GroupSeries[];
	activities: ActivitySeries[]; // most-frequent class first; empty if none logged
};

/** Logged working sets for one Big-6 group in one week (keyed by its Monday). */
export type WeekGroupSets = { wk: string; grp: MuscleGroup; sets: number };

/**
 * The home page's numbers. `weeks` runs oldest → newest and its last entry is the current week.
 * `freeform` is getFreeformEstimates' week → group → sets.
 */
export function setsVsTarget(
	weeks: string[],
	logged: WeekGroupSets[],
	freeform: Map<string, Map<MuscleGroup, number>>,
	goals: Record<MuscleGroup, number>
): { rings: Ring[]; totalSets: number; series: GroupSeries[] } {
	const weekStart = weeks[weeks.length - 1];

	// index: group → week → sets
	const byGroup = new Map<MuscleGroup, Map<string, number>>();
	for (const g of BIG6) byGroup.set(g, new Map());
	for (const r of logged) byGroup.get(r.grp)?.set(r.wk, r.sets);

	// Freeform sessions (muscle group + intensity, no sets logged) count a flat 3 per group —
	// otherwise a real training day that wasn't logged set-by-set would read as a rest day.
	// Same rule for every week in the window, not just the current one.
	const setsAt = (g: MuscleGroup, w: string) =>
		(byGroup.get(g)?.get(w) ?? 0) + (freeform.get(w)?.get(g) ?? 0);

	const rings: Ring[] = BIG6.map((g) => {
		const sets = setsAt(g, weekStart);
		const target = goals[g];
		return { group: g, sets, target, pct: target > 0 ? Math.min(1, sets / target) : 0 };
	});
	const totalSets = rings.reduce((n, r) => n + r.sets, 0);

	// The current week is still being lived — it can't have "missed" yet, so the hit count is
	// scored over closed weeks only. The chart still draws the current week's column.
	const closedWeeks = weeks.slice(0, -1);
	const series: GroupSeries[] = BIG6.map((g) => {
		const target = goals[g];
		return {
			group: g,
			sets: weeks.map((w) => setsAt(g, w)),
			target,
			weeksHit: closedWeeks.filter((w) => target > 0 && setsAt(g, w) >= target).length,
			weeksCounted: closedWeeks.length
		};
	});

	return { rings, totalSets, series };
}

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

	// Per (group, week): working sets — for the last 12 weeks.
	const rows = await d.execute(sql`
		select
			to_char(date_trunc('week', ws.date), 'YYYY-MM-DD') as wk,
			${BIG6_CASE} as grp,
			count(*)::int as sets
		from set_entry s
		join session_exercise se on se.id = s.session_exercise_id
		join workout_session ws on ws.id = se.session_id
		join exercise e on e.id = se.exercise_id
		where ws.user_id = ${userId}
			and (ws.status = 'completed' or s.completed_at is not null)
			and ws.date >= (date_trunc('week', ${today}::date) - interval '11 weeks')
			and ${BIG6_CASE} is not null
		group by wk, grp
	`);

	const goals = await getGoals(userId);
	const freeform = await getFreeformEstimates(userId, weeks[0]);
	const { rings, totalSets, series } = setsVsTarget(
		weeks,
		rows.rows as WeekGroupSets[],
		freeform,
		goals
	);

	// Non-lifting activity ("Hoops") per week — attendance, one track alongside the groups.
	await ensureActivityColumns();
	const actRows = await d.execute(sql`
		select ws.activity_type as type,
			to_char(date_trunc('week', ws.date), 'YYYY-MM-DD') as wk,
			count(*)::int as n
		from workout_session ws
		where ws.user_id = ${userId} and ws.status = 'completed'
			and ws.activity_type is not null
			and ws.date >= (date_trunc('week', ${today}::date) - interval '11 weeks')
		group by ws.activity_type, wk
	`);
	const byType = new Map<string, Map<string, number>>();
	for (const r of actRows.rows as { type: string; wk: string; n: number }[]) {
		let m = byType.get(r.type);
		if (!m) byType.set(r.type, (m = new Map()));
		m.set(r.wk, Number(r.n));
	}
	const activities: ActivitySeries[] = [...byType.entries()]
		.map(([type, m]) => {
			const sessions = weeks.map((w) => m.get(w) ?? 0);
			return { type, sessions, total: sessions.reduce((a, b) => a + b, 0) };
		})
		.sort((a, b) => b.total - a.total || a.type.localeCompare(b.type));

	return { weekStart, totalSets, rings, weeks, series, activities };
}
