import { sql } from 'drizzle-orm';
import {
	pgTable,
	pgEnum,
	uuid,
	text,
	integer,
	serial,
	bigint,
	numeric,
	boolean,
	date,
	timestamp,
	jsonb,
	uniqueIndex,
	index,
	primaryKey,
	check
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

/**
 * Better Auth rate-limit counters (`rateLimit.storage: 'database'`), one row per client IP and
 * path. In memory they lived per serverless instance, so the limit barely applied on Vercel.
 * Quick log keeps its daily count here too, one `quick-log:` row per user and day (quickLog.ts).
 */
export const rateLimit = pgTable('rate_limit', {
	id: uuid('id').defaultRandom().primaryKey(),
	key: text('key').notNull().unique(),
	count: integer('count').notNull(),
	lastRequest: bigint('last_request', { mode: 'number' }).notNull()
});

/**
 * JWKS signing keys (MCP server, 2026-07-01). Better Auth's `jwt` plugin stores its key pair
 * here; the OIDC provider uses it to sign tokens and serve the JWKS endpoint. Field names match
 * the plugin model.
 */
export const jwks = pgTable('jwks', {
	id: uuid('id').defaultRandom().primaryKey(),
	publicKey: text('public_key').notNull(),
	privateKey: text('private_key').notNull(),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
	expiresAt: timestamp('expires_at', { withTimezone: true })
});

/**
 * OIDC-provider tables (MCP server, 2026-07-01). Field (JS key) names match Better Auth's
 * mcp/oidc-provider models so the Drizzle adapter maps them. These back the OAuth 2.1 flow
 * (Dynamic Client Registration → access tokens → consent) that lets any Claude client add lift
 * as an MCP connector. `client_id` is indexed; Better Auth joins in app code, so there's no
 * cross-table FK on it (only `user_id` → `user`). Optional/short-lived fields are nullable so
 * a partial token/registration write never trips a NOT NULL.
 */
export const oauthApplication = pgTable(
	'oauth_application',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		clientId: text('client_id').notNull().unique(),
		clientSecret: text('client_secret'),
		name: text('name').notNull(),
		icon: text('icon'),
		metadata: text('metadata'),
		type: text('type').notNull(),
		disabled: boolean('disabled').notNull().default(false),
		redirectUrls: text('redirect_urls').notNull(),
		userId: uuid('user_id').references(() => user.id, { onDelete: 'cascade' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('oauth_application_user_id_idx').on(t.userId)]
);

export const oauthAccessToken = pgTable(
	'oauth_access_token',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		accessToken: text('access_token').notNull().unique(),
		refreshToken: text('refresh_token').unique(),
		accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
		refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
		clientId: text('client_id').notNull(),
		userId: uuid('user_id').references(() => user.id, { onDelete: 'cascade' }),
		scopes: text('scopes'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		index('oauth_access_token_client_id_idx').on(t.clientId),
		index('oauth_access_token_user_id_idx').on(t.userId)
	]
);

export const oauthConsent = pgTable(
	'oauth_consent',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		clientId: text('client_id').notNull(),
		userId: uuid('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		scopes: text('scopes'),
		consentGiven: boolean('consent_given').notNull().default(false),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		index('oauth_consent_client_id_idx').on(t.clientId),
		index('oauth_consent_user_id_idx').on(t.userId)
	]
);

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
		// Tags for the exercise picker's filters (0014), from free-exercise-db or the vault registry.
		secondaryMuscles: jsonb('secondary_muscles').$type<string[]>().notNull().default([]),
		force: text('force').$type<'push' | 'pull' | 'static'>(),
		mechanic: text('mechanic').$type<'compound' | 'isolation'>(),
		// Genuine variants (incline vs standing) share a parent for trend grouping.
		parentExerciseId: uuid('parent_exercise_id'),
		source: text('source'), // 'free-exercise-db' | 'vault' | 'custom'
		isCustom: boolean('is_custom').notNull().default(false),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		uniqueIndex('exercise_slug_uq').on(t.slug),
		check('exercise_force_check', sql`${t.force} in ('push', 'pull', 'static')`),
		check('exercise_mechanic_check', sql`${t.mechanic} in ('compound', 'isolation')`)
	]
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
		// When loaded from a Workout Template, the template it came from (so the agent can compare
		// actuals ↔ baseline and history can label it). Null for ad-hoc / agent / imported sessions.
		templateId: uuid('template_id'),
		// Non-lifting activity classification ("Hoops", "Running", "Stretching") — free per-user
		// vocabulary. Null = a weight-room session. Activity sessions carry no session_exercise
		// rows; they exist for history and the frequency calendar, inserted directly as 'completed'.
		activityType: text('activity_type'),
		// Optional activity length in minutes. Lifting sessions derive duration from started/ended
		// timestamps instead; this is only written for activity sessions.
		durationMin: integer('duration_min'),
		// Freeform session (2026-08-15): a LIFTING session logged without set-by-set detail —
		// a jsonb array of Big-6 group names ("Back", "Arms") plus `intensity`. Null = a normal
		// session. Like activity sessions these carry no session_exercise rows and are inserted
		// 'completed', but activity_type stays null because this IS weight-room work: it counts
		// as a lift day and feeds the rings as ESTIMATED sets. See server/freeform.ts.
		muscleGroups: jsonb('muscle_groups').$type<string[]>(),
		// 'light' | 'medium' | 'heavy' — how hard the freeform session was. Null for non-freeform;
		// absent-but-freeform reads as 'medium' (the assumed default).
		intensity: text('intensity'),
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
		// Superset grouping copied from the template on load (e.g. "A"): consecutive session
		// exercises sharing a group are performed back-to-back (A1/A2). Drives the workout-view link.
		supersetGroup: text('superset_group'),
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
		// Prescription snapshot captured when a template is loaded — the target for this set, kept
		// distinct from the logged weight/reps (actuals). Powers the "↑ since last" marker and the
		// agent's "did you beat target?" progression signal. Null for sets not loaded from a template.
		targetWeight: numeric('target_weight', { precision: 6, scale: 2 }),
		targetReps: integer('target_reps'),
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

/**
 * A Regimen is the user's active plan — a small set of Workout Templates ("Mon – Chest & Delts").
 * Exactly one is active per user (enforced in app logic); it is NOT time-gated — the coaching agent
 * owns its lifecycle (start / end / swap). Agent-managed; the app reads it.
 */
export const regimen = pgTable(
	'regimen',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		notes: text('notes'),
		isActive: boolean('is_active').notNull().default(false),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('regimen_user_active_idx').on(t.userId, t.isActive)]
);

/**
 * A Workout Template — a named, agent-managed **baseline** within a regimen. Read-only in the app
 * (v1): the agent authors it and nudges the per-exercise targets over time. `version` bumps on any
 * baseline change so the agent can signal "I changed this since you last looked".
 */
export const workoutTemplate = pgTable(
	'workout_template',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		regimenId: uuid('regimen_id')
			.notNull()
			.references(() => regimen.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		notes: text('notes'),
		orderIndex: integer('order_index').notNull().default(0),
		version: integer('version').notNull().default(1),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('workout_template_regimen_idx').on(t.regimenId)]
);

/**
 * One exercise line in a template with its **fixed target**: `target_sets × target_reps @
 * target_weight` (weight null = bodyweight). Reps are fixed; weight is the progression lever the
 * agent nudges. `superset_group` (e.g. "A") pairs exercises performed back-to-back (A1/A2).
 */
export const templateExercise = pgTable(
	'template_exercise',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		templateId: uuid('template_id')
			.notNull()
			.references(() => workoutTemplate.id, { onDelete: 'cascade' }),
		exerciseId: uuid('exercise_id')
			.notNull()
			.references(() => exercise.id),
		orderIndex: integer('order_index').notNull().default(0),
		targetSets: integer('target_sets').notNull().default(3),
		targetReps: integer('target_reps'),
		targetWeight: numeric('target_weight', { precision: 6, scale: 2 }),
		supersetGroup: text('superset_group'),
		notes: text('notes')
	},
	(t) => [index('template_exercise_template_idx').on(t.templateId)]
);

/**
 * The Coach Feed — a flexible, typed feed. v1: agent-posted `coach_note`s (daily evals, nudge
 * notes) shown in-app. Kept generic so social sharing (`shared_workout` / `shared_regimen` to other
 * users) is an additive type later, not a redesign. `data` holds referenced ids / structured payload.
 */
export const feedItem = pgTable(
	'feed_item',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		author: text('author').notNull().default('coach'), // 'coach' | 'user' | 'system'
		type: text('type').notNull().default('coach_note'),
		body: text('body'),
		data: jsonb('data'),
		visibility: text('visibility').notNull().default('private'), // 'private' | 'public'
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('feed_item_user_created_idx').on(t.userId, t.createdAt)]
);

/**
 * Exercises the user has "starred" into home's Favorite Lifts (per-exercise weekly trends).
 * The metric isn't stored — it derives from the exercise's `load_type` (bodyweight → reps,
 * everything else → volume), same routing the dashboard uses. `order_index` is chart order.
 */
export const starredExercise = pgTable(
	'starred_exercise',
	{
		userId: uuid('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		exerciseId: uuid('exercise_id')
			.notNull()
			.references(() => exercise.id, { onDelete: 'cascade' }),
		orderIndex: integer('order_index').notNull().default(0),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [primaryKey({ columns: [t.userId, t.exerciseId] })]
);

/**
 * Meal log (2026-09-09) — plain-language macro tracking. The user tells their agent what they
 * ate; the agent translates it into rows here. TWO things are stored side by side and they are
 * NOT equivalent:
 *  - `description` — the user's OWN WORDS ("not-huge plate of chicken, potatoes and broccoli").
 *    This is the durable record. It never gets rewritten by a re-estimate.
 *  - `calories` / `protein_g` / `carbs_g` / `fat_g` (+ optional itemized `items`) — the AGENT's
 *    ESTIMATE of that description. lift does no food-database lookup; it stores and totals what
 *    the agent supplies, and any of them may be null (an unestimated meal still counts as a
 *    logged meal). Estimates are revisable — PATCH /api/meals/:id.
 *
 * `slot` is a free-text label ("breakfast", "midnight snack"), not an enum — Liam eats on no
 * schedule and a closed vocabulary would just force lies. `order_index` keeps a day's meals in
 * the order they were logged, since free-text slots can't be sorted meaningfully.
 *
 * `batch_id` is a deliberate stub for prepped-batch reconciliation (log "2 lb ground beef +
 * beans + onion burrito filling" once, attribute portions across several days, then check the
 * per-meal estimates against the batch's harder total). Nothing writes it yet and there is no
 * `meal_batch` table — the column exists so that feature is additive, not a migration of history.
 */
export const meal = pgTable(
	'meal',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		date: date('date').notNull(), // local day it was eaten (app TZ), not an instant
		slot: text('slot'), // free text: 'breakfast' | 'midnight snack' | null
		description: text('description').notNull(), // raw natural language — the durable record
		calories: integer('calories'),
		proteinG: numeric('protein_g', { precision: 6, scale: 1 }),
		carbsG: numeric('carbs_g', { precision: 6, scale: 1 }),
		fatG: numeric('fat_g', { precision: 6, scale: 1 }),
		// [{ name, qty?, calories?, proteinG?, carbsG?, fatG? }] — how the agent got to the totals.
		items: jsonb('items').$type<Record<string, unknown>[]>(),
		notes: text('notes'),
		// Prepped-batch reconciliation stub — see the table comment. No FK until the feature lands.
		batchId: uuid('batch_id'),
		// Order within the day (insertion order); free-text slots don't sort.
		orderIndex: integer('order_index').notNull().default(0),
		source: text('source').notNull().default('agent'), // 'agent' | 'manual' | 'import'
		// The quick log this meal came from, so a log's meals can be found. Null for meals an agent
		// or import wrote directly.
		quickLogId: uuid('quick_log_id').references(() => quickLog.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('meal_user_date_idx').on(t.userId, t.date)]
);

export type WorkKind = 'nutrition';
export type WorkModel = 'haiku' | 'sonnet' | 'opus';
/**
 * pending -> leased (a runner took it) -> done, or back to pending on a bad result or a release.
 * An item whose lease ran out counts as pending again. After 3 failed attempts it is parked as failed.
 */
export type WorkStatus = 'pending' | 'leased' | 'done' | 'failed';

/**
 * Claude work the runner on Liam's PC pulls through /api/work (isengard
 * docs/decisions/2026-12-01-claude-work.md). lift writes the prompt and the JSON Schema when it
 * queues an item, and `payload` tells the kind's handler what the result is about.
 */
export const workItems = pgTable(
	'work_items',
	{
		id: serial('id').primaryKey(),
		kind: text('kind').$type<WorkKind>().notNull(),
		model: text('model').$type<WorkModel>().notNull(),
		prompt: text('prompt').notNull(),
		schema: jsonb('schema'),
		payload: jsonb('payload').notNull(),
		status: text('status').$type<WorkStatus>().notNull().default('pending'),
		attempts: integer('attempts').notNull().default(0),
		leaseUntil: timestamp('lease_until', { withTimezone: true }),
		lastError: text('last_error'),
		result: jsonb('result'),
		usage: jsonb('usage'),
		runner: text('runner'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		doneAt: timestamp('done_at', { withTimezone: true })
	},
	(t) => [index('work_items_status').on(t.status, t.id)]
);

export type QuickLogKind = 'nutrition';
/**
 * What lift has decided about a log. A `pending` log reads as `processing` while its work item
 * holds a live lease, and as `failed` once its direct attempt has been cut off. Neither is stored
 * (see quickLog.ts).
 */
export type QuickLogStored = 'pending' | 'done' | 'failed';

/**
 * Quick log (2026-12-15): the user's words, typed in the app, waiting for Claude to turn them
 * into rows. `text` is the durable record whatever happens to the work item. `date` is the day
 * the client was showing when they logged it, and the rows land on that day. `work_item_id`
 * points at the current attempt; a retry points it at a fresh item. It is null when lift asked
 * Claude itself, and `result` then holds `{ startedAt }` until the meals replace it.
 */
export const quickLog = pgTable(
	'quick_log',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		kind: text('kind').$type<QuickLogKind>().notNull(),
		text: text('text').notNull(),
		date: date('date').notNull(),
		status: text('status').$type<QuickLogStored>().notNull().default('pending'),
		error: text('error'),
		result: jsonb('result'),
		workItemId: integer('work_item_id'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		doneAt: timestamp('done_at', { withTimezone: true })
	},
	(t) => [index('quick_log_user_date_idx').on(t.userId, t.date)]
);
