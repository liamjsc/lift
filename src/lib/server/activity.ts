import { sql } from 'drizzle-orm';
import { db } from './db';
import { todayString } from './workout';

/**
 * Activity sessions (2026-07-06): non-lifting workouts ("Hoops", "Running", "Stretching")
 * logged as their own classification, distinct from template-based weight sessions.
 *
 * An activity session is a `workout_session` row with `activity_type` set and NO
 * session_exercise rows, inserted directly as `completed` — so it flows into history and
 * the frequency calendar through the existing status='completed' queries. The vocabulary
 * is free per user (no enum, no table): the quick-log UI autocompletes from the user's own
 * past values, which keeps names consistent without constraining anyone else's classes.
 */

function requireDb() {
	if (!db) throw new Error('DATABASE_URL not configured');
	return db;
}

/**
 * Bootstrap: add the activity columns if they don't exist yet. Same story as
 * `ensureStarredTable` in progress.ts — the dev box that shipped this has no DATABASE_URL,
 * so the first prod touch alters the table instead of a migration. Matches
 * drizzle/0010_activity_sessions.sql exactly; that migration is IF-NOT-EXISTS-guarded, so
 * running `db:migrate` later is a no-op either way. Memoized per instance. Every query that
 * references `activity_type` must await this first.
 */
let ensured: Promise<void> | null = null;
export function ensureActivityColumns(): Promise<void> {
	if (!ensured) {
		const d = requireDb();
		ensured = (async () => {
			await d.execute(sql`ALTER TABLE "workout_session" ADD COLUMN IF NOT EXISTS "activity_type" text`);
			await d.execute(sql`ALTER TABLE "workout_session" ADD COLUMN IF NOT EXISTS "duration_min" integer`);
		})().catch((e) => {
			ensured = null; // let the next call retry
			throw e;
		});
	}
	return ensured;
}

export type ActivityInput = {
	type: string;
	date?: string; // YYYY-MM-DD, default today (app TZ); backdating allowed
	durationMin?: number | null;
	notes?: string | null;
};

export function validateActivityInput(body: unknown): { input: ActivityInput } | { problems: string[] } {
	const problems: string[] = [];
	if (body == null || typeof body !== 'object') return { problems: ['body must be a JSON object'] };
	const b = body as Record<string, unknown>;
	const type = typeof b.type === 'string' ? b.type.trim() : '';
	if (!type) problems.push('"type" is required — the activity class, e.g. "Hoops"');
	if (type.length > 40) problems.push('"type" is capped at 40 characters');
	const date = b.date == null ? undefined : String(b.date);
	if (date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
		problems.push('"date" must be YYYY-MM-DD (the day it happened); omit for today');
	}
	let durationMin: number | null | undefined = undefined;
	if (b.durationMin != null) {
		const n = Number(b.durationMin);
		if (!Number.isInteger(n) || n <= 0 || n > 24 * 60) {
			problems.push('"durationMin" must be a positive integer number of minutes (≤ 1440)');
		} else durationMin = n;
	}
	const notes = typeof b.notes === 'string' && b.notes.trim() ? b.notes.trim() : null;
	if (problems.length) return { problems };
	return { input: { type, date, durationMin, notes } };
}

/**
 * Log one activity session as completed history. Idempotent per (date, type) — logging
 * "Hoops" twice for the same day is a no-op (logged:false) rather than a duplicate, which
 * makes agent backfills safe to retry. Title mirrors the type so existing session headings
 * (history cards, detail page) work unchanged.
 */
export async function logActivity(
	userId: string,
	input: ActivityInput,
	source: 'manual' | 'agent' | 'import' = 'manual'
): Promise<{ sessionId: string; logged: boolean }> {
	const d = requireDb();
	await ensureActivityColumns();
	const date = input.date ?? todayString();
	const existing = await d.execute(sql`
		select id from workout_session
		where user_id = ${userId} and date = ${date}
			and lower(activity_type) = ${input.type.toLowerCase()}
		limit 1
	`);
	if (existing.rows.length) {
		return { sessionId: (existing.rows[0] as { id: string }).id, logged: false };
	}
	const loggedAt = new Date(`${date}T12:00:00Z`); // noon UTC — stable, no day-shift (import pattern)
	const res = await d.execute(sql`
		insert into workout_session (user_id, date, title, notes, status, source, activity_type, duration_min, ended_at)
		values (${userId}, ${date}, ${input.type}, ${input.notes ?? null}, 'completed', ${source},
			${input.type}, ${input.durationMin ?? null}, ${loggedAt.toISOString()})
		returning id
	`);
	return { sessionId: (res.rows[0] as { id: string }).id, logged: true };
}

/** The user's own activity vocabulary, most-used first (drives the quick-log autocomplete). */
export async function listActivityTypes(userId: string): Promise<string[]> {
	const d = requireDb();
	await ensureActivityColumns();
	const res = await d.execute(sql`
		select activity_type, count(*) as n
		from workout_session
		where user_id = ${userId} and activity_type is not null
		group by activity_type
		order by n desc, activity_type asc
	`);
	return (res.rows as { activity_type: string }[]).map((r) => r.activity_type);
}
