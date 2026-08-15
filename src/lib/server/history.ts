import { sql } from 'drizzle-orm';
import { db } from './db';
import { ensureActivityColumns } from './activity';
import { ensureFreeformColumns } from './freeform';

/**
 * Read-only history queries (Phase 5). All scoped to the authenticated `userId`.
 *
 * "History" = COMPLETED sessions only (planned/active belong to the active-workout screen).
 * Volume uses the `set_volume` view so per-hand / bodyweight rules live in one place.
 */

function requireDb() {
	if (!db) throw new Error('DATABASE_URL not configured');
	return db;
}

/** Brzycki estimated 1RM, capped at 12 reps (the formula degrades past that). */
export function est1RM(weight: number | null, reps: number | null): number | null {
	if (weight == null || reps == null || weight <= 0 || reps <= 0) return null;
	const r = Math.min(reps, 12);
	return Math.round(weight * (36 / (37 - r)));
}

export type SessionListItem = {
	id: string;
	date: string;
	title: string | null;
	activityType: string | null; // set = a non-lifting activity session ("Hoops")
	durationMin: number | null;
	// set = a freeform LIFTING session (Big-6 groups + light|medium|heavy, no sets logged)
	muscleGroups: string[] | null;
	intensity: string | null;
	exerciseCount: number;
	setCount: number;
	volume: number;
};

/** Reverse-chronological list of completed sessions with rollup counts + volume. */
export async function listSessions(userId: string): Promise<SessionListItem[]> {
	const d = requireDb();
	await ensureActivityColumns();
	await ensureFreeformColumns();
	const res = await d.execute(sql`
		select ws.id, ws.date, ws.title, ws.activity_type, ws.duration_min,
			ws.muscle_groups, ws.intensity,
			(select count(*) from session_exercise se where se.session_id = ws.id) as exercise_count,
			(select count(*) from set_entry s
			   join session_exercise se on se.id = s.session_exercise_id
			   where se.session_id = ws.id) as set_count,
			(select coalesce(sum(sv.volume), 0) from set_volume sv where sv.session_id = ws.id) as volume
		from workout_session ws
		where ws.user_id = ${userId} and ws.status = 'completed'
		order by ws.date desc, ws.created_at desc
	`);
	return (res.rows as Record<string, unknown>[]).map((r) => ({
		id: r.id as string,
		date: r.date as string,
		title: (r.title as string | null) ?? null,
		activityType: (r.activity_type as string | null) ?? null,
		durationMin: r.duration_min == null ? null : Number(r.duration_min),
		muscleGroups: (r.muscle_groups as string[] | null) ?? null,
		intensity: (r.intensity as string | null) ?? null,
		exerciseCount: Number(r.exercise_count),
		setCount: Number(r.set_count),
		volume: Number(r.volume)
	}));
}

export type SessionDetailSet = {
	weight: string | null;
	reps: number | null;
	setType: string;
};
export type SessionDetailExercise = {
	exerciseId: string;
	name: string;
	loadType: string;
	sets: SessionDetailSet[];
};
export type SessionDetail = {
	id: string;
	date: string;
	title: string | null;
	notes: string | null;
	activityType: string | null;
	durationMin: number | null;
	muscleGroups: string[] | null;
	intensity: string | null;
	volume: number;
	exercises: SessionDetailExercise[];
};

/** Full detail for one session (ownership-checked). Returns null if not found for the user. */
export async function getSessionDetail(
	userId: string,
	sessionId: string
): Promise<SessionDetail | null> {
	const d = requireDb();
	await ensureActivityColumns();
	await ensureFreeformColumns();
	const head = await d.execute(sql`
		select ws.id, ws.date, ws.title, ws.notes, ws.activity_type, ws.duration_min,
			ws.muscle_groups, ws.intensity,
			(select coalesce(sum(sv.volume), 0) from set_volume sv where sv.session_id = ws.id) as volume
		from workout_session ws
		where ws.id = ${sessionId} and ws.user_id = ${userId}
		limit 1
	`);
	const h = (head.rows as Record<string, unknown>[])[0];
	if (!h) return null;

	const rows = await d.execute(sql`
		select se.id as se_id, se.order_index as ex_order, e.id as exercise_id, e.name, e.load_type,
			s.order_index as set_order, s.weight, s.reps, s.set_type
		from session_exercise se
		join exercise e on e.id = se.exercise_id
		left join set_entry s on s.session_exercise_id = se.id
		where se.session_id = ${sessionId}
		order by se.order_index asc, s.order_index asc
	`);

	const exercises: SessionDetailExercise[] = [];
	let current: { seId: string; ex: SessionDetailExercise } | null = null;
	for (const r of rows.rows as Record<string, unknown>[]) {
		const seId = r.se_id as string;
		if (!current || current.seId !== seId) {
			current = {
				seId,
				ex: {
					exerciseId: r.exercise_id as string,
					name: r.name as string,
					loadType: r.load_type as string,
					sets: []
				}
			};
			exercises.push(current.ex);
		}
		if (r.set_order !== null && r.set_order !== undefined) {
			current.ex.sets.push({
				weight: (r.weight as string | null) ?? null,
				reps: (r.reps as number | null) ?? null,
				setType: (r.set_type as string) ?? 'working'
			});
		}
	}

	return {
		id: h.id as string,
		date: h.date as string,
		title: (h.title as string | null) ?? null,
		notes: (h.notes as string | null) ?? null,
		activityType: (h.activity_type as string | null) ?? null,
		durationMin: h.duration_min == null ? null : Number(h.duration_min),
		muscleGroups: (h.muscle_groups as string[] | null) ?? null,
		intensity: (h.intensity as string | null) ?? null,
		volume: Number(h.volume),
		exercises
	};
}

// ----- Post-workout summary (records + trends) --------------------------------------------

export type SummaryExercise = {
	exerciseId: string;
	name: string;
	loadType: string;
	setCount: number;
	topSet: { weight: string | null; reps: number | null } | null;
	metric: 'est1rm' | 'reps'; // loaded lifts scored by est-1RM; bodyweight by top reps
	score: number | null; // this session's best (est-1RM lb, or top reps)
	isRecord: boolean; // beat every prior completed session
	isFirst: boolean; // never logged before
	delta: number | null; // score vs the previous session (same unit as `metric`)
};
export type WorkoutSummary = {
	id: string;
	title: string | null;
	date: string;
	startedAt: string | null;
	endedAt: string | null;
	durationMin: number | null;
	volume: number;
	setCount: number;
	exerciseCount: number;
	recordCount: number;
	exercises: SummaryExercise[];
};

/**
 * Summary of one just-completed session: totals + per-exercise best set with a **record** flag
 * (beat all prior sessions) and a **trend** vs the previous session. Loaded lifts are scored by
 * estimated 1RM; bodyweight moves by top reps (no faked tonnage). Ownership-checked; null if the
 * session isn't the user's completed session.
 */
export async function getWorkoutSummary(
	userId: string,
	sessionId: string
): Promise<WorkoutSummary | null> {
	const d = requireDb();
	const head = await d.execute(sql`
		select ws.id, ws.title, ws.date, ws.started_at, ws.ended_at,
			(select coalesce(sum(sv.volume), 0) from set_volume sv where sv.session_id = ws.id) as volume
		from workout_session ws
		where ws.id = ${sessionId} and ws.user_id = ${userId} and ws.status = 'completed'
		limit 1
	`);
	const h = (head.rows as Record<string, unknown>[])[0];
	if (!h) return null;

	// This session's exercises + sets, in order.
	const rows = await d.execute(sql`
		select se.id as se_id, e.id as exercise_id, e.name, e.load_type,
			s.order_index as set_order, s.weight, s.reps
		from session_exercise se
		join exercise e on e.id = se.exercise_id
		left join set_entry s on s.session_exercise_id = se.id
		where se.session_id = ${sessionId}
		order by se.order_index asc, s.order_index asc
	`);
	type Ex = {
		seId: string;
		exerciseId: string;
		name: string;
		loadType: string;
		sets: { weight: string | null; reps: number | null }[];
	};
	const exs: Ex[] = [];
	let cur: Ex | null = null;
	for (const r of rows.rows as Record<string, unknown>[]) {
		const seId = r.se_id as string;
		if (!cur || cur.seId !== seId) {
			cur = {
				seId,
				exerciseId: r.exercise_id as string,
				name: r.name as string,
				loadType: r.load_type as string,
				sets: []
			};
			exs.push(cur);
		}
		if (r.set_order !== null && r.set_order !== undefined)
			cur.sets.push({ weight: (r.weight as string | null) ?? null, reps: (r.reps as number | null) ?? null });
	}
	let setCount = 0;
	for (const e of exs) setCount += e.sets.length;

	// Prior/other completed sessions for these exercises → per-session best est-1RM and best reps.
	const exIds = exs.map((e) => e.exerciseId);
	const hist = exIds.length
		? await d.execute(sql`
			select se.exercise_id, ws.id as session_id, s.weight, s.reps
			from session_exercise se
			join workout_session ws on ws.id = se.session_id
			left join set_entry s on s.session_exercise_id = se.id
			where ws.user_id = ${userId} and ws.status = 'completed'
				and se.exercise_id in ${exIds}
			order by se.exercise_id, ws.date desc, ws.created_at desc
		`)
		: { rows: [] as Record<string, unknown>[] };

	type SScore = { sessionId: string; est: number | null; reps: number | null };
	const byEx = new Map<string, SScore[]>(); // per exercise, sessions in date-desc order
	for (const r of hist.rows as Record<string, unknown>[]) {
		const exId = r.exercise_id as string;
		const sid = r.session_id as string;
		let list = byEx.get(exId);
		if (!list) byEx.set(exId, (list = []));
		let s = list.find((x) => x.sessionId === sid);
		if (!s) list.push((s = { sessionId: sid, est: null, reps: null }));
		const weight = r.weight == null ? null : Number(r.weight);
		const reps = (r.reps as number | null) ?? null;
		const e1 = est1RM(weight, reps);
		if (e1 != null && (s.est == null || e1 > s.est)) s.est = e1;
		if (reps != null && (s.reps == null || reps > s.reps)) s.reps = reps;
	}

	const exercises: SummaryExercise[] = exs.map((e) => {
		const metric: 'est1rm' | 'reps' = e.sets.some((x) => x.weight != null && Number(x.weight) > 0)
			? 'est1rm'
			: 'reps';
		const scoreOf = (s: SScore) => (metric === 'est1rm' ? s.est : s.reps);
		let score: number | null = null;
		let topSet: { weight: string | null; reps: number | null } | null = null;
		for (const st of e.sets) {
			const v = metric === 'est1rm' ? est1RM(st.weight == null ? null : Number(st.weight), st.reps) : st.reps;
			if (v != null && (score == null || v > score)) {
				score = v;
				topSet = st;
			}
		}
		const others = (byEx.get(e.exerciseId) ?? []).filter((s) => s.sessionId !== sessionId);
		const priorScores = others.map(scoreOf).filter((v): v is number => v != null);
		const priorBest = priorScores.length ? Math.max(...priorScores) : null;
		const prev = others.find((s) => scoreOf(s) != null);
		const prevScore = prev ? scoreOf(prev) : null;
		const isFirst = priorScores.length === 0;
		const isRecord = !isFirst && score != null && priorBest != null && score > priorBest;
		const delta = score != null && prevScore != null ? score - prevScore : null;
		return {
			exerciseId: e.exerciseId,
			name: e.name,
			loadType: e.loadType,
			setCount: e.sets.length,
			topSet,
			metric,
			score,
			isRecord,
			isFirst,
			delta
		};
	});

	const started = h.started_at ? new Date(h.started_at as string) : null;
	const ended = h.ended_at ? new Date(h.ended_at as string) : null;
	const durationMin =
		started && ended ? Math.max(0, Math.round((ended.getTime() - started.getTime()) / 60000)) : null;

	return {
		id: h.id as string,
		title: (h.title as string | null) ?? null,
		date: h.date as string,
		startedAt: (h.started_at as string | null) ?? null,
		endedAt: (h.ended_at as string | null) ?? null,
		durationMin,
		volume: Number(h.volume),
		setCount,
		exerciseCount: exs.length,
		recordCount: exercises.filter((x) => x.isRecord).length,
		exercises
	};
}

// ----- Agent review feed (the nightly coaching loop reads this) -----------------------------

export type ReviewSet = {
	weight: string | null;
	reps: number | null;
	targetWeight: string | null;
	targetReps: number | null;
	completed: boolean;
};
export type ReviewExercise = { exerciseId: string; name: string; loadType: string; sets: ReviewSet[] };
export type ReviewSession = {
	id: string;
	date: string;
	title: string | null;
	source: string;
	templateId: string | null;
	// Non-lifting activity session ("Hoops"): activityType set, exercises empty. Lets the
	// coaching agent tell an activity day from a rest day.
	activityType: string | null;
	durationMin: number | null;
	// Freeform LIFTING session: muscleGroups + intensity set, exercises empty. The coaching agent
	// should read it as real work with unknown sets/reps — NOT a progression event (no targets to
	// compare), and NOT a rest day.
	muscleGroups: string[] | null;
	intensity: string | null;
	exercises: ReviewExercise[];
};

/**
 * Recent COMPLETED sessions with per-set **actuals AND the prescription target** (+ template link),
 * so the coaching agent can compare what the user did to what the template asked and decide nudges.
 * Most recent first; optional `since` (YYYY-MM-DD) to fetch only new sessions since the last review.
 */
export async function getReviewSessions(
	userId: string,
	opts: { limit?: number; since?: string } = {}
): Promise<ReviewSession[]> {
	const d = requireDb();
	await ensureActivityColumns();
	await ensureFreeformColumns();
	const limit = Math.min(50, Math.max(1, opts.limit ?? 10));
	const heads = await d.execute(sql`
		select id, date, title, source, template_id, activity_type, duration_min,
			muscle_groups, intensity
		from workout_session
		where user_id = ${userId} and status = 'completed'
			${opts.since ? sql`and date >= ${opts.since}` : sql``}
		order by date desc, created_at desc
		limit ${limit}
	`);
	const headRows = heads.rows as Record<string, unknown>[];
	if (!headRows.length) return [];
	const ids = headRows.map((r) => r.id as string);
	const rows = await d.execute(sql`
		select ws.id as session_id, se.id as se_id, e.id as exercise_id, e.name, e.load_type,
			s.order_index as set_order, s.weight, s.reps, s.target_weight, s.target_reps, s.completed_at
		from workout_session ws
		join session_exercise se on se.session_id = ws.id
		join exercise e on e.id = se.exercise_id
		left join set_entry s on s.session_exercise_id = se.id
		where ws.id in ${ids}
		order by se.order_index asc, s.order_index asc
	`);
	const exBySession = new Map<string, { seId: string; ex: ReviewExercise }[]>();
	for (const r of rows.rows as Record<string, unknown>[]) {
		const sid = r.session_id as string;
		const seId = r.se_id as string;
		let list = exBySession.get(sid);
		if (!list) exBySession.set(sid, (list = []));
		let cur = list.find((x) => x.seId === seId);
		if (!cur) {
			cur = {
				seId,
				ex: {
					exerciseId: r.exercise_id as string,
					name: r.name as string,
					loadType: r.load_type as string,
					sets: []
				}
			};
			list.push(cur);
		}
		if (r.set_order !== null && r.set_order !== undefined) {
			cur.ex.sets.push({
				weight: (r.weight as string | null) ?? null,
				reps: (r.reps as number | null) ?? null,
				targetWeight: (r.target_weight as string | null) ?? null,
				targetReps: (r.target_reps as number | null) ?? null,
				completed: r.completed_at != null
			});
		}
	}
	return headRows.map((h) => ({
		id: h.id as string,
		date: h.date as string,
		title: (h.title as string | null) ?? null,
		source: h.source as string,
		templateId: (h.template_id as string | null) ?? null,
		activityType: (h.activity_type as string | null) ?? null,
		durationMin: h.duration_min == null ? null : Number(h.duration_min),
		muscleGroups: (h.muscle_groups as string[] | null) ?? null,
		intensity: (h.intensity as string | null) ?? null,
		exercises: (exBySession.get(h.id as string) ?? []).map((x) => x.ex)
	}));
}

export type ExerciseHistorySession = {
	sessionId: string;
	date: string;
	sets: { weight: string | null; reps: number | null }[];
	topEst1RM: number | null;
};
export type ExerciseHistory = {
	exerciseId: string;
	name: string;
	loadType: string;
	bestEst1RM: number | null;
	bestSet: { weight: string | null; reps: number | null } | null;
	sessions: ExerciseHistorySession[];
};

/** Per-exercise history: chronological past sessions + best set / estimated 1RM. */
export async function getExerciseHistory(
	userId: string,
	exerciseId: string
): Promise<ExerciseHistory | null> {
	const d = requireDb();
	const ex = await d.execute(sql`
		select id, name, load_type from exercise where id = ${exerciseId} limit 1
	`);
	const e = (ex.rows as Record<string, unknown>[])[0];
	if (!e) return null;

	const rows = await d.execute(sql`
		select ws.id as session_id, ws.date, s.order_index as set_order, s.weight, s.reps
		from session_exercise se
		join workout_session ws on ws.id = se.session_id
		left join set_entry s on s.session_exercise_id = se.id
		where se.exercise_id = ${exerciseId} and ws.user_id = ${userId} and ws.status = 'completed'
		order by ws.date desc, ws.created_at desc, s.order_index asc
	`);

	const sessions: ExerciseHistorySession[] = [];
	let bestEst1RM: number | null = null;
	let bestSet: { weight: string | null; reps: number | null } | null = null;
	let cur: ExerciseHistorySession | null = null;
	for (const r of rows.rows as Record<string, unknown>[]) {
		const sid = r.session_id as string;
		if (!cur || cur.sessionId !== sid) {
			cur = { sessionId: sid, date: r.date as string, sets: [], topEst1RM: null };
			sessions.push(cur);
		}
		if (r.set_order === null || r.set_order === undefined) continue;
		const weight = (r.weight as string | null) ?? null;
		const reps = (r.reps as number | null) ?? null;
		cur.sets.push({ weight, reps });
		const e1 = est1RM(weight == null ? null : Number(weight), reps);
		if (e1 != null && (cur.topEst1RM == null || e1 > cur.topEst1RM)) cur.topEst1RM = e1;
		if (e1 != null && (bestEst1RM == null || e1 > bestEst1RM)) {
			bestEst1RM = e1;
			bestSet = { weight, reps };
		}
	}

	return {
		exerciseId: e.id as string,
		name: e.name as string,
		loadType: e.load_type as string,
		bestEst1RM,
		bestSet,
		sessions
	};
}
