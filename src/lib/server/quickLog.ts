import { sql } from 'drizzle-orm';
import { db } from './db';
import type { QuickLogKind, WorkModel } from './db/schema';
import { isDateString, isUuid } from './meals';
import type { Checked, WorkHandler, WorkRow } from './work';

/**
 * Quick log (2026-12-15). The user types what they ate ("large burrito x2, 2 eggs breakfast") and
 * lift stores it at once as a pending log with a work item. The runner on Liam's PC leases the
 * item, runs Claude on the prompt below with no tools, and posts back meals that match
 * NUTRITION_SCHEMA. `nutritionWork` checks them and inserts them as ordinary `meal` rows on the
 * log's day.
 *
 * A log's state is what lift decided (`quick_log.status`: pending, done, failed) plus what the
 * runner is doing: a pending log whose work item holds a live lease reads as `processing`.
 *
 * A new kind (a `workout` log) goes in QuickLogKind, WorkKind, QUICK_LOG_KINDS, and KINDS, with a
 * handler in HANDLERS in work.ts.
 */

export type QuickLogStatus = 'pending' | 'processing' | 'done' | 'failed';
export type QuickLog = {
	id: string;
	kind: QuickLogKind;
	text: string;
	date: string;
	status: QuickLogStatus;
	error: string | null;
	createdAt: string;
	doneAt: string | null;
};

const QUICK_LOG_KINDS: readonly QuickLogKind[] = ['nutrition'];
export const MAX_TEXT = 2000;

function requireDb() {
	if (!db) throw new Error('DATABASE_URL not configured');
	return db;
}

// ---- nutrition: the prompt and the result's shape ------------------------------------------------

export type NutritionItem = {
	name: string;
	qty?: string;
	calories?: number;
	proteinG?: number;
	carbsG?: number;
	fatG?: number;
};
export type NutritionMeal = {
	slot: string | null;
	description: string;
	calories: number;
	proteinG: number;
	carbsG: number;
	fatG: number;
	items: NutritionItem[];
};
type NutritionPayload = { quickLogId: string };

const MAX_MEALS = 20;
const MAX_ITEMS = 40;
const MAX_KCAL = 5000;
const MAX_GRAMS = 500;

const grams = { type: 'number', minimum: 0, maximum: MAX_GRAMS };

export const NUTRITION_SCHEMA = {
	type: 'object',
	properties: {
		meals: {
			type: 'array',
			minItems: 1,
			maxItems: MAX_MEALS,
			items: {
				type: 'object',
				properties: {
					slot: { type: ['string', 'null'], maxLength: 40, description: "A label from the user's words, such as breakfast or midnight snack. null when they gave none." },
					description: { type: 'string', minLength: 1, maxLength: 1000, description: "This entry's part of what the user typed, in their words." },
					calories: { type: 'integer', minimum: 0, maximum: MAX_KCAL },
					proteinG: grams,
					carbsG: grams,
					fatG: grams,
					items: {
						type: 'array',
						maxItems: MAX_ITEMS,
						items: {
							type: 'object',
							properties: {
								name: { type: 'string', minLength: 1, maxLength: 120 },
								qty: { type: 'string', maxLength: 60 },
								calories: { type: 'number', minimum: 0, maximum: MAX_KCAL },
								proteinG: grams,
								carbsG: grams,
								fatG: grams
							},
							required: ['name'],
							additionalProperties: false
						}
					}
				},
				required: ['slot', 'description', 'calories', 'proteinG', 'carbsG', 'fatG', 'items'],
				additionalProperties: false
			}
		}
	},
	required: ['meals'],
	additionalProperties: false
};

function longDate(date: string): string {
	const [y, m, d] = date.split('-').map(Number);
	return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
		weekday: 'long',
		month: 'long',
		day: 'numeric',
		year: 'numeric',
		timeZone: 'UTC'
	});
}

/** A complete prompt for one log. The estimating rules match what lift's MCP server tells agents. */
export function nutritionPrompt(text: string, date: string): string {
	return `You estimate nutrition for lift, a training app. The user typed what they ate on ${longDate(date)} (${date}), in their own words:

<log>
${text}
</log>

Turn it into meal entries with estimated macros. lift has no food database, so the estimate is yours.

- Write one entry per meal or snack the user mentions. "large burrito x2, 2 eggs breakfast" is two entries: the burritos, and a breakfast of 2 eggs.
- slot is a free-text label taken from their words ("breakfast", "lunch", "midnight snack"), or null when they gave none.
- description is that entry's part of their text, in their words. Don't rewrite it or add detail they didn't give.
- Estimate from typical portions when they are vague. Don't ask for grams or brands. A rough estimate beats none.
- calories is whole kcal. proteinG, carbsG, and fatG are grams. Each is the total for the whole entry, so "x2" doubles it.
- items itemizes how you got to the totals: each food with its qty and its own numbers, so a later correction has something to start from.
- Every entry belongs to ${date}. Don't move one to another day, even when the text says "last night".

Reply with only a JSON object that matches the schema.`;
}

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const inRange = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max;
const tenth = (n: number) => Math.round(n * 10) / 10;

function checkItem(raw: unknown, at: string): Checked<NutritionItem> {
	if (!isObject(raw)) return { ok: false, error: `${at} is not an object` };
	const name = typeof raw.name === 'string' ? raw.name.trim() : '';
	if (!name) return { ok: false, error: `${at}.name is empty` };
	const item: NutritionItem = { name: name.slice(0, 120) };
	if (raw.qty !== undefined) {
		if (typeof raw.qty !== 'string') return { ok: false, error: `${at}.qty is not a string` };
		if (raw.qty.trim()) item.qty = raw.qty.trim().slice(0, 60);
	}
	for (const [key, max] of [['calories', MAX_KCAL], ['proteinG', MAX_GRAMS], ['carbsG', MAX_GRAMS], ['fatG', MAX_GRAMS]] as const) {
		if (raw[key] === undefined) continue;
		if (!inRange(raw[key], max)) return { ok: false, error: `${at}.${key} must be a number from 0 to ${max}` };
		item[key] = key === 'calories' ? Math.round(raw[key]) : tenth(raw[key]);
	}
	return { ok: true, value: item };
}

/**
 * Accepts a result only when it matches NUTRITION_SCHEMA with sane numbers. The runner may post
 * the JSON parsed or as text.
 */
export function checkNutrition(result: unknown): Checked<NutritionMeal[]> {
	let parsed = result;
	if (typeof result === 'string') {
		try {
			parsed = JSON.parse(result);
		} catch {
			return { ok: false, error: 'result is not JSON' };
		}
	}
	const meals = isObject(parsed) ? parsed.meals : undefined;
	if (!Array.isArray(meals) || meals.length === 0) return { ok: false, error: 'result has no meals' };
	if (meals.length > MAX_MEALS) return { ok: false, error: `result has ${meals.length} meals; the most is ${MAX_MEALS}` };
	const out: NutritionMeal[] = [];
	for (const [i, raw] of meals.entries()) {
		const at = `meals[${i}]`;
		if (!isObject(raw)) return { ok: false, error: `${at} is not an object` };
		const description = typeof raw.description === 'string' ? raw.description.trim() : '';
		if (!description) return { ok: false, error: `${at}.description is empty` };
		if (description.length > 1000) return { ok: false, error: `${at}.description is longer than 1000 characters` };
		if (raw.slot !== null && typeof raw.slot !== 'string') return { ok: false, error: `${at}.slot is not a string or null` };
		if (!Number.isInteger(raw.calories) || !inRange(raw.calories, MAX_KCAL))
			return { ok: false, error: `${at}.calories must be a whole number from 0 to ${MAX_KCAL}` };
		for (const key of ['proteinG', 'carbsG', 'fatG'] as const)
			if (!inRange(raw[key], MAX_GRAMS)) return { ok: false, error: `${at}.${key} must be a number from 0 to ${MAX_GRAMS}` };
		if (!Array.isArray(raw.items)) return { ok: false, error: `${at}.items is not an array` };
		if (raw.items.length > MAX_ITEMS) return { ok: false, error: `${at}.items has more than ${MAX_ITEMS} entries` };
		const items: NutritionItem[] = [];
		for (const [j, entry] of raw.items.entries()) {
			const item = checkItem(entry, `${at}.items[${j}]`);
			if (!item.ok) return item;
			items.push(item.value);
		}
		out.push({
			slot: raw.slot?.trim().slice(0, 40) || null,
			description,
			calories: raw.calories,
			proteinG: tenth(raw.proteinG as number),
			carbsG: tenth(raw.carbsG as number),
			fatG: tenth(raw.fatG as number),
			items
		});
	}
	return { ok: true, value: out };
}

/**
 * Inserts the meals on the log's day after the day's existing meals, and marks the log done, in
 * one statement. A log that is already done takes no meals, so applying twice adds nothing.
 */
async function applyNutrition(quickLogId: string, meals: NutritionMeal[]) {
	await requireDb().execute(sql`
		with log as (
			update quick_log set status = 'done', result = ${JSON.stringify({ meals })}::jsonb, error = null, done_at = now()
			where id = ${quickLogId} and status <> 'done'
			returning id, user_id, date
		), base as (
			select coalesce(max(meal.order_index) + 1, 0) as next
			from meal, log where meal.user_id = log.user_id and meal.date = log.date
		)
		insert into meal (user_id, date, slot, description, calories, protein_g, carbs_g, fat_g, items, source, quick_log_id, order_index)
		select log.user_id, log.date, e.meal->>'slot', e.meal->>'description', (e.meal->>'calories')::integer,
			(e.meal->>'proteinG')::numeric, (e.meal->>'carbsG')::numeric, (e.meal->>'fatG')::numeric,
			nullif(e.meal->'items', '[]'::jsonb), 'agent', log.id, base.next + e.ord - 1
		from log, base, jsonb_array_elements(${JSON.stringify(meals)}::jsonb) with ordinality as e(meal, ord)`);
}

export const nutritionWork: WorkHandler = {
	check: (_item, result) => checkNutrition(result),
	apply: (item, value) => applyNutrition((item.payload as NutritionPayload).quickLogId, value as NutritionMeal[]),
	parked: (item, error) => markFailed(item, error)
};

/** The log's current work item was parked, so the log fails with the item's last error. */
async function markFailed(item: WorkRow, error: string) {
	const { quickLogId } = item.payload as NutritionPayload;
	await requireDb().execute(sql`
		update quick_log set status = 'failed', error = ${error}
		where id = ${quickLogId} and work_item_id = ${item.id} and status = 'pending'`);
}

// ---- the log ------------------------------------------------------------------------------------

export type QuickLogInput = { kind: QuickLogKind; text: string; date: string };

/** The body of POST /api/quick-logs, with a problem per bad field (400). */
export function validateQuickLogInput(body: unknown): { input: QuickLogInput } | { problems: string[] } {
	if (!isObject(body)) return { problems: ['body must be a JSON object'] };
	const problems: string[] = [];
	const kind = body.kind as QuickLogKind;
	if (!QUICK_LOG_KINDS.includes(kind)) problems.push(`"kind" must be one of: ${QUICK_LOG_KINDS.join(', ')}`);
	const text = typeof body.text === 'string' ? body.text.trim() : '';
	if (!text) problems.push('"text" is required: what you ate, in your words');
	else if (text.length > MAX_TEXT) problems.push(`"text" is capped at ${MAX_TEXT} characters`);
	const date = typeof body.date === 'string' ? body.date : '';
	if (!isDateString(date)) problems.push('"date" must be YYYY-MM-DD, the day the log is for');
	return problems.length ? { problems } : { input: { kind, text, date } };
}

const KINDS: Record<QuickLogKind, { model: WorkModel; prompt(text: string, date: string): string; schema: object }> = {
	nutrition: { model: 'sonnet', prompt: nutritionPrompt, schema: NUTRITION_SCHEMA }
};

type Row = {
	id: string;
	kind: QuickLogKind;
	text: string;
	date: string;
	status: QuickLogStatus;
	error: string | null;
	created_at: string;
	done_at: string | null;
};

const toLog = (r: Row): QuickLog => ({
	id: r.id,
	kind: r.kind,
	text: r.text,
	date: r.date,
	status: r.status,
	error: r.error,
	createdAt: r.created_at,
	doneAt: r.done_at
});

/** An ISO instant with milliseconds, which every browser's Date.parse reads. */
const iso = (column: string) => sql.raw(`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`);

/** The work item that carries `log` (a quick_log row from a CTE), queued in the same statement. */
const queueItem = (kind: QuickLogKind, text: string, date: string) => {
	const { model, prompt, schema } = KINDS[kind];
	return sql`
		insert into work_items (id, kind, model, prompt, schema, payload)
		select log.work_item_id, ${kind}, ${model}, ${prompt(text, date)}, ${JSON.stringify(schema)}::jsonb,
			jsonb_build_object('quickLogId', log.id)
		from log`;
};

const NEXT_ITEM_ID = sql.raw(`nextval(pg_get_serial_sequence('work_items', 'id'))`);

/** Stores the log and queues its work item in one statement, so a log never waits on nothing. */
export async function createQuickLog(userId: string, kind: QuickLogKind, text: string, date: string): Promise<QuickLog> {
	const res = await requireDb().execute(sql`
		with log as (
			insert into quick_log (user_id, kind, text, date, work_item_id)
			values (${userId}, ${kind}, ${text}, ${date}, ${NEXT_ITEM_ID})
			returning *
		), item as (${queueItem(kind, text, date)})
		select id, kind, text, to_char(date, 'YYYY-MM-DD') as date, status, error,
			${iso('created_at')} as created_at, ${iso('done_at')} as done_at
		from log`);
	return toLog(res.rows[0] as unknown as Row);
}

/** A day's logs, oldest first. */
export async function listQuickLogs(userId: string, date: string): Promise<QuickLog[]> {
	const res = await requireDb().execute(sql`
		select q.id, q.kind, q.text, to_char(q.date, 'YYYY-MM-DD') as date, q.error,
			case
				when q.status <> 'pending' then q.status
				when w.status = 'leased' and w.lease_until > now() then 'processing'
				else 'pending'
			end as status,
			${iso('q.created_at')} as created_at, ${iso('q.done_at')} as done_at
		from quick_log q left join work_items w on w.id = q.work_item_id
		where q.user_id = ${userId} and q.date = ${date}
		order by q.created_at, q.id`);
	return (res.rows as unknown as Row[]).map(toLog);
}

/**
 * Queues a fresh work item for a failed log. `missing` when the id isn't this user's log,
 * `not_failed` when the log is pending, processing, or done.
 */
export async function retryQuickLog(userId: string, id: string): Promise<QuickLog | 'missing' | 'not_failed'> {
	if (!isUuid(id)) return 'missing';
	const d = requireDb();
	const found = await d.execute(sql`select kind, text, to_char(date, 'YYYY-MM-DD') as date, status from quick_log where id = ${id} and user_id = ${userId}`);
	const log = found.rows[0] as { kind: QuickLogKind; text: string; date: string; status: string } | undefined;
	if (!log) return 'missing';
	if (log.status !== 'failed') return 'not_failed';
	const res = await d.execute(sql`
		with log as (
			update quick_log set status = 'pending', error = null, work_item_id = ${NEXT_ITEM_ID}
			where id = ${id} and user_id = ${userId} and status = 'failed'
			returning *
		), item as (${queueItem(log.kind, log.text, log.date)})
		select id, kind, text, to_char(date, 'YYYY-MM-DD') as date, status, error,
			${iso('created_at')} as created_at, ${iso('done_at')} as done_at
		from log`);
	const row = res.rows[0] as unknown as Row | undefined;
	return row ? toLog(row) : 'not_failed';
}
