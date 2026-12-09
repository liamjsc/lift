import { and, asc, desc, eq, inArray, isNull, max, notInArray, sql } from 'drizzle-orm';
import { env } from '$env/dynamic/private';
import { db } from './db';
import { exercise, exerciseAlias, sessionExercise, setEntry, workoutSession } from './db/schema';
import { logActivity } from './activity';
import { logFreeform, validateFreeformInput, type Intensity } from './freeform';

/**
 * Server-side data + mutation helpers for the active-workout screen (Phase 4 / 4c).
 * Every function takes the authenticated `userId` (Better Auth session, wired in Phase 4b);
 * all reads/mutations are scoped to that user.
 *
 * Session model (Phase 4c lifecycle):
 *  - The screen operates on the user's "current" session: an `active` session dated today,
 *    else the most recent `planned` ("upcoming") session, else none (created lazily on the
 *    first mutation so opening the screen never leaves an empty session behind).
 *  - "Previous" for an exercise = the sets from the most recent COMPLETED session that
 *    contained it — feeds the read-only Previous column and the pre-fill on a freshly added
 *    exercise.
 */

// Imported data is Pacific-aligned (session dates stored at 00:00 PT). Configurable via env.
const APP_TZ = env.APP_TZ ?? 'America/Los_Angeles';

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
	supersetGroup: string | null;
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

/**
 * Finish the in-progress (active) workout: prune anything the user never actually did, then flip
 * to completed and stamp endedAt. Returns its id (null if there was no active session).
 *
 * A session started from a queued/template workout pre-fills every planned exercise with
 * uncompleted sets (completedAt = null). On Finish we drop those un-ticked sets, and any exercise
 * left with no sets, so a completed session records ONLY what was performed. Without this, the
 * never-done exercises ride along as completed=false sets and inflate history counts/volume,
 * fabricate PRs in the post-workout summary, and poison the next session's "previous" pre-fill.
 */
export async function finishWorkout(userId: string): Promise<string | null> {
	const d = requireDb();
	const active = await d
		.select({ id: workoutSession.id })
		.from(workoutSession)
		.where(and(eq(workoutSession.userId, userId), eq(workoutSession.status, 'active')))
		.orderBy(desc(workoutSession.startedAt))
		.limit(1);
	if (!active.length) return null;
	const sessionId = active[0].id;

	// Drop sets the user never ticked done (pre-filled from the plan/template but not performed).
	await d.delete(setEntry).where(
		and(
			isNull(setEntry.completedAt),
			inArray(
				setEntry.sessionExerciseId,
				d
					.select({ id: sessionExercise.id })
					.from(sessionExercise)
					.where(eq(sessionExercise.sessionId, sessionId))
			)
		)
	);

	// Drop exercises left with no sets (never touched).
	const withSets = await d
		.selectDistinct({ id: setEntry.sessionExerciseId })
		.from(setEntry)
		.innerJoin(sessionExercise, eq(sessionExercise.id, setEntry.sessionExerciseId))
		.where(eq(sessionExercise.sessionId, sessionId));
	const keepIds = withSets.map((r) => r.id);
	await d.delete(sessionExercise).where(
		and(
			eq(sessionExercise.sessionId, sessionId),
			keepIds.length ? notInArray(sessionExercise.id, keepIds) : undefined
		)
	);

	// Flip to completed LAST, so a mid-prune failure leaves the session active and retryable.
	await d
		.update(workoutSession)
		.set({ status: 'completed', endedAt: new Date() })
		.where(eq(workoutSession.id, sessionId));
	return sessionId;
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
			supersetGroup: sessionExercise.supersetGroup,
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
			supersetGroup: sessionExercise.supersetGroup,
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

// ----- Phase 4c: agent-authored "upcoming" workouts ---------------------------------------

/** Resolve an exercise by exact (case-insensitive) name or alias. Null if no match. */
export async function resolveExerciseByName(name: string): Promise<string | null> {
	const d = requireDb();
	const n = name.trim();
	if (!n) return null;
	const byName = await d
		.select({ id: exercise.id })
		.from(exercise)
		.where(sql`lower(${exercise.name}) = lower(${n})`)
		.limit(1);
	if (byName.length) return byName[0].id;
	const byAlias = await d
		.select({ id: exerciseAlias.exerciseId })
		.from(exerciseAlias)
		.where(sql`lower(${exerciseAlias.alias}) = lower(${n})`)
		.limit(1);
	return byAlias.length ? byAlias[0].id : null;
}

export type UpcomingSpec = {
	title?: string | null;
	date?: string | null;
	replace?: boolean;
	exercises: {
		name?: string;
		exerciseId?: string;
		sets: { weight?: number | string | null; reps?: number | null }[];
	}[];
};

/** Thrown when one or more exercise names can't be resolved; the endpoint maps it to 422. */
export class UnresolvedExercisesError extends Error {
	unresolved: { name: string; suggestions: string[] }[];
	constructor(unresolved: { name: string; suggestions: string[] }[]) {
		super('unresolved exercises');
		this.name = 'UnresolvedExercisesError';
		this.unresolved = unresolved;
	}
}
/** Thrown when an upcoming workout already exists and `replace` wasn't set (→ 409). */
export class UpcomingExistsError extends Error {
	constructor() {
		super('an upcoming workout already exists');
		this.name = 'UpcomingExistsError';
	}
}

/**
 * Validate one exercise's `sets` array into normalized {weight, reps}. Shared by the upcoming
 * and the history-import validators. `at` is the field path used in problem messages.
 */
function parseSets(
	raw: unknown,
	problems: string[],
	at: string
): { weight?: number | null; reps?: number | null }[] {
	const sets: { weight?: number | null; reps?: number | null }[] = [];
	if (raw != null && !Array.isArray(raw)) {
		problems.push(`${at} must be an array`);
		return sets;
	}
	if (!Array.isArray(raw)) return sets;
	raw.forEach((sRaw, j) => {
		if (sRaw == null || typeof sRaw !== 'object') {
			problems.push(`${at}[${j}] must be an object`);
			return;
		}
		const s = sRaw as Record<string, unknown>;
		const where = `${at}[${j}]`;
		let weight: number | null | undefined;
		let reps: number | null | undefined;
		if ('weight' in s) {
			if (s.weight === null) weight = null;
			else if (typeof s.weight === 'number') weight = s.weight;
			else if (typeof s.weight === 'string' && s.weight.trim() !== '' && !isNaN(Number(s.weight)))
				weight = Number(s.weight);
			else problems.push(`${where}.weight must be a number (lb) or null`);
		}
		if ('reps' in s) {
			if (s.reps === null) reps = null;
			else if (Number.isInteger(s.reps)) reps = s.reps as number;
			else if (typeof s.reps === 'string' && /^\d+$/.test(s.reps.trim())) reps = Number(s.reps);
			else problems.push(`${where}.reps must be an integer or null`);
		}
		// Catch wrong field names (e.g. {lbs, rep}) instead of silently dropping the set.
		const keys = Object.keys(s);
		if (keys.length > 0 && !('weight' in s) && !('reps' in s)) {
			problems.push(`${where} has unrecognized fields (${keys.join(', ')}) — use "weight" and/or "reps"`);
		}
		sets.push({ weight, reps });
	});
	return sets;
}

/**
 * Validate + normalize an agent-supplied request body into an UpcomingSpec. We force callers
 * to our standard rather than guessing at variant shapes (lbs/kg, "3x8" strings, etc.) — the
 * agent translates, and gets precise field-level errors back if it doesn't. Returns the spec
 * or a list of problems (→ 400) so the agent can self-correct.
 */
export function validateUpcomingSpec(
	body: unknown
): { spec: UpcomingSpec } | { problems: string[] } {
	const problems: string[] = [];
	if (body == null || typeof body !== 'object') return { problems: ['body must be a JSON object'] };
	const b = body as Record<string, unknown>;

	if (b.unit != null && !['lb', 'lbs', 'pound', 'pounds'].includes(String(b.unit).toLowerCase())) {
		problems.push(`unit "${b.unit}" not supported — weights are in pounds; omit "unit" or use "lb"`);
	}
	if (b.date != null && !/^\d{4}-\d{2}-\d{2}$/.test(String(b.date))) {
		problems.push(`date "${b.date}" must be in YYYY-MM-DD format`);
	}
	if (!Array.isArray(b.exercises) || b.exercises.length === 0) {
		problems.push('"exercises" must be a non-empty array');
	}

	const exercises: UpcomingSpec['exercises'] = [];
	if (Array.isArray(b.exercises)) {
		b.exercises.forEach((exRaw, i) => {
			if (exRaw == null || typeof exRaw !== 'object') {
				problems.push(`exercises[${i}] must be an object`);
				return;
			}
			const ex = exRaw as Record<string, unknown>;
			const name = typeof ex.name === 'string' ? ex.name : undefined;
			const exerciseId = typeof ex.exerciseId === 'string' ? ex.exerciseId : undefined;
			if (!name && !exerciseId) problems.push(`exercises[${i}] needs a "name" (or "exerciseId")`);

			const sets = parseSets(ex.sets, problems, `exercises[${i}].sets`);
			exercises.push({ name, exerciseId, sets });
		});
	}

	if (problems.length) return { problems };
	return {
		spec: {
			title: typeof b.title === 'string' ? b.title : null,
			date: typeof b.date === 'string' ? b.date : null,
			replace: b.replace === true,
			exercises
		}
	};
}

/**
 * Create (or replace) the user's upcoming `planned` workout from an agent-supplied spec.
 * Resolves every exercise name first; if any fail, throws UnresolvedExercisesError (no
 * partial workout). Sets are created uncompleted — they become the screen's pre-fill.
 */
export async function createUpcomingWorkout(
	userId: string,
	spec: UpcomingSpec
): Promise<{ sessionId: string }> {
	const d = requireDb();

	// Resolve all exercises up front.
	const resolved: { exerciseId: string; sets: UpcomingSpec['exercises'][number]['sets'] }[] = [];
	const unresolved: { name: string; suggestions: string[] }[] = [];
	for (const ex of spec.exercises) {
		let id = ex.exerciseId ?? null;
		if (!id && ex.name) id = await resolveExerciseByName(ex.name);
		if (!id) {
			const sugg = ex.name ? await searchExercises(ex.name, 5) : [];
			unresolved.push({ name: ex.name ?? '(no name)', suggestions: sugg.map((s) => s.name) });
		} else {
			resolved.push({ exerciseId: id, sets: ex.sets ?? [] });
		}
	}
	if (unresolved.length) throw new UnresolvedExercisesError(unresolved);

	// Handle an existing upcoming workout.
	const existing = await d
		.select({ id: workoutSession.id })
		.from(workoutSession)
		.where(and(eq(workoutSession.userId, userId), eq(workoutSession.status, 'planned')));
	if (existing.length) {
		if (!spec.replace) throw new UpcomingExistsError();
		await d.delete(workoutSession).where(
			and(eq(workoutSession.userId, userId), eq(workoutSession.status, 'planned'))
		);
	}

	const ws = await d
		.insert(workoutSession)
		.values({
			userId,
			date: spec.date ?? todayString(),
			title: spec.title ?? null,
			status: 'planned',
			source: 'agent'
		})
		.returning({ id: workoutSession.id });
	const sessionId = ws[0].id;

	for (let i = 0; i < resolved.length; i++) {
		const r = resolved[i];
		const se = await d
			.insert(sessionExercise)
			.values({ sessionId, exerciseId: r.exerciseId, orderIndex: i })
			.returning({ id: sessionExercise.id });
		const seId = se[0].id;
		const rows = (r.sets.length ? r.sets : [{ weight: null, reps: null }]).map((s, j) => ({
			sessionExerciseId: seId,
			orderIndex: j,
			weight: s.weight == null ? null : String(s.weight),
			reps: s.reps ?? null
		}));
		await d.insert(setEntry).values(rows);
	}
	return { sessionId };
}

export type UpcomingWorkout = {
	sessionId: string;
	title: string | null;
	date: string;
	exercises: { name: string; loadType: string; sets: { weight: string | null; reps: number | null }[] }[];
};

/** The user's current upcoming (planned) workout, or null. */
export async function getUpcomingWorkout(userId: string): Promise<UpcomingWorkout | null> {
	const d = requireDb();
	const ws = await d
		.select({ id: workoutSession.id, title: workoutSession.title, date: workoutSession.date })
		.from(workoutSession)
		.where(and(eq(workoutSession.userId, userId), eq(workoutSession.status, 'planned')))
		.orderBy(desc(workoutSession.createdAt))
		.limit(1);
	if (!ws.length) return null;
	const rows = await d
		.select({
			seId: sessionExercise.id,
			order: sessionExercise.orderIndex,
			name: exercise.name,
			loadType: exercise.loadType,
			weight: setEntry.weight,
			reps: setEntry.reps,
			setOrder: setEntry.orderIndex
		})
		.from(sessionExercise)
		.innerJoin(exercise, eq(exercise.id, sessionExercise.exerciseId))
		.leftJoin(setEntry, eq(setEntry.sessionExerciseId, sessionExercise.id))
		.where(eq(sessionExercise.sessionId, ws[0].id))
		.orderBy(asc(sessionExercise.orderIndex), asc(setEntry.orderIndex));
	const exercises: UpcomingWorkout['exercises'] = [];
	let curSe: string | null = null;
	for (const r of rows) {
		if (curSe !== r.seId) {
			exercises.push({ name: r.name, loadType: r.loadType, sets: [] });
			curSe = r.seId;
		}
		if (r.setOrder !== null) exercises[exercises.length - 1].sets.push({ weight: r.weight, reps: r.reps });
	}
	return { sessionId: ws[0].id, title: ws[0].title, date: ws[0].date, exercises };
}

/** Clear the user's upcoming (planned) workout(s). Returns how many were removed. */
export async function clearUpcomingWorkout(userId: string): Promise<number> {
	const d = requireDb();
	const del = await d
		.delete(workoutSession)
		.where(and(eq(workoutSession.userId, userId), eq(workoutSession.status, 'planned')))
		.returning({ id: workoutSession.id });
	return del.length;
}

// ----- Batch history import (agent-authored onboarding) -----------------------------------

/** True if the user has any completed (logged or imported) session — used to gate onboarding. */
export async function hasCompletedSessions(userId: string): Promise<boolean> {
	const d = requireDb();
	const rows = await d
		.select({ id: workoutSession.id })
		.from(workoutSession)
		.where(and(eq(workoutSession.userId, userId), eq(workoutSession.status, 'completed')))
		.limit(1);
	return rows.length > 0;
}

/**
 * Import limits per request. Liam's whole history on 2026-12-09 was 163 sessions and 738 sets,
 * about 37 KB as import JSON, so one request holds 3x his sessions and 13x his sets.
 */
export const IMPORT_MAX_WORKOUTS = 500;
export const IMPORT_MAX_SETS = 10_000;
export const IMPORT_MAX_BYTES = 1_000_000;

export type ImportSpec = {
	replace?: boolean;
	workouts: {
		date: string;
		title?: string | null;
		exercises?: {
			name?: string;
			exerciseId?: string;
			sets: { weight?: number | string | null; reps?: number | null }[];
		}[];
		/** Non-lifting entry ("Hoops", "Running") — mutually exclusive with `exercises`. */
		activity?: string;
		/**
		 * Freeform LIFTING entry — they lifted but the sets/reps weren't recorded. Big-6 group
		 * names + effort; mutually exclusive with both `exercises` and `activity`.
		 */
		muscleGroups?: string[];
		intensity?: Intensity;
		durationMin?: number | null;
		notes?: string | null;
	}[];
};

/**
 * Validate an agent-supplied batch of PAST workouts into an ImportSpec. Same set shape as the
 * upcoming API, but each workout carries a required `date` (these become completed history) and
 * they arrive as a `workouts` array. Strict — returns field-level `problems` (→ 400) to fix.
 */
export function validateImportSpec(body: unknown): { spec: ImportSpec } | { problems: string[] } {
	const problems: string[] = [];
	if (body == null || typeof body !== 'object') return { problems: ['body must be a JSON object'] };
	const b = body as Record<string, unknown>;
	if (!Array.isArray(b.workouts) || b.workouts.length === 0) {
		return { problems: ['"workouts" must be a non-empty array of past sessions'] };
	}
	if (b.workouts.length > IMPORT_MAX_WORKOUTS) {
		return {
			problems: [
				`"workouts" is capped at ${IMPORT_MAX_WORKOUTS} per request — split large histories into batches`
			]
		};
	}
	const workouts: ImportSpec['workouts'] = [];
	b.workouts.forEach((wRaw, i) => {
		const at = `workouts[${i}]`;
		if (wRaw == null || typeof wRaw !== 'object') {
			problems.push(`${at} must be an object`);
			return;
		}
		const wk = wRaw as Record<string, unknown>;
		const date = typeof wk.date === 'string' ? wk.date : '';
		if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
			problems.push(`${at}.date is required and must be YYYY-MM-DD (the day the workout happened)`);
		}
		// Freeform LIFTING entry: `muscleGroups` instead of `exercises` (sets/reps unknown).
		if (wk.muscleGroups != null || wk.muscle_groups != null) {
			if (Array.isArray(wk.exercises) && wk.exercises.length > 0) {
				problems.push(`${at} is a freeform session — it can't also carry "exercises"`);
			}
			if (typeof wk.activity === 'string' && wk.activity.trim()) {
				problems.push(`${at} can't be both a freeform lifting session and an "activity"`);
			}
			const v = validateFreeformInput(wk);
			if ('problems' in v) {
				problems.push(...v.problems.map((pr) => `${at}: ${pr}`));
				return;
			}
			workouts.push({
				date,
				title: typeof wk.title === 'string' && wk.title.trim() ? wk.title.trim() : null,
				muscleGroups: v.input.muscleGroups,
				intensity: v.input.intensity,
				notes: v.input.notes
			});
			return;
		}
		// Activity entry (non-lifting): `activity` instead of `exercises`.
		const activity = typeof wk.activity === 'string' ? wk.activity.trim() : '';
		if (activity) {
			if (activity.length > 40) problems.push(`${at}.activity is capped at 40 characters`);
			if (Array.isArray(wk.exercises) && wk.exercises.length > 0) {
				problems.push(`${at} is an activity — it can't also carry "exercises"`);
			}
			let durationMin: number | null = null;
			if (wk.durationMin != null) {
				const n = Number(wk.durationMin);
				if (!Number.isInteger(n) || n <= 0 || n > 24 * 60) {
					problems.push(`${at}.durationMin must be a positive integer number of minutes (≤ 1440)`);
				} else durationMin = n;
			}
			workouts.push({
				date,
				activity,
				durationMin,
				notes: typeof wk.notes === 'string' && wk.notes.trim() ? wk.notes.trim() : null
			});
			return;
		}
		if (!Array.isArray(wk.exercises) || wk.exercises.length === 0) {
			problems.push(
				`${at}.exercises must be a non-empty array (or "activity" for a non-lifting entry, or "muscleGroups" for a freeform lifting session)`
			);
		}
		const exercises: NonNullable<ImportSpec['workouts'][number]['exercises']> = [];
		if (Array.isArray(wk.exercises)) {
			wk.exercises.forEach((exRaw, k) => {
				const eat = `${at}.exercises[${k}]`;
				if (exRaw == null || typeof exRaw !== 'object') {
					problems.push(`${eat} must be an object`);
					return;
				}
				const ex = exRaw as Record<string, unknown>;
				const name = typeof ex.name === 'string' ? ex.name : undefined;
				const exerciseId = typeof ex.exerciseId === 'string' ? ex.exerciseId : undefined;
				if (!name && !exerciseId) problems.push(`${eat} needs a "name" (or "exerciseId")`);
				exercises.push({ name, exerciseId, sets: parseSets(ex.sets, problems, `${eat}.sets`) });
			});
		}
		workouts.push({ date, title: typeof wk.title === 'string' ? wk.title : null, exercises });
	});
	const sets = workouts.reduce(
		(n, w) => n + (w.exercises ?? []).reduce((m, e) => m + e.sets.length, 0),
		0
	);
	if (sets > IMPORT_MAX_SETS) {
		problems.push(
			`an import is capped at ${IMPORT_MAX_SETS} sets per request (this one has ${sets}) — split it into batches`
		);
	}
	if (problems.length) return { problems };
	return { spec: { replace: b.replace === true, workouts } };
}

/**
 * Batch-ingest past workouts as completed history (source='import'). Resolves every exercise name
 * across the whole batch first — any miss → UnresolvedExercisesError (422), no partial import.
 * Idempotent per (date, title): a workout already imported for that day+title is skipped, unless
 * `replace` is set (then the prior import for that day+title is overwritten). Sets are stored
 * completed (dated to the workout), so they populate history, volume, and the dashboard.
 */
export async function importHistory(
	userId: string,
	spec: ImportSpec
): Promise<{ imported: number; skipped: number; sets: number; sessionIds: string[] }> {
	const d = requireDb();

	// Resolve all names up front (cached); collect each distinct unresolved name once.
	const cache = new Map<string, string | null>();
	const resolve = async (name: string): Promise<string | null> => {
		const key = name.trim().toLowerCase();
		if (cache.has(key)) return cache.get(key)!;
		const id = await resolveExerciseByName(name);
		cache.set(key, id);
		return id;
	};
	const unresolved: { name: string; suggestions: string[] }[] = [];
	const flagged = new Set<string>();
	for (const wk of spec.workouts) {
		for (const ex of wk.exercises ?? []) {
			if (ex.exerciseId || !ex.name) continue;
			const id = await resolve(ex.name);
			if (!id && !flagged.has(ex.name.toLowerCase())) {
				flagged.add(ex.name.toLowerCase());
				const sugg = await searchExercises(ex.name, 5);
				unresolved.push({ name: ex.name, suggestions: sugg.map((s) => s.name) });
			}
		}
	}
	if (unresolved.length) throw new UnresolvedExercisesError(unresolved);

	let imported = 0;
	let skipped = 0;
	let setCount = 0;
	const sessionIds: string[] = [];
	for (const wk of spec.workouts) {
		// Freeform LIFTING entry: reuse logFreeform — idempotent per (date, muscle-group set).
		if (wk.muscleGroups) {
			const input = {
				muscleGroups: wk.muscleGroups as never,
				intensity: wk.intensity ?? ('medium' as Intensity),
				date: wk.date,
				title: wk.title ?? null,
				notes: wk.notes ?? null
			};
			let r = await logFreeform(userId, input, 'import');
			if (!r.logged && spec.replace) {
				await d.delete(workoutSession).where(eq(workoutSession.id, r.sessionId));
				r = await logFreeform(userId, input, 'import');
			}
			sessionIds.push(r.sessionId);
			if (r.logged) imported++;
			else skipped++;
			continue;
		}
		// Activity entry (non-lifting): reuse logActivity — idempotent per (date, type).
		if (wk.activity) {
			let r = await logActivity(
				userId,
				{ type: wk.activity, date: wk.date, durationMin: wk.durationMin, notes: wk.notes },
				'import'
			);
			if (!r.logged && spec.replace) {
				await d.delete(workoutSession).where(eq(workoutSession.id, r.sessionId));
				r = await logActivity(
					userId,
					{ type: wk.activity, date: wk.date, durationMin: wk.durationMin, notes: wk.notes },
					'import'
				);
			}
			sessionIds.push(r.sessionId);
			if (r.logged) imported++;
			else skipped++;
			continue;
		}
		const title = wk.title ?? null;
		const dupe = and(
			eq(workoutSession.userId, userId),
			eq(workoutSession.date, wk.date),
			eq(workoutSession.source, 'import'),
			title == null ? sql`${workoutSession.title} is null` : eq(workoutSession.title, title)
		);
		const existing = await d.select({ id: workoutSession.id }).from(workoutSession).where(dupe);
		if (existing.length) {
			if (!spec.replace) {
				skipped++;
				continue;
			}
			await d.delete(workoutSession).where(
				inArray(workoutSession.id, existing.map((e) => e.id))
			);
		}

		const loggedAt = new Date(`${wk.date}T12:00:00Z`); // noon UTC — stable, no day-shift
		const ws = await d
			.insert(workoutSession)
			.values({ userId, date: wk.date, title, status: 'completed', source: 'import', endedAt: loggedAt })
			.returning({ id: workoutSession.id });
		const sessionId = ws[0].id;
		sessionIds.push(sessionId);
		imported++;

		const exs = wk.exercises ?? [];
		for (let i = 0; i < exs.length; i++) {
			const ex = exs[i];
			const exId = ex.exerciseId ?? (await resolve(ex.name!));
			if (!exId) continue; // guaranteed resolved by the pre-pass
			const se = await d
				.insert(sessionExercise)
				.values({ sessionId, exerciseId: exId, orderIndex: i })
				.returning({ id: sessionExercise.id });
			const seId = se[0].id;
			const rows = (ex.sets.length ? ex.sets : [{ weight: null, reps: null }]).map((s, j) => ({
				sessionExerciseId: seId,
				orderIndex: j,
				weight: s.weight == null ? null : String(s.weight),
				reps: s.reps ?? null,
				completedAt: loggedAt
			}));
			await d.insert(setEntry).values(rows);
			setCount += rows.length;
		}
	}
	return { imported, skipped, sets: setCount, sessionIds };
}

/**
 * Delete a workout/activity session and everything under it. Scoped to the owner: the id must
 * belong to `userId` or nothing is touched. The `session_exercise` → `set_entry` cascade
 * (onDelete: 'cascade' FKs) drops the child rows, so this one delete cleans the whole session.
 * Returns true if a row was removed, false if no such session for this user (→ 404).
 */
export async function deleteSession(userId: string, sessionId: string): Promise<boolean> {
	const d = requireDb();
	const deleted = await d
		.delete(workoutSession)
		.where(and(eq(workoutSession.id, sessionId), eq(workoutSession.userId, userId)))
		.returning({ id: workoutSession.id });
	return deleted.length > 0;
}
