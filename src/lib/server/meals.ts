import { sql, type SQL } from 'drizzle-orm';
import { db } from './db';
import { todayString } from './workout';

/**
 * Meal log (2026-09-09): plain-language macro tracking.
 *
 * The shape of the feature, and the reason it's this small: Liam has never been able to track
 * macros with a food-database app — the friction is in the *logging*, not the arithmetic. So he
 * tells mew what he ate in a sentence and MEW does the estimating; lift stores both halves and
 * totals them. This module deliberately contains NO food database, no lookup, no search: it
 * validates, stores, and sums whatever numbers the agent supplies.
 *
 * The two halves are not equivalent and are never merged:
 *  - `description` — the user's own words. The durable record. Re-estimating never rewrites it.
 *  - macros — the agent's estimate OF that description, freely revisable (PATCH /api/meals/:id).
 *    All four are nullable: a meal logged with no numbers is still a logged meal.
 *
 * DEFERRED (schema is ready, nothing user-facing): prepped-batch reconciliation — log a batch
 * ("2 lb 85/15 ground beef + beans + onion burrito filling"), attribute portions of it across
 * several days, then check the per-meal estimates against the batch's harder total. `meal.batch_id`
 * is the hook; there is no batch table and nothing writes the column yet.
 */

function requireDb() {
	if (!db) throw new Error('DATABASE_URL not configured');
	return db;
}

/**
 * Bootstrap: create the meal table if it doesn't exist yet. Same story as `ensureActivityColumns`
 * in activity.ts — the box that shipped this has no usable DATABASE_URL (the local .env is a
 * Vercel pull with the secrets redacted), so the first prod touch creates the table instead of a
 * migration run. Matches drizzle/0012_meal_log.sql exactly; that migration is IF-NOT-EXISTS-guarded,
 * so running `db:migrate` later is a no-op either way. Memoized per instance. Every query in this
 * module must await it first.
 */
let ensured: Promise<void> | null = null;
export function ensureMealTable(): Promise<void> {
	if (!ensured) {
		const d = requireDb();
		ensured = (async () => {
			await d.execute(sql`
				CREATE TABLE IF NOT EXISTS "meal" (
					"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
					"user_id" uuid NOT NULL REFERENCES "user"("id") ON DELETE cascade,
					"date" date NOT NULL,
					"slot" text,
					"description" text NOT NULL,
					"calories" integer,
					"protein_g" numeric(6, 1),
					"carbs_g" numeric(6, 1),
					"fat_g" numeric(6, 1),
					"items" jsonb,
					"notes" text,
					"batch_id" uuid,
					"order_index" integer DEFAULT 0 NOT NULL,
					"source" text DEFAULT 'agent' NOT NULL,
					"created_at" timestamp with time zone DEFAULT now() NOT NULL,
					"updated_at" timestamp with time zone DEFAULT now() NOT NULL
				)
			`);
			await d.execute(
				sql`CREATE INDEX IF NOT EXISTS "meal_user_date_idx" ON "meal" ("user_id","date")`
			);
		})().catch((e) => {
			ensured = null; // let the next call retry
			throw e;
		});
	}
	return ensured;
}

/**
 * Daily targets, as ranges (projects/fitness/meals.md): protein 160-180g/day, 2,500-3,000 kcal on
 * training days. App-level constants for now — one user, one set of targets. When a second user or
 * a phase change needs different numbers these move to a per-user row next to `goal`; the API
 * already returns them in the payload so the UI never hardcodes them.
 */
export const NUTRITION_TARGETS = {
	proteinG: { min: 160, max: 180 },
	calories: { min: 2500, max: 3000 }
} as const;

export type MealItem = {
	name: string;
	qty?: string | null; // free text — "0.25 lb", "3", "1 cup"
	calories?: number | null;
	proteinG?: number | null;
	carbsG?: number | null;
	fatG?: number | null;
};

export type MealInput = {
	date?: string; // YYYY-MM-DD, default today (app TZ); backdating is normal
	slot?: string | null; // free text label
	description: string;
	calories?: number | null;
	proteinG?: number | null;
	carbsG?: number | null;
	fatG?: number | null;
	items?: MealItem[] | null;
	notes?: string | null;
};

export type Meal = {
	id: string;
	date: string;
	slot: string | null;
	description: string;
	calories: number | null;
	proteinG: number | null;
	carbsG: number | null;
	fatG: number | null;
	items: MealItem[] | null;
	notes: string | null;
	source: string;
};

export type MealTotals = {
	calories: number;
	proteinG: number;
	carbsG: number;
	fatG: number;
	meals: number;
	/** True when at least one of the day's meals carries no macro estimate — the totals undercount. */
	partial: boolean;
};

export type MealDay = { date: string; meals: Meal[]; totals: MealTotals };

// ---- validation ------------------------------------------------------------------------------

const MAX_DESCRIPTION = 1000;
const MAX_ITEMS = 40;

/** Accept camelCase or snake_case (agents send both): proteinG | protein_g | protein. */
function pick(b: Record<string, unknown>, ...keys: string[]): unknown {
	for (const k of keys) if (b[k] != null) return b[k];
	return undefined;
}

/**
 * Parse one optional macro number. Rejects junk loudly rather than coercing — a silently-dropped
 * estimate would show up as a wrong daily total, which is worse than a 400.
 */
function macro(
	raw: unknown,
	field: string,
	max: number,
	problems: string[],
	round: (n: number) => number
): number | null | undefined {
	if (raw === undefined) return undefined;
	if (raw === null) return null;
	const n = Number(raw);
	if (!Number.isFinite(n) || n < 0 || n > max) {
		problems.push(`"${field}" must be a number between 0 and ${max} (or null if unknown)`);
		return undefined;
	}
	return round(n);
}
const asInt = (n: number) => Math.round(n);
const asTenth = (n: number) => Math.round(n * 10) / 10;

function validateItems(raw: unknown, problems: string[]): MealItem[] | null | undefined {
	if (raw === undefined) return undefined;
	if (raw === null) return null;
	if (!Array.isArray(raw)) {
		problems.push('"items" must be an array of { name, qty?, calories?, proteinG?, carbsG?, fatG? }');
		return undefined;
	}
	if (raw.length > MAX_ITEMS) {
		problems.push(`"items" is capped at ${MAX_ITEMS} per meal`);
		return undefined;
	}
	const items: MealItem[] = [];
	raw.forEach((entry, i) => {
		if (entry == null || typeof entry !== 'object') {
			problems.push(`items[${i}] must be an object`);
			return;
		}
		const e = entry as Record<string, unknown>;
		const name = typeof e.name === 'string' ? e.name.trim() : '';
		if (!name) {
			problems.push(`items[${i}].name is required`);
			return;
		}
		const qtyRaw = pick(e, 'qty', 'quantity', 'amount');
		items.push({
			name: name.slice(0, 120),
			qty: qtyRaw == null ? null : String(qtyRaw).trim().slice(0, 60) || null,
			calories: macro(pick(e, 'calories', 'kcal', 'cal'), `items[${i}].calories`, 20000, problems, asInt) ?? null,
			proteinG: macro(pick(e, 'proteinG', 'protein_g', 'protein', 'p'), `items[${i}].proteinG`, 2000, problems, asTenth) ?? null,
			carbsG: macro(pick(e, 'carbsG', 'carbs_g', 'carbs', 'c'), `items[${i}].carbsG`, 2000, problems, asTenth) ?? null,
			fatG: macro(pick(e, 'fatG', 'fat_g', 'fat', 'f'), `items[${i}].fatG`, 2000, problems, asTenth) ?? null
		});
	});
	return items;
}

/**
 * Validate an agent/UI-supplied meal. Mirrors validateActivityInput: force the caller to our shape
 * and return precise field-level problems (→ 400) rather than guessing at a variant format.
 */
export function validateMealInput(body: unknown): { input: MealInput } | { problems: string[] } {
	const problems: string[] = [];
	if (body == null || typeof body !== 'object') return { problems: ['body must be a JSON object'] };
	const b = body as Record<string, unknown>;

	const descRaw = pick(b, 'description', 'text', 'meal');
	const description = typeof descRaw === 'string' ? descRaw.trim() : '';
	if (!description) {
		problems.push('"description" is required — what the user actually said they ate, in their words');
	} else if (description.length > MAX_DESCRIPTION) {
		problems.push(`"description" is capped at ${MAX_DESCRIPTION} characters`);
	}

	const slotRaw = pick(b, 'slot', 'label', 'mealType');
	let slot: string | null = null;
	if (slotRaw != null) {
		slot = String(slotRaw).trim().slice(0, 40) || null;
	}

	const date = b.date == null ? undefined : String(b.date);
	if (date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
		problems.push('"date" must be YYYY-MM-DD (the day it was eaten); omit for today');
	}

	const calories = macro(pick(b, 'calories', 'kcal', 'cal'), 'calories', 20000, problems, asInt);
	const proteinG = macro(pick(b, 'proteinG', 'protein_g', 'protein'), 'proteinG', 2000, problems, asTenth);
	const carbsG = macro(pick(b, 'carbsG', 'carbs_g', 'carbs'), 'carbsG', 2000, problems, asTenth);
	const fatG = macro(pick(b, 'fatG', 'fat_g', 'fat'), 'fatG', 2000, problems, asTenth);
	const items = validateItems(b.items, problems);

	const notes = typeof b.notes === 'string' && b.notes.trim() ? b.notes.trim() : null;

	if (problems.length) return { problems };
	return {
		input: {
			date,
			slot,
			description,
			calories: calories ?? null,
			proteinG: proteinG ?? null,
			carbsG: carbsG ?? null,
			fatG: fatG ?? null,
			items: items ?? null,
			notes
		}
	};
}

export type MealPatch = Partial<Omit<MealInput, 'date'>> & { date?: string };

/**
 * Validate a correction. Unlike create, EVERY field is optional and only the keys present are
 * written — so "actually that was 45g protein" doesn't blank the description, and explicitly
 * sending null clears an estimate.
 */
export function validateMealPatch(body: unknown): { patch: MealPatch } | { problems: string[] } {
	const problems: string[] = [];
	if (body == null || typeof body !== 'object') return { problems: ['body must be a JSON object'] };
	const b = body as Record<string, unknown>;
	const patch: MealPatch = {};

	if ('description' in b) {
		const description = typeof b.description === 'string' ? b.description.trim() : '';
		if (!description) problems.push('"description" cannot be blank — omit it to leave it unchanged');
		else if (description.length > MAX_DESCRIPTION)
			problems.push(`"description" is capped at ${MAX_DESCRIPTION} characters`);
		else patch.description = description;
	}
	if ('slot' in b) patch.slot = b.slot == null ? null : String(b.slot).trim().slice(0, 40) || null;
	if ('notes' in b) patch.notes = b.notes == null ? null : String(b.notes).trim() || null;
	if ('date' in b) {
		const date = String(b.date);
		if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) problems.push('"date" must be YYYY-MM-DD');
		else patch.date = date;
	}
	for (const [key, aliases, max, round] of [
		['calories', ['calories', 'kcal', 'cal'], 20000, asInt],
		['proteinG', ['proteinG', 'protein_g', 'protein'], 2000, asTenth],
		['carbsG', ['carbsG', 'carbs_g', 'carbs'], 2000, asTenth],
		['fatG', ['fatG', 'fat_g', 'fat'], 2000, asTenth]
	] as const) {
		const present = aliases.find((a) => a in b);
		if (!present) continue;
		// macro() maps an explicit null → null, which is how a caller clears a bad estimate.
		const v = macro(b[present], key, max, problems, round);
		if (v !== undefined) (patch as Record<string, unknown>)[key] = v;
	}
	if ('items' in b) {
		const items = validateItems(b.items, problems);
		if (items !== undefined) patch.items = items;
	}

	if (problems.length) return { problems };
	if (Object.keys(patch).length === 0) return { problems: ['nothing to update — send at least one field'] };
	return { patch };
}

// ---- reads -----------------------------------------------------------------------------------

const n = (v: unknown): number | null => (v == null ? null : Number(v));

/** Guard before an id lands in a uuid comparison — a malformed id is a miss, not a 500. */
export const isUuid = (v: string) =>
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

type Row = {
	id: string;
	date: string;
	slot: string | null;
	description: string;
	calories: number | string | null;
	protein_g: string | null;
	carbs_g: string | null;
	fat_g: string | null;
	items: MealItem[] | null;
	notes: string | null;
	source: string;
};

function toMeal(r: Row): Meal {
	return {
		id: r.id,
		date: r.date,
		slot: r.slot,
		description: r.description,
		calories: n(r.calories),
		proteinG: n(r.protein_g),
		carbsG: n(r.carbs_g),
		fatG: n(r.fat_g),
		items: r.items ?? null,
		notes: r.notes,
		source: r.source
	};
}

export function totalsFor(meals: Meal[]): MealTotals {
	const t: MealTotals = { calories: 0, proteinG: 0, carbsG: 0, fatG: 0, meals: meals.length, partial: false };
	for (const m of meals) {
		t.calories += m.calories ?? 0;
		t.proteinG += m.proteinG ?? 0;
		t.carbsG += m.carbsG ?? 0;
		t.fatG += m.fatG ?? 0;
		if (m.calories == null && m.proteinG == null) t.partial = true;
	}
	t.proteinG = asTenth(t.proteinG);
	t.carbsG = asTenth(t.carbsG);
	t.fatG = asTenth(t.fatG);
	return t;
}

/**
 * Meals in a date window, grouped by local day (newest day first, meals in logged order within a
 * day). Days with no meals are omitted — the caller decides whether an empty day is worth showing.
 */
export async function listMealDays(
	userId: string,
	opts: { from?: string; to?: string; limit?: number } = {}
): Promise<MealDay[]> {
	const d = requireDb();
	await ensureMealTable();
	const to = opts.to ?? opts.from ?? todayString();
	const from = opts.from ?? to;
	const limit = Math.min(Math.max(opts.limit ?? 500, 1), 2000);
	const res = await d.execute(sql`
		select id, to_char(date, 'YYYY-MM-DD') as date, slot, description, calories,
			protein_g, carbs_g, fat_g, items, notes, source
		from meal
		where user_id = ${userId} and date >= ${from} and date <= ${to}
		order by date desc, order_index asc, created_at asc
		limit ${limit}
	`);
	const days: MealDay[] = [];
	let current: MealDay | null = null;
	for (const raw of res.rows as unknown as Row[]) {
		const m = toMeal(raw);
		if (!current || current.date !== m.date) {
			current = { date: m.date, meals: [], totals: totalsFor([]) };
			days.push(current);
		}
		current.meals.push(m);
	}
	for (const day of days) day.totals = totalsFor(day.meals);
	return days;
}

/** One day's meals + totals, always returned (an empty day is a real answer: nothing logged yet). */
export async function getMealDay(userId: string, date: string): Promise<MealDay> {
	const days = await listMealDays(userId, { from: date, to: date });
	return days[0] ?? { date, meals: [], totals: totalsFor([]) };
}

/**
 * Today's totals for the home card — the same numbers as getMealDay without shipping the day's
 * descriptions to a page that only renders two lines of it.
 */
export async function getTodayNutrition(
	userId: string,
	date?: string
): Promise<{ date: string; totals: MealTotals }> {
	const d = requireDb();
	await ensureMealTable();
	const day = date ?? todayString();
	const res = await d.execute(sql`
		select coalesce(sum(calories), 0) as calories, coalesce(sum(protein_g), 0) as protein_g,
			coalesce(sum(carbs_g), 0) as carbs_g, coalesce(sum(fat_g), 0) as fat_g,
			count(*) as meals,
			count(*) filter (where calories is null and protein_g is null) as unestimated
		from meal
		where user_id = ${userId} and date = ${day}
	`);
	const r = res.rows[0] as Record<string, unknown>;
	return {
		date: day,
		totals: {
			calories: Number(r.calories ?? 0),
			proteinG: asTenth(Number(r.protein_g ?? 0)),
			carbsG: asTenth(Number(r.carbs_g ?? 0)),
			fatG: asTenth(Number(r.fat_g ?? 0)),
			meals: Number(r.meals ?? 0),
			partial: Number(r.unestimated ?? 0) > 0
		}
	};
}

// ---- overview: the last days and weeks at a glance --------------------------------------------

export type NutritionTargets = typeof NUTRITION_TARGETS;
/** `totals` is null when nothing was logged that day. */
export type NutritionDay = { date: string; totals: MealTotals | null };
/** Averages run over logged days only, so an unlogged day neither helps nor hurts. */
export type NutritionSummary = {
	loggedDays: number;
	hitDays: number; // logged days with proteinG >= targets.proteinG.min
	avgProteinG: number | null;
	avgCalories: number | null;
};
export type NutritionWeek = NutritionSummary & { monday: string };
export type NutritionOverview = {
	days: NutritionDay[]; // the last OVERVIEW_DAYS calendar days ending today, oldest first
	window: NutritionSummary; // over `days`
	weeks: NutritionWeek[]; // Monday-to-Sunday, current week first
	targets: NutritionTargets;
};

export const OVERVIEW_DAYS = 14;
export const OVERVIEW_WEEKS = 4;

/** Calendar arithmetic on YYYY-MM-DD strings, in UTC so no local offset can shift the day. */
export function addDays(date: string, days: number): string {
	const [y, m, d] = date.split('-').map(Number);
	return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** A real calendar date: the right shape and no rollover (2026-02-31 is not a day). */
export const isDateString = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && addDays(s, 0) === s;

function mondayOf(date: string): string {
	const [y, m, d] = date.split('-').map(Number);
	const sundayZero = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
	return addDays(date, -((sundayZero + 6) % 7));
}

function summarize(days: NutritionDay[], targets: NutritionTargets): NutritionSummary {
	const logged = days.flatMap((d) => (d.totals ? [d.totals] : []));
	const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
	return {
		loggedDays: logged.length,
		hitDays: logged.filter((t) => t.proteinG >= targets.proteinG.min).length,
		avgProteinG: logged.length ? asTenth(mean(logged.map((t) => t.proteinG))) : null,
		avgCalories: logged.length ? Math.round(mean(logged.map((t) => t.calories))) : null
	};
}

export function buildNutritionOverview(
	mealDays: MealDay[],
	today: string,
	targets: NutritionTargets
): NutritionOverview {
	const totals = new Map(mealDays.map((d) => [d.date, d.totals]));
	const dayOf = (date: string): NutritionDay => ({ date, totals: totals.get(date) ?? null });
	const days = Array.from({ length: OVERVIEW_DAYS }, (_, i) =>
		dayOf(addDays(today, i - OVERVIEW_DAYS + 1))
	);
	const thisMonday = mondayOf(today);
	const weeks = Array.from({ length: OVERVIEW_WEEKS }, (_, w) => {
		const monday = addDays(thisMonday, -7 * w);
		const week = Array.from({ length: 7 }, (_, i) => dayOf(addDays(monday, i)));
		return { monday, ...summarize(week, targets) };
	});
	return { days, window: summarize(days, targets), weeks, targets };
}

export async function getNutritionOverview(
	userId: string,
	today = todayString()
): Promise<NutritionOverview> {
	const from = [
		addDays(mondayOf(today), -7 * (OVERVIEW_WEEKS - 1)),
		addDays(today, 1 - OVERVIEW_DAYS)
	].sort()[0];
	const days = await listMealDays(userId, { from, to: today, limit: 2000 });
	return buildNutritionOverview(days, today, NUTRITION_TARGETS);
}

// ---- writes ----------------------------------------------------------------------------------

/**
 * Log a batch of meals. NOT idempotent, deliberately: "a few chocolate chip cookies" twice in one
 * day is two real snacks, and de-duping on (date, description) would silently swallow the second.
 * Corrections go through updateMeal / deleteMeal instead.
 *
 * `order_index` is assigned per (user, date) at insert time so a day's meals keep the order they
 * were logged in — free-text slots ("midnight snack") can't be sorted any other way.
 */
export async function logMeals(
	userId: string,
	inputs: MealInput[],
	source: 'manual' | 'agent' | 'import' = 'agent'
): Promise<{ logged: number; mealIds: string[] }> {
	const d = requireDb();
	await ensureMealTable();
	const mealIds: string[] = [];
	for (const input of inputs) {
		const date = input.date ?? todayString();
		const res = await d.execute(sql`
			insert into meal (user_id, date, slot, description, calories, protein_g, carbs_g, fat_g,
				items, notes, source, order_index)
			values (${userId}, ${date}, ${input.slot ?? null}, ${input.description},
				${input.calories ?? null}, ${input.proteinG ?? null}, ${input.carbsG ?? null},
				${input.fatG ?? null},
				${input.items ? JSON.stringify(input.items) : null}::jsonb,
				${input.notes ?? null}, ${source},
				coalesce((select max(order_index) + 1 from meal where user_id = ${userId} and date = ${date}), 0))
			returning id
		`);
		mealIds.push((res.rows[0] as { id: string }).id);
	}
	return { logged: mealIds.length, mealIds };
}

/** Apply a correction. Returns the updated meal, or null if the id isn't this user's. */
export async function updateMeal(userId: string, id: string, patch: MealPatch): Promise<Meal | null> {
	if (!isUuid(id)) return null;
	const d = requireDb();
	await ensureMealTable();
	const sets: SQL[] = [];
	if ('description' in patch) sets.push(sql`description = ${patch.description}`);
	if ('slot' in patch) sets.push(sql`slot = ${patch.slot ?? null}`);
	if ('notes' in patch) sets.push(sql`notes = ${patch.notes ?? null}`);
	if ('date' in patch) sets.push(sql`date = ${patch.date}`);
	if ('calories' in patch) sets.push(sql`calories = ${patch.calories ?? null}`);
	if ('proteinG' in patch) sets.push(sql`protein_g = ${patch.proteinG ?? null}`);
	if ('carbsG' in patch) sets.push(sql`carbs_g = ${patch.carbsG ?? null}`);
	if ('fatG' in patch) sets.push(sql`fat_g = ${patch.fatG ?? null}`);
	if ('items' in patch)
		sets.push(sql`items = ${patch.items ? JSON.stringify(patch.items) : null}::jsonb`);
	sets.push(sql`updated_at = now()`);
	const res = await d.execute(sql`
		update meal set ${sql.join(sets, sql`, `)}
		where id = ${id} and user_id = ${userId}
		returning id, to_char(date, 'YYYY-MM-DD') as date, slot, description, calories,
			protein_g, carbs_g, fat_g, items, notes, source
	`);
	return res.rows.length ? toMeal(res.rows[0] as unknown as Row) : null;
}

/** Delete a meal. Returns false if the id isn't this user's (so callers can 404 honestly). */
export async function deleteMeal(userId: string, id: string): Promise<boolean> {
	if (!isUuid(id)) return false;
	const d = requireDb();
	await ensureMealTable();
	const res = await d.execute(sql`
		delete from meal where id = ${id} and user_id = ${userId} returning id
	`);
	return res.rows.length > 0;
}
