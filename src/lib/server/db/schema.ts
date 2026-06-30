import { sql } from 'drizzle-orm';
import {
	pgTable,
	pgEnum,
	uuid,
	text,
	integer,
	numeric,
	boolean,
	date,
	timestamp,
	uniqueIndex,
	index,
	primaryKey
} from 'drizzle-orm/pg-core';

/**
 * v1 schema for the workout tracker.
 *
 * Design rules (from plan.md / research/findings.md §3):
 *  - Lb-native.
 *  - `load_type` is first-class (separate from equipment) — it drives volume math
 *    (dumbbell_per_hand ×2, bodyweight = no external load, etc.). Volume is computed in
 *    the `set_volume` view (see drizzle/*_volume.sql), never stored.
 *  - All workout data FKs to an internal `user.id` (uuid) from day one, never to a
 *    username or OAuth subject — so adding Google / going multi-user is a no-op.
 *  - The workout table is `workout_session` (NOT `session`) to avoid colliding with the
 *    `session` table Better Auth generates in Phase 4.
 */

export const loadType = pgEnum('load_type', [
	'barbell', // weight = total external load (bar + plates)
	'dumbbell_per_hand', // weight = per hand → volume ×2
	'dumbbell_total', // single DB held with both hands (e.g. overhead extension)
	'bodyweight', // no external load
	'bodyweight_plus', // bodyweight + added load (weighted pull-ups/dips)
	'plate_loaded', // total external load held/loaded (e.g. plates-in-hand calf raise)
	'machine', // selectorized stack, total
	'cable', // cable stack, total
	'banded', // resistance band
	'other'
]);

export const setType = pgEnum('set_type', ['warmup', 'working', 'drop', 'failure']);

/**
 * Session lifecycle (Phase 4c). `planned` = queued (e.g. set by an agent) and not yet started;
 * `active` = in progress today; `completed` = finished/historical. Imported history backfills
 * to `completed`. The screen shows a `planned` session as "Upcoming → Start", an `active`
 * session in-progress with "Finish".
 */
export const sessionStatus = pgEnum('session_status', ['planned', 'active', 'completed']);

/**
 * Minimal user table, created now so workout tables can FK to a stable internal id.
 * Phase 4 wires Better Auth, which adopts/extends this table (it owns auth `session`,
 * `account`, `verification`). Columns are kept Better-Auth-compatible.
 */
export const user = pgTable('user', {
	id: uuid('id').defaultRandom().primaryKey(),
	username: text('username').unique(),
	name: text('name'),
	email: text('email').unique(),
	emailVerified: boolean('email_verified').notNull().default(false),
	image: text('image'),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
	updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

/**
 * Better Auth tables (Phase 4b). Field (JS key) names match Better Auth's core models so the
 * Drizzle adapter maps them; ids are uuid `defaultRandom()` (with `generateId: false` in
 * auth.ts) so auth rows stay uuid alongside the workout tables' FKs to `user.id`.
 */
export const session = pgTable('session', {
	id: uuid('id').defaultRandom().primaryKey(),
	expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
	token: text('token').notNull().unique(),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
	updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
	ipAddress: text('ip_address'),
	userAgent: text('user_agent'),
	userId: uuid('user_id')
		.notNull()
		.references(() => user.id, { onDelete: 'cascade' })
});

export const account = pgTable('account', {
	id: uuid('id').defaultRandom().primaryKey(),
	accountId: text('account_id').notNull(),
	providerId: text('provider_id').notNull(),
	userId: uuid('user_id')
		.notNull()
		.references(() => user.id, { onDelete: 'cascade' }),
	accessToken: text('access_token'),
	refreshToken: text('refresh_token'),
	idToken: text('id_token'),
	accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
	refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
	scope: text('scope'),
	password: text('password'),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
	updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

export const verification = pgTable('verification', {
	id: uuid('id').defaultRandom().primaryKey(),
	identifier: text('identifier').notNull(),
	value: text('value').notNull(),
	expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
	updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

/** Device Authorization Grant state (Phase 4c). Field names match Better Auth's plugin model. */
export const deviceCode = pgTable('device_code', {
	id: uuid('id').defaultRandom().primaryKey(),
	deviceCode: text('device_code').notNull(),
	userCode: text('user_code').notNull(),
	userId: uuid('user_id').references(() => user.id, { onDelete: 'cascade' }),
	expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
	status: text('status').notNull(),
	lastPolledAt: timestamp('last_polled_at', { withTimezone: true }),
	pollingInterval: integer('polling_interval'),
	clientId: text('client_id'),
	scope: text('scope')
});

/** Canonical exercise catalog. Seeded from free-exercise-db + vault movements. */
export const exercise = pgTable(
	'exercise',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		slug: text('slug').notNull(),
		name: text('name').notNull(),
		loadType: loadType('load_type').notNull(),
		equipment: text('equipment'),
		category: text('category'), // strength | plyometrics | mobility | ...
		primaryMuscle: text('primary_muscle'),
		// Genuine variants (incline vs standing) share a parent for trend grouping.
		parentExerciseId: uuid('parent_exercise_id'),
		source: text('source'), // 'free-exercise-db' | 'vault' | 'custom'
		isCustom: boolean('is_custom').notNull().default(false),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [uniqueIndex('exercise_slug_uq').on(t.slug)]
);

/**
 * Aliases so "Lateral raises" / "lat raises" / "Incline lateral raise" don't fragment
 * trends. Alias is globally unique (case-insensitive) so lookups resolve to one exercise.
 */
export const exerciseAlias = pgTable(
	'exercise_alias',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		exerciseId: uuid('exercise_id')
			.notNull()
			.references(() => exercise.id, { onDelete: 'cascade' }),
		alias: text('alias').notNull()
	},
	(t) => [uniqueIndex('exercise_alias_lower_uq').on(sql`lower(${t.alias})`)]
);

/** One logged workout. */
export const workoutSession = pgTable(
	'workout_session',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		date: date('date').notNull(),
		title: text('title'),
		notes: text('notes'),
		// Lifecycle: app-created today sessions default 'active'; agents create 'planned';
		// finishing → 'completed'. Imported history is backfilled to 'completed' in 0001.
		status: sessionStatus('status').notNull().default('active'),
		// Provenance: 'manual' (app) | 'agent' (API) | 'template' | 'import'. Default 'manual'.
		source: text('source').notNull().default('manual'),
		startedAt: timestamp('started_at', { withTimezone: true }),
		endedAt: timestamp('ended_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		index('workout_session_user_date_idx').on(t.userId, t.date),
		index('workout_session_user_status_idx').on(t.userId, t.status)
	]
);

/** Groups the sets of one exercise within a session; carries order + superset stub. */
export const sessionExercise = pgTable(
	'session_exercise',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		sessionId: uuid('session_id')
			.notNull()
			.references(() => workoutSession.id, { onDelete: 'cascade' }),
		exerciseId: uuid('exercise_id')
			.notNull()
			.references(() => exercise.id),
		orderIndex: integer('order_index').notNull().default(0),
		supersetId: uuid('superset_id'), // stub for v1.1 supersets
		notes: text('notes')
	},
	(t) => [index('session_exercise_session_idx').on(t.sessionId)]
);

/** A single set. Weight is lb in the unit implied by the exercise's load_type. */
export const setEntry = pgTable(
	'set_entry',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		sessionExerciseId: uuid('session_exercise_id')
			.notNull()
			.references(() => sessionExercise.id, { onDelete: 'cascade' }),
		orderIndex: integer('order_index').notNull().default(0),
		weight: numeric('weight', { precision: 6, scale: 2 }),
		reps: integer('reps'),
		rpe: numeric('rpe', { precision: 3, scale: 1 }),
		setType: setType('set_type').notNull().default('working'),
		isPr: boolean('is_pr').notNull().default(false),
		completedAt: timestamp('completed_at', { withTimezone: true })
	},
	(t) => [index('set_entry_se_idx').on(t.sessionExerciseId)]
);

/**
 * Per-user weekly working-set targets per Big-6 muscle group (the dashboard rings' goal line).
 * Owned by the fitness brain (the coaching agent sets them from the current program/phase via
 * POST /api/goals); `getGoals` reads this and falls back to in-app defaults per group, so a row
 * only exists for a group the user/agent has explicitly set. `muscle_group` ∈ the Big-6 names
 * (Chest, Back, Shoulders, Arms, Legs, Core). PK keeps it one target per (user, group).
 */
export const goal = pgTable(
	'goal',
	{
		userId: uuid('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		muscleGroup: text('muscle_group').notNull(),
		weeklySetTarget: integer('weekly_set_target').notNull(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [primaryKey({ columns: [t.userId, t.muscleGroup] })]
);
