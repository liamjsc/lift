import { sql } from 'drizzle-orm';
import { db } from './db';
import { BIG6_CASE } from './dashboard';
import { isBig6, type MuscleGroup } from '$lib/muscles';
import { todayString } from './workout';
import { ensureActivityColumns } from './activity';

/**
 * Long-horizon progress data — **Favorite Lifts** + **Frequency**, both rendered on the HOME
 * page's Progress section since 2026-08-17 (they used to live on /progress, which is now just
 * the session log). 26 weeks / ~6 months, deliberately longer than home's 12-week sets view:
 * this is where "targets are broadly rising" is legible.
 *
 * Two sections, one load:
 *  - **starred trends (Favorite Lifts)** — weekly totals per starred exercise, metric-aware:
 *    loaded lifts chart VOLUME (lb, from the set_volume view), bodyweight moves chart REPS
 *    (no faked tonnage). Metric derives from `load_type`, never stored.
 *  - **frequency** — per-day totals for the GitHub-style workout calendar.
 *
 * A set counts under the same rule as the dashboard: session completed, or the set itself
 * checked off in the active session.
 */

function requireDb() {
	if (!db) throw new Error('DATABASE_URL not configured');
	return db;
}

/**
 * Bootstrap: create `starred_exercise` if it doesn't exist yet. The dev box that shipped this
 * feature has no DATABASE_URL (secrets are per-machine; migrations ran from the Mac), so the
 * table can't be migrated ahead of the deploy — instead the first prod touch creates it.
 * Matches drizzle/0009_starred_exercise.sql exactly; that migration is IF-NOT-EXISTS-guarded,
 * so running `db:migrate` later is a no-op either way. Memoized per instance.
 */
let ensured: Promise<void> | null = null;
function ensureStarredTable(): Promise<void> {
	if (!ensured) {
		const d = requireDb();
		ensured = (async () => {
			await d.execute(sql`
				CREATE TABLE IF NOT EXISTS "starred_exercise" (
					"user_id" uuid NOT NULL REFERENCES "user"("id") ON DELETE cascade,
					"exercise_id" uuid NOT NULL REFERENCES "exercise"("id") ON DELETE cascade,
					"order_index" integer DEFAULT 0 NOT NULL,
					"created_at" timestamp with time zone DEFAULT now() NOT NULL,
					CONSTRAINT "starred_exercise_user_id_exercise_id_pk" PRIMARY KEY("user_id","exercise_id")
				)
			`);
		})().catch((e) => {
			ensured = null; // let the next call retry
			throw e;
		});
	}
	return ensured;
}

export type StarredTrend = {
	exerciseId: string;
	name: string;
	group: MuscleGroup | null;
	metric: 'volume' | 'reps';
	values: number[]; // weekly totals aligned to ProgressData.weeks
	latest: number; // most recent non-zero weekly total (0 if none)
};

export type FrequencyDay = {
	date: string;
	sessions: number; // all completed sessions that day (lifting + activity)
	volume: number; // lifting volume — drives the molten intensity scale
	liftSessions: number; // completed sessions with no activity_type
	activities: string[]; // distinct activity classes that day ("Hoops"), empty if none
};

export type TrendsData = {
	weeks: string[]; // week-start (Monday) dates, oldest → newest; last = current week
	starred: StarredTrend[];
	days: FrequencyDay[]; // only days with a completed session, within the weeks window
};

const WEEKS = 26; // half a year of trend + calendar

export async function getTrends(userId: string): Promise<TrendsData> {
	const d = requireDb();
	await ensureStarredTable();
	await ensureActivityColumns();
	const today = todayString();

	const weekRows = await d.execute(sql`
		select to_char(date_trunc('week', ${today}::date) - (n || ' weeks')::interval, 'YYYY-MM-DD') as wk
		from generate_series(0, ${WEEKS - 1}) as n
		order by wk asc
	`);
	const weeks = (weekRows.rows as { wk: string }[]).map((r) => r.wk);

	// Starred exercises, chart order.
	const starredRows = await d.execute(sql`
		select st.exercise_id, e.name, e.load_type, ${BIG6_CASE} as grp
		from starred_exercise st
		join exercise e on e.id = st.exercise_id
		where st.user_id = ${userId}
		order by st.order_index asc, st.created_at asc
	`);
	const starredMeta = starredRows.rows as {
		exercise_id: string;
		name: string;
		load_type: string;
		grp: string | null;
	}[];

	// Weekly totals per starred exercise (volume AND bodyweight reps; metric picked below).
	const trendRows = starredMeta.length
		? await d.execute(sql`
			select se.exercise_id,
				to_char(date_trunc('week', ws.date), 'YYYY-MM-DD') as wk,
				coalesce(sum(sv.volume), 0)::float as volume,
				coalesce(sum(case when e.load_type in ('bodyweight','bodyweight_plus') then s.reps else 0 end), 0)::int as reps
			from set_entry s
			join session_exercise se on se.id = s.session_exercise_id
			join workout_session ws on ws.id = se.session_id
			join exercise e on e.id = se.exercise_id
			left join set_volume sv on sv.set_entry_id = s.id
			where ws.user_id = ${userId}
				and (ws.status = 'completed' or s.completed_at is not null)
				and ws.date >= (date_trunc('week', ${today}::date) - ${sql.raw(`interval '${WEEKS - 1} weeks'`)})
				and se.exercise_id in ${starredMeta.map((m) => m.exercise_id)}
			group by se.exercise_id, wk
		`)
		: { rows: [] as Record<string, unknown>[] };

	type TrendRow = { exercise_id: string; wk: string; volume: number; reps: number };
	const byExercise = new Map<string, Map<string, TrendRow>>();
	for (const r of trendRows.rows as TrendRow[]) {
		let m = byExercise.get(r.exercise_id);
		if (!m) byExercise.set(r.exercise_id, (m = new Map()));
		m.set(r.wk, r);
	}

	const starred: StarredTrend[] = starredMeta.map((m) => {
		const metric: 'volume' | 'reps' = ['bodyweight', 'bodyweight_plus'].includes(m.load_type)
			? 'reps'
			: 'volume';
		const wkMap = byExercise.get(m.exercise_id);
		const values = weeks.map((w) => {
			const r = wkMap?.get(w);
			return r ? (metric === 'reps' ? r.reps : Math.round(r.volume)) : 0;
		});
		const latest = [...values].reverse().find((v) => v > 0) ?? 0;
		return {
			exerciseId: m.exercise_id,
			name: m.name,
			group: m.grp != null && isBig6(m.grp) ? m.grp : null,
			metric,
			values,
			latest
		};
	});

	// Per-day totals for the frequency calendar (completed sessions only — a day "counts"
	// the way a History entry does). Lifting and activity sessions split so the calendar can
	// color them differently; volume only ever comes from lifting sets.
	const dayRows = await d.execute(sql`
		select ws.date::text as date,
			count(distinct ws.id)::int as sessions,
			count(distinct ws.id) filter (where ws.activity_type is null)::int as lift_sessions,
			array_remove(array_agg(distinct ws.activity_type), null) as activities,
			coalesce(sum(sv.volume), 0)::float as volume
		from workout_session ws
		left join set_volume sv on sv.session_id = ws.id
		where ws.user_id = ${userId} and ws.status = 'completed'
			and ws.date >= (date_trunc('week', ${today}::date) - ${sql.raw(`interval '${WEEKS - 1} weeks'`)})
		group by ws.date
		order by ws.date asc
	`);
	const days = (dayRows.rows as Record<string, unknown>[]).map((r) => ({
		date: r.date as string,
		sessions: Number(r.sessions),
		volume: Math.round(Number(r.volume)),
		liftSessions: Number(r.lift_sessions),
		activities: (r.activities as string[] | null) ?? []
	}));

	return { weeks, starred, days };
}

/** Is this exercise on the user's Progress page? (Exercise-page star toggle reads this.) */
export async function isStarred(userId: string, exerciseId: string): Promise<boolean> {
	const d = requireDb();
	await ensureStarredTable();
	const res = await d.execute(sql`
		select 1 from starred_exercise where user_id = ${userId} and exercise_id = ${exerciseId} limit 1
	`);
	return res.rows.length > 0;
}

/** Star an exercise (appends to chart order). Idempotent. */
export async function starExercise(userId: string, exerciseId: string): Promise<void> {
	const d = requireDb();
	await ensureStarredTable();
	const ex = await d.execute(sql`select 1 from exercise where id = ${exerciseId} limit 1`);
	if (!ex.rows.length) throw new Error('exercise not found');
	await d.execute(sql`
		insert into starred_exercise (user_id, exercise_id, order_index)
		values (${userId}, ${exerciseId},
			coalesce((select max(order_index) + 1 from starred_exercise where user_id = ${userId}), 0))
		on conflict do nothing
	`);
}

/**
 * Exercises the user has actually performed (any session), most-frequent first — feeds the
 * Progress-page star picker, same "your own vocabulary" pattern as listActivityTypes.
 */
export async function listPerformedExercises(
	userId: string
): Promise<{ id: string; name: string }[]> {
	const d = requireDb();
	const res = await d.execute(sql`
		select e.id, e.name, count(*) as n
		from session_exercise se
		join workout_session ws on ws.id = se.session_id
		join exercise e on e.id = se.exercise_id
		where ws.user_id = ${userId}
		group by e.id, e.name
		order by n desc, e.name asc
	`);
	return (res.rows as { id: string; name: string }[]).map((r) => ({ id: r.id, name: r.name }));
}

/** Unstar an exercise. Idempotent. */
export async function unstarExercise(userId: string, exerciseId: string): Promise<void> {
	const d = requireDb();
	await ensureStarredTable();
	await d.execute(sql`
		delete from starred_exercise where user_id = ${userId} and exercise_id = ${exerciseId}
	`);
}
