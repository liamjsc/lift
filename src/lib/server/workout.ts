import { and, asc, desc, eq, inArray, max, sql } from 'drizzle-orm';
import { env } from '$env/dynamic/private';
import { db } from './db';
import { exercise, sessionExercise, setEntry, user, workoutSession } from './db/schema';

/**
 * Server-side data + mutation helpers for the active-workout screen (Phase 4).
 *
 * v1 model:
 *  - "Today's workout" = the single `workout_session` whose `date` is today (in APP_TZ)
 *    for the active user. It is created lazily (on the first mutation) so merely opening
 *    the screen never leaves an empty session behind.
 *  - "Previous" for an exercise = the sets from the most recent PRIOR session (date < today)
 *    that contained that exercise. Used both to render the read-only Previous column and to
 *    pre-fill a freshly-added exercise's set rows.
 *
 * Auth comes later (Phase 4b: Better Auth + Discord). For now everything runs against the
 * existing seeded user `liam`; `getActiveUserId()` is the single seam to replace then.
 */

// Imported data is Pacific-aligned (session dates stored at 00:00 PT). Configurable via env.
const APP_TZ = env.APP_TZ ?? 'America/Los_Angeles';
const ACTIVE_USERNAME = 'liam';

export type SetRow = {
	id: string;
	orderIndex: number;
	weight: string | null;
	reps: number | null;
	completedAt: string | null;
};

export type PrevSet = { weight: string | null; reps: number | null };

export type ExerciseCard = {
	sessionExerciseId: string;
	exerciseId: string;
	name: string;
	loadType: string;
	orderIndex: number;
	sets: SetRow[];
	previous: PrevSet[];
	previousDate: string | null;
};

export type SessionStatus = 'planned' | 'active' | 'completed';

export type WorkoutData = {
	sessionId: string | null;
	status: SessionStatus | null; // null = no current session (empty state)
	title: string | null;
	date: string; // today (the screen's calendar context)
	exercises: ExerciseCard[];
};

function requireDb() {
	if (!db) throw new Error('DATABASE_URL not configured');
	return db;
}

/** Today's calendar date (YYYY-MM-DD) in the app timezone. */
export function todayString(): string {
	return new Intl.DateTimeFormat('en-CA', { timeZone: APP_TZ }).format(new Date());
}

let cachedUserId: string | null = null;
/** Resolve the active user's internal id. Single seam to swap for real auth later. */
export async function getActiveUserId(): Promise<string> {
	if (cachedUserId) return cachedUserId;
	const d = requireDb();
	const rows = await d
		.select({ id: user.id })
		.from(user)
		.where(eq(user.username, ACTIVE_USERNAME))
		.limit(1);
	if (!rows.length) throw new Error(`active user "${ACTIVE_USERNAME}" not found`);
	cachedUserId = rows[0].id;
	return cachedUserId;
}

type CurrentSession = {
	id: string;
	status: SessionStatus;
	title: string | null;
	date: string;
};

/**
 * The session the screen operates on, without creating one:
 *   1. an `active` session dated today (something in progress), else
 *   2. the most recent `planned` session (the "upcoming" workout), else
 *   3. null (empty state).
 * Active-today is preferred so that once you Start, the in-progress session leads.
 */
async function getCurrentSession(userId: string): Promise<CurrentSession | null> {
	const d = requireDb();
	const cols = {
		id: workoutSession.id,
		status: sql<SessionStatus>`${workoutSession.status}`,
		title: workoutSession.title,
		date: workoutSession.date
	};
	const active = await d
		.select(cols)
		.from(workoutSession)
		.where(
			and(
				eq(workoutSession.userId, userId),
				eq(workoutSession.status, 'active'),
				eq(workoutSession.date, todayString())
			)
		)
		.limit(1);
	if (active.length) return active[0];
	const planned = await d
		.select(cols)
		.from(workoutSession)
		.where(and(eq(workoutSession.userId, userId), eq(workoutSession.status, 'planned')))
		.orderBy(desc(workoutSession.createdAt))
		.limit(1);
	return planned.length ? planned[0] : null;
}

/**
 * The session to mutate — the current one (planned or active-today) if any, else a freshly
 * created `active` today session. Adding to a `planned` session keeps it planned (you're
 * editing the queued workout); it only flips to `active` when a set is completed / Start is hit.
 */
export async function getOrCreateCurrentSession(userId: string): Promise<string> {
	const current = await getCurrentSession(userId);
	if (current) return current.id;
	const d = requireDb();
	const inserted = await d
		.insert(workoutSession)
		.values({ userId, date: todayString(), status: 'active', source: 'manual', startedAt: new Date() })
		.returning({ id: workoutSession.id });
	return inserted[0].id;
}

/** Start the upcoming (planned) workout: flip it to active, date today, stamp startedAt. */
export async function startWorkout(userId: string): Promise<void> {
	const d = requireDb();
	await d
		.update(workoutSession)
		.set({ status: 'active', date: todayString(), startedAt: new Date() })
		.where(and(eq(workoutSession.userId, userId), eq(workoutSession.status, 'planned')));
}

/** Finish the in-progress (active) workout: flip to completed, stamp endedAt. */
export async function finishWorkout(userId: string): Promise<void> {
	const d = requireDb();
	await d
		.update(workoutSession)
		.set({ status: 'completed', endedAt: new Date() })
		.where(and(eq(workoutSession.userId, userId), eq(workoutSession.status, 'active')));
}

/**
 * Sets from the most recent COMPLETED session that contained `exerciseId`.
 * Returned in set order. Empty if the exercise has never been logged before. Keying on
 * `completed` (not date) means an in-progress or planned session never counts as its own
 * "previous", and avoids date paradoxes for planned/future-dated workouts.
 */
async function getPreviousSets(
	userId: string,
	exerciseId: string
): Promise<{ date: string | null; sets: PrevSet[] }> {
	const d = requireDb();
	// Most recent completed session_exercise for this exercise+user.
	const prior = await d
		.select({ seId: sessionExercise.id, date: workoutSession.date })
		.from(sessionExercise)
		.innerJoin(workoutSession, eq(workoutSession.id, sessionExercise.sessionId))
		.where(
			and(
				eq(workoutSession.userId, userId),
				eq(sessionExercise.exerciseId, exerciseId),
				eq(workoutSession.status, 'completed')
			)
		)
		.orderBy(desc(workoutSession.date))
		.limit(1);
	if (!prior.length) return { date: null, sets: [] };
	const sets = await d
		.select({ weight: setEntry.weight, reps: setEntry.reps })
		.from(setEntry)
		.where(eq(setEntry.sessionExerciseId, prior[0].seId))
		.orderBy(asc(setEntry.orderIndex));
	return { date: prior[0].date, sets };
}

/** Build the full active-workout payload (does not create a session). */
export async function getWorkoutData(userId: string): Promise<WorkoutData> {
	const d = requireDb();
	const date = todayString();
	const current = await getCurrentSession(userId);
	if (!current) return { sessionId: null, status: null, title: null, date, exercises: [] };
	const sessionId = current.id;

	const ses = await d
		.select({
			sessionExerciseId: sessionExercise.id,
			exerciseId: sessionExercise.exerciseId,
			orderIndex: sessionExercise.orderIndex,
			name: exercise.name,
			loadType: exercise.loadType
		})
		.from(sessionExercise)
		.innerJoin(exercise, eq(exercise.id, sessionExercise.exerciseId))
		.where(eq(sessionExercise.sessionId, sessionId))
		.orderBy(asc(sessionExercise.orderIndex));

	const exercises: ExerciseCard[] = [];
	for (const se of ses) {
		const sets = await d
			.select({
				id: setEntry.id,
				orderIndex: setEntry.orderIndex,
				weight: setEntry.weight,
				reps: setEntry.reps,
				completedAt: sql<string | null>`${setEntry.completedAt}`
			})
			.from(setEntry)
			.where(eq(setEntry.sessionExerciseId, se.sessionExerciseId))
			.orderBy(asc(setEntry.orderIndex));
		const prev = await getPreviousSets(userId, se.exerciseId);
		exercises.push({
			...se,
			sets: sets.map((s) => ({ ...s, completedAt: s.completedAt ?? null })),
			previous: prev.sets,
			previousDate: prev.date
		});
	}
	return { sessionId, status: current.status, title: current.title, date, exercises };
}

/** Build a single ExerciseCard payload for an existing session_exercise. */
async function buildCard(userId: string, seId: string): Promise<ExerciseCard> {
	const d = requireDb();
	const rows = await d
		.select({
			sessionExerciseId: sessionExercise.id,
			exerciseId: sessionExercise.exerciseId,
			orderIndex: sessionExercise.orderIndex,
			name: exercise.name,
			loadType: exercise.loadType
		})
		.from(sessionExercise)
		.innerJoin(exercise, eq(exercise.id, sessionExercise.exerciseId))
		.where(eq(sessionExercise.id, seId))
		.limit(1);
	const se = rows[0];
	const sets = await d
		.select({
			id: setEntry.id,
			orderIndex: setEntry.orderIndex,
			weight: setEntry.weight,
			reps: setEntry.reps,
			completedAt: sql<string | null>`${setEntry.completedAt}`
		})
		.from(setEntry)
		.where(eq(setEntry.sessionExerciseId, seId))
		.orderBy(asc(setEntry.orderIndex));
	const prev = await getPreviousSets(userId, se.exerciseId);
	return {
		...se,
		sets: sets.map((s) => ({ ...s, completedAt: s.completedAt ?? null })),
		previous: prev.sets,
		previousDate: prev.date
	};
}

// A session is editable while it's the user's and not yet completed (planned or active).
const EDITABLE = ['planned', 'active'] as const;

/** Verify a session_exercise belongs to an editable session of the user; returns sessionId. */
async function assertOwnedSessionExercise(userId: string, seId: string): Promise<string> {
	const d = requireDb();
	const rows = await d
		.select({ sessionId: sessionExercise.sessionId })
		.from(sessionExercise)
		.innerJoin(workoutSession, eq(workoutSession.id, sessionExercise.sessionId))
		.where(
			and(
				eq(sessionExercise.id, seId),
				eq(workoutSession.userId, userId),
				inArray(workoutSession.status, EDITABLE)
			)
		)
		.limit(1);
	if (!rows.length) throw new Error('session_exercise not found or not editable');
	return rows[0].sessionId;
}

/** Verify a set belongs to an editable session; returns { seId, sessionId, status }. */
async function assertOwnedSet(
	userId: string,
	setId: string
): Promise<{ seId: string; sessionId: string; status: SessionStatus }> {
	const d = requireDb();
	const rows = await d
		.select({
			seId: setEntry.sessionExerciseId,
			sessionId: sessionExercise.sessionId,
			status: sql<SessionStatus>`${workoutSession.status}`
		})
		.from(setEntry)
		.innerJoin(sessionExercise, eq(sessionExercise.id, setEntry.sessionExerciseId))
		.innerJoin(workoutSession, eq(workoutSession.id, sessionExercise.sessionId))
		.where(
			and(
				eq(setEntry.id, setId),
				eq(workoutSession.userId, userId),
				inArray(workoutSession.status, EDITABLE)
			)
		)
		.limit(1);
	if (!rows.length) throw new Error('set not found or not editable');
	return rows[0];
}

/**
 * Add an exercise to today's session (creating the session if needed). Pre-fills set rows
 * from the previous session for that exercise (uncompleted), or one empty row if brand-new.
 */
export async function addExercise(userId: string, exerciseId: string): Promise<ExerciseCard> {
	const d = requireDb();
	const sessionId = await getOrCreateCurrentSession(userId);
	const nextOrder = await d
		.select({ m: max(sessionExercise.orderIndex) })
		.from(sessionExercise)
		.where(eq(sessionExercise.sessionId, sessionId));
	const orderIndex = (nextOrder[0].m ?? -1) + 1;
	const inserted = await d
		.insert(sessionExercise)
		.values({ sessionId, exerciseId, orderIndex })
		.returning({ id: sessionExercise.id });
	const seId = inserted[0].id;

	const prev = await getPreviousSets(userId, exerciseId);
	const seed = prev.sets.length ? prev.sets : [{ weight: null, reps: null }];
	await d.insert(setEntry).values(
		seed.map((s, i) => ({
			sessionExerciseId: seId,
			orderIndex: i,
			weight: s.weight,
			reps: s.reps
		}))
	);
	return buildCard(userId, seId);
}

/** Remove an exercise (and its sets via cascade) from today's session. */
export async function removeExercise(userId: string, seId: string): Promise<void> {
	await assertOwnedSessionExercise(userId, seId);
	const d = requireDb();
	await d.delete(sessionExercise).where(eq(sessionExercise.id, seId));
}

/** Reorder exercises by an explicit ordered list of session_exercise ids. */
export async function reorderExercises(userId: string, orderedIds: string[]): Promise<void> {
	const d = requireDb();
	for (let i = 0; i < orderedIds.length; i++) {
		await assertOwnedSessionExercise(userId, orderedIds[i]);
		await d
			.update(sessionExercise)
			.set({ orderIndex: i })
			.where(eq(sessionExercise.id, orderedIds[i]));
	}
}

/** Append a set to an exercise, defaulting weight/reps to the last set on that exercise. */
export async function addSet(
	userId: string,
	seId: string,
	init?: { weight?: string | null; reps?: number | null }
): Promise<SetRow> {
	await assertOwnedSessionExercise(userId, seId);
	const d = requireDb();
	const last = await d
		.select({ weight: setEntry.weight, reps: setEntry.reps, m: setEntry.orderIndex })
		.from(setEntry)
		.where(eq(setEntry.sessionExerciseId, seId))
		.orderBy(desc(setEntry.orderIndex))
		.limit(1);
	const orderIndex = last.length ? last[0].m + 1 : 0;
	const weight = init?.weight ?? last[0]?.weight ?? null;
	const reps = init?.reps ?? last[0]?.reps ?? null;
	const inserted = await d
		.insert(setEntry)
		.values({ sessionExerciseId: seId, orderIndex, weight, reps })
		.returning({
			id: setEntry.id,
			orderIndex: setEntry.orderIndex,
			weight: setEntry.weight,
			reps: setEntry.reps,
			completedAt: sql<string | null>`${setEntry.completedAt}`
		});
	return { ...inserted[0], completedAt: inserted[0].completedAt ?? null };
}

/** Update a set's weight/reps and/or completion state. Autosave target. */
export async function updateSet(
	userId: string,
	setId: string,
	patch: { weight?: string | null; reps?: number | null; completed?: boolean }
): Promise<SetRow> {
	const owned = await assertOwnedSet(userId, setId);
	const d = requireDb();
	const values: Record<string, unknown> = {};
	if ('weight' in patch) values.weight = patch.weight;
	if ('reps' in patch) values.reps = patch.reps;
	if ('completed' in patch) values.completedAt = patch.completed ? new Date() : null;
	const updated = await d
		.update(setEntry)
		.set(values)
		.where(eq(setEntry.id, setId))
		.returning({
			id: setEntry.id,
			orderIndex: setEntry.orderIndex,
			weight: setEntry.weight,
			reps: setEntry.reps,
			completedAt: sql<string | null>`${setEntry.completedAt}`
		});
	// Completing a set on a still-planned (upcoming) session implicitly starts it.
	if (patch.completed && owned.status === 'planned') {
		await d
			.update(workoutSession)
			.set({ status: 'active', date: todayString(), startedAt: new Date() })
			.where(eq(workoutSession.id, owned.sessionId));
	}
	return { ...updated[0], completedAt: updated[0].completedAt ?? null };
}

/** Delete a single set. */
export async function deleteSet(userId: string, setId: string): Promise<void> {
	await assertOwnedSet(userId, setId);
	const d = requireDb();
	await d.delete(setEntry).where(eq(setEntry.id, setId));
}

/** Catalog search for the add-exercise picker. Matches name or alias, prefix-weighted. */
export async function searchExercises(
	q: string,
	limit = 30
): Promise<{ id: string; name: string; loadType: string; equipment: string | null }[]> {
	const d = requireDb();
	const term = q.trim();
	if (!term) {
		const rows = await d
			.select({
				id: exercise.id,
				name: exercise.name,
				loadType: exercise.loadType,
				equipment: exercise.equipment
			})
			.from(exercise)
			.orderBy(asc(exercise.name))
			.limit(limit);
		return rows;
	}
	const like = `%${term.toLowerCase()}%`;
	const prefix = `${term.toLowerCase()}%`;
	const result = await d.execute(sql`
		select e.id, e.name, e.load_type as "loadType", e.equipment
		from exercise e
		where e.name ilike ${like}
		   or exists (select 1 from exercise_alias a where a.exercise_id = e.id and a.alias ilike ${like})
		order by (e.name ilike ${prefix}) desc, length(e.name) asc, e.name asc
		limit ${limit}
	`);
	return result.rows as { id: string; name: string; loadType: string; equipment: string | null }[];
}
