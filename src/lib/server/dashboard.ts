import { sql } from 'drizzle-orm';
import { db } from './db';
import { todayString } from './workout';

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
const BIG6_CASE = sql`case
	when lower(e.primary_muscle) = 'chest' then 'Chest'
	when lower(e.primary_muscle) in ('back','lats','middle back','lower back','traps','neck') then 'Back'
	when lower(e.primary_muscle) = 'shoulders' then 'Shoulders'
	when lower(e.primary_muscle) in ('biceps','triceps','forearms') then 'Arms'
	when lower(e.primary_muscle) in ('quadriceps','hamstrings','glutes','calves','abductors','adductors') then 'Legs'
	when lower(e.primary_muscle) in ('abdominals') then 'Core'
	else null end`;

// Default weekly set targets per Big-6 group (groups aggregate several muscles, so they differ).
// Punted for now; the fitness brain will manage these via a goal table + POST /api/goals later.
const DEFAULT_TARGETS: Record<MuscleGroup, number> = {
	Chest: 12,
	Back: 16,
	Shoulders: 12,
	Arms: 14,
	Legs: 18,
	Core: 10
};

/** Per-user weekly set targets. Returns defaults until goals are explicitly set. */
export function getGoals(_userId: string): Record<MuscleGroup, number> {
	return DEFAULT_TARGETS;
}

export type Ring = { group: MuscleGroup; sets: number; target: number; pct: number };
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

	const goals = getGoals(userId);
	const rings: Ring[] = BIG6.map((g) => {
		const sets = byGroup.get(g)?.get(weekStart)?.sets ?? 0;
		const target = goals[g];
		return { group: g, sets, target, pct: target > 0 ? Math.min(1, sets / target) : 0 };
	});
	const totalSets = rings.reduce((n, r) => n + r.sets, 0);

	const series: GroupSeries[] = BIG6.map((g) => {
		const wkMap = byGroup.get(g)!;
		const volume = weeks.map((w) => Math.round(wkMap.get(w)?.volume ?? 0));
		const bwReps = weeks.map((w) => wkMap.get(w)?.bw_reps ?? 0);
		return { group: g, volume, bwReps, hasBodyweight: bwReps.some((n) => n > 0) };
	});

	return { weekStart, totalSets, rings, weeks, series };
}
