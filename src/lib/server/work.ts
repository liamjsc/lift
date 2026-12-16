import { and, eq, gte, sql } from 'drizzle-orm';
import { db as maybeDb, schema } from './db';
import type { WorkKind, WorkModel } from './db/schema';
import { nutritionWork } from './quickLog';

/**
 * lift's side of the fleet work contract (isengard docs/decisions/2026-12-01-claude-work.md),
 * ported from lookout. The runner on Liam's PC leases items here, runs Claude, and posts results
 * back. lift owns each item's prompt and schema and decides what a result means.
 */

const { workItems } = schema;

export const APP = 'lift';
export const LEASE_MINUTES = 15;
export const MAX_ATTEMPTS = 3;

export type WorkItem = { id: number; kind: WorkKind; model: WorkModel; prompt: string; schema?: unknown };
export type WorkRow = typeof workItems.$inferSelect;
export type Reply = { status: 200 | 404 | 409 | 422; body: Record<string, unknown> };
export type Checked<T = unknown> = { ok: true; value: T } | { ok: false; error: string };

/** What one kind of work does with a result. The prompt and schema are written when the item is queued. */
export type WorkHandler = {
	check(item: WorkRow, result: unknown): Checked;
	apply(item: WorkRow, value: unknown): Promise<void>;
	/** Runs once when the item is parked as failed after its last attempt. */
	parked(item: WorkRow, error: string): Promise<void>;
};

const HANDLERS: Record<WorkKind, WorkHandler> = { nutrition: nutritionWork };

function requireDb() {
	if (!maybeDb) throw new Error('DATABASE_URL not configured');
	return maybeDb;
}

/**
 * Whether a release should spare the item's attempt. The runner sends `quota: true` when it failed
 * rather than the item (a usage limit, a failed login, an overloaded API, a claude that won't start)
 * and `quota: false` when the item failed. Without the field, the error text decides.
 */
export function sparesAttempt(body: { error: string; quota?: unknown }) {
	return typeof body.quota === 'boolean' ? body.quota : isQuotaError(body.error);
}

/** A usage-limit or quota message from the Claude CLI, or a runner's `quota: ` prefix. */
export function isQuotaError(error: string) {
	return /usage limit|limit reached|hit your( \w+)? limit|quota|rate.?limit|\b429\b/i.test(error);
}

/**
 * Leases up to `limit` items for 15 minutes, oldest first. An item whose lease ran out is offered
 * again. SKIP LOCKED keeps two concurrent calls from leasing the same item.
 */
export async function lease(limit: number): Promise<WorkItem[]> {
	const leased = await requireDb().execute<{ id: number; kind: WorkKind; model: WorkModel; prompt: string; schema: unknown }>(sql`
		update work_items set status = 'leased', lease_until = now() + make_interval(mins => ${LEASE_MINUTES}::integer)
		where id in (
			select id from work_items
			where status = 'pending' or (status = 'leased' and lease_until < now())
			order by id
			limit ${limit}::integer
			for update skip locked
		)
		returning id, kind, model, prompt, schema`);
	return leased.rows
		.sort((a, b) => a.id - b.id)
		.map(({ schema, ...item }) => (schema == null ? item : { ...item, schema }));
}

const holdsLease = (id: number) =>
	and(eq(workItems.id, id), eq(workItems.status, 'leased'), gte(workItems.leaseUntil, sql`now()`));

async function find(id: number) {
	const [item] = await requireDb().select().from(workItems).where(eq(workItems.id, id));
	return item;
}

/** Spends an attempt and releases the item, or parks it as failed on the last attempt. */
async function spendAttempt(item: WorkRow, error: string) {
	const [spent] = await requireDb()
		.update(workItems)
		.set({
			attempts: sql`${workItems.attempts} + 1`,
			status: sql`case when ${workItems.attempts} + 1 >= ${MAX_ATTEMPTS} then 'failed' else 'pending' end`,
			leaseUntil: null,
			lastError: error
		})
		.where(holdsLease(item.id))
		.returning({ status: workItems.status, attempts: workItems.attempts });
	if (spent?.status === 'failed') await HANDLERS[item.kind].parked(item, error);
	return spent;
}

const LOST: Reply = { status: 409, body: { message: 'The lease on this item was lost. It may be done or leased to another runner.' } };
const MISSING: Reply = { status: 404, body: { message: 'Not found.' } };

export async function complete(id: number, body: unknown): Promise<Reply> {
	const item = await find(id);
	if (!item) return MISSING;
	if (item.status !== 'leased' || !item.leaseUntil || item.leaseUntil < new Date()) return LOST;

	const posted = body as { result?: unknown; usage?: unknown; runner?: unknown } | null;
	const checked: Checked =
		posted && typeof posted === 'object' && 'result' in posted
			? HANDLERS[item.kind].check(item, posted.result)
			: { ok: false, error: 'body has no result' };
	if (!checked.ok) {
		const spent = await spendAttempt(item, checked.error);
		if (!spent) return LOST;
		return { status: 422, body: { message: checked.error, status: spent.status, attempts: spent.attempts } };
	}

	const [claimed] = await requireDb()
		.update(workItems)
		.set({
			status: 'done',
			result: posted!.result as object,
			usage: (posted!.usage ?? null) as object | null,
			runner: typeof posted!.runner === 'string' ? posted!.runner : null,
			leaseUntil: null,
			lastError: null,
			doneAt: sql`now()`
		})
		.where(holdsLease(id))
		.returning({ id: workItems.id });
	if (!claimed) return LOST;
	try {
		await HANDLERS[item.kind].apply(item, checked.value);
	} catch (error) {
		await requireDb().update(workItems).set({ status: 'pending', doneAt: null }).where(eq(workItems.id, id));
		throw error;
	}
	return { status: 200, body: { id, status: 'done' } };
}

export async function release(id: number, body: unknown): Promise<Reply> {
	const item = await find(id);
	if (!item) return MISSING;
	if (item.status !== 'leased' || !item.leaseUntil || item.leaseUntil < new Date()) return LOST;
	const posted = (body ?? {}) as { error?: unknown; quota?: unknown };
	const error = String(posted.error ?? 'released without an error message');

	if (sparesAttempt({ error, quota: posted.quota })) {
		const [released] = await requireDb()
			.update(workItems)
			.set({ status: 'pending', leaseUntil: null, lastError: error })
			.where(holdsLease(id))
			.returning({ status: workItems.status, attempts: workItems.attempts });
		if (!released) return LOST;
		return { status: 200, body: { id, ...released, counted: false } };
	}
	const spent = await spendAttempt(item, error);
	if (!spent) return LOST;
	return { status: 200, body: { id, ...spent, counted: true } };
}
