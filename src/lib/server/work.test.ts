import { eq, sql } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { meal, quickLog, user, workItems } from './db/schema';
import { answer, BURRITOS, DATE, EGGS, TEXT } from './quickLog.fixtures';

const TOKEN = 'test-token';
vi.mock('$env/dynamic/private', () => ({ env: { WORK_TOKEN: 'test-token' } }));
vi.mock('./db', () => import('./db/testDb'));

const { db, migrateTestDb } = await import('./db/testDb');
const { createQuickLog, listQuickLogs } = await import('./quickLog');
const { isQuotaError, sparesAttempt } = await import('./work');
const workRoute = await import('../../routes/api/work/+server');
const itemRoute = await import('../../routes/api/work/[id]/+server');
const failRoute = await import('../../routes/api/work/[id]/fail/+server');

type Handler = (event: object) => Promise<Response>;
const auth = (token: string | null): Record<string, string> => (token ? { authorization: `Bearer ${token}` } : {});

async function getWork(limit: number, token: string | null = TOKEN) {
	const url = new URL(`http://lift.test/api/work?limit=${limit}`);
	const response = await (workRoute.GET as Handler)({ request: new Request(url, { headers: auth(token) }), url });
	return { status: response.status, body: await response.json() };
}

async function post(route: { POST: unknown }, id: number, body: unknown, token: string | null = TOKEN) {
	const request = new Request(`http://lift.test/api/work/${id}`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', ...auth(token) },
		body: JSON.stringify(body)
	});
	const response = await (route.POST as Handler)({ request, params: { id: String(id) } });
	return { status: response.status, body: await response.json() };
}

const itemRow = async (id: number) => (await db.select().from(workItems).where(eq(workItems.id, id)))[0];
const logStatus = async (userId: string) => (await listQuickLogs(userId, DATE)).map((log) => log.status);

let userId: string;
const queueLog = () => createQuickLog(userId, 'nutrition', TEXT, DATE);

beforeAll(async () => {
	await migrateTestDb();
	[{ id: userId }] = await db.insert(user).values({ name: 'Test' }).returning({ id: user.id });
});

beforeEach(async () => {
	await db.delete(meal);
	await db.delete(quickLog);
	await db.delete(workItems);
});

describe('the work token', () => {
	it('answers 404 to every endpoint without it or with the wrong one', async () => {
		await queueLog();
		const [row] = await db.select().from(workItems);
		for (const token of [null, 'wrong-token']) {
			expect((await getWork(1, token)).status).toBe(404);
			expect((await post(itemRoute, row.id, answer(), token)).status).toBe(404);
			expect((await post(failRoute, row.id, { error: 'x' }, token)).status).toBe(404);
		}
		expect((await itemRow(row.id)).status).toBe('pending');
	});
});

describe('GET /api/work', () => {
	it('leases items for 15 minutes and never hands the same item out twice', async () => {
		await queueLog();
		const first = await getWork(5);
		expect(first.status).toBe(200);
		expect(first.body.app).toBe('lift');
		expect(first.body.items).toHaveLength(1);
		const [item] = first.body.items;
		expect(Object.keys(item).sort()).toEqual(['id', 'kind', 'model', 'prompt', 'schema']);
		expect(item).toMatchObject({ kind: 'nutrition', model: 'sonnet' });
		expect(item.prompt).toContain(TEXT);
		expect(item.prompt).toContain(DATE);
		expect(item.schema.required).toEqual(['meals']);

		const row = await itemRow(item.id);
		expect(row.status).toBe('leased');
		const minutes = (row.leaseUntil!.getTime() - Date.now()) / 60_000;
		expect(minutes).toBeGreaterThan(14.9);
		expect(minutes).toBeLessThanOrEqual(15);

		expect((await getWork(5)).body.items).toEqual([]);
	});

	it('answers an empty queue with no items', async () => {
		expect(await getWork(1)).toEqual({ status: 200, body: { app: 'lift', items: [] } });
	});

	it('offers an item again once its lease has run out', async () => {
		await queueLog();
		const [item] = (await getWork(1)).body.items;
		await db.update(workItems).set({ leaseUntil: sql`now() - interval '1 minute'` }).where(eq(workItems.id, item.id));
		expect((await getWork(1)).body.items.map((i: { id: number }) => i.id)).toEqual([item.id]);
	});
});

describe('POST /api/work/<id>', () => {
	it('saves the meals on the log day after the meals already there, and marks the item done', async () => {
		await db.insert(meal).values({ userId, date: DATE, description: 'coffee', orderIndex: 0 });
		const log = await queueLog();
		const [item] = (await getWork(1)).body.items;
		const done = await post(itemRoute, item.id, answer());
		expect(done).toEqual({ status: 200, body: { id: item.id, status: 'done' } });

		const saved = await db.select().from(meal).where(eq(meal.quickLogId, log.id)).orderBy(meal.orderIndex);
		expect(saved.map((m) => [m.date, m.slot, m.description, m.calories, m.proteinG, m.source, m.orderIndex])).toEqual([
			[DATE, null, BURRITOS.description, 2000, '90.0', 'agent', 1],
			[DATE, 'breakfast', EGGS.description, 156, '12.6', 'agent', 2]
		]);
		expect(saved[1].items).toEqual(EGGS.items);
		expect(await itemRow(item.id)).toMatchObject({ status: 'done', runner: 'test', usage: { input_tokens: 10, output_tokens: 20 } });
		expect(await logStatus(userId)).toEqual(['done']);
	});

	it('answers 409 when the lease was lost, and changes nothing', async () => {
		await queueLog();
		const [item] = (await getWork(1)).body.items;
		await db.update(workItems).set({ leaseUntil: sql`now() - interval '1 second'` }).where(eq(workItems.id, item.id));
		expect((await post(itemRoute, item.id, answer())).status).toBe(409);
		expect(await db.select().from(meal)).toEqual([]);
	});

	it('answers 409 to a second post of a finished item, and adds no meals', async () => {
		await queueLog();
		const [item] = (await getWork(1)).body.items;
		expect((await post(itemRoute, item.id, answer())).status).toBe(200);
		expect((await post(itemRoute, item.id, answer())).status).toBe(409);
		expect(await db.select().from(meal)).toHaveLength(2);
	});

	it('answers 422 to an invalid result, releases the item, and counts the attempt', async () => {
		await queueLog();
		const [item] = (await getWork(1)).body.items;
		const bad = await post(itemRoute, item.id, answer([{ ...BURRITOS, calories: 6000 }]));
		expect(bad).toEqual({
			status: 422,
			body: { message: 'meals[0].calories must be a whole number from 0 to 5000', status: 'pending', attempts: 1 }
		});
		expect(await itemRow(item.id)).toMatchObject({ status: 'pending', attempts: 1, leaseUntil: null });
		expect(await logStatus(userId)).toEqual(['pending']);
		expect((await getWork(1)).body.items.map((i: { id: number }) => i.id)).toEqual([item.id]);
	});

	it('parks an item as failed after 3 invalid results, and fails its log with the last error', async () => {
		await queueLog();
		let last;
		for (let attempt = 1; attempt <= 3; attempt++) {
			const [item] = (await getWork(1)).body.items;
			last = await post(itemRoute, item.id, { result: 'not json', runner: 'test' });
		}
		expect(last).toMatchObject({ status: 422, body: { status: 'failed', attempts: 3, message: 'result is not JSON' } });
		expect((await getWork(5)).body.items).toEqual([]);
		const [log] = await listQuickLogs(userId, DATE);
		expect(log).toMatchObject({ status: 'failed', error: 'result is not JSON' });
		expect(await db.select().from(meal)).toEqual([]);
	});

	it('answers 404 for an item that does not exist', async () => {
		expect((await post(itemRoute, 999_999, answer())).status).toBe(404);
	});
});

describe('POST /api/work/<id>/fail', () => {
	it('recognizes the Claude CLI quota messages and nothing else', () => {
		for (const error of ['Claude AI usage limit reached|1796140800', "You've hit your limit · resets 3pm", 'API Error: 429 rate_limit_error'])
			expect(isQuotaError(error)).toBe(true);
		for (const error of ['claude exited with code 1', 'result is not JSON']) expect(isQuotaError(error)).toBe(false);
	});

	it('lets the quota field decide, and reads the error text only when the field is missing', () => {
		expect(sparesAttempt({ error: 'Not logged in', quota: true })).toBe(true);
		expect(sparesAttempt({ error: 'API Error: 529 overloaded', quota: true })).toBe(true);
		expect(sparesAttempt({ error: 'rate limit in the item output', quota: false })).toBe(false);
		expect(sparesAttempt({ error: 'quota: Claude AI usage limit reached' })).toBe(true);
		expect(sparesAttempt({ error: 'claude exited with code 1' })).toBe(false);
	});

	it('spends no attempt when the runner sends quota: true, whatever the error says', async () => {
		await queueLog();
		const [item] = (await getWork(1)).body.items;
		const released = await post(failRoute, item.id, { error: 'Not logged in', quota: true, runner: 'test' });
		expect(released).toEqual({ status: 200, body: { id: item.id, status: 'pending', attempts: 0, counted: false } });
		expect(await logStatus(userId)).toEqual(['pending']);
	});

	it('spends an attempt when the runner sends quota: false', async () => {
		await queueLog();
		const [item] = (await getWork(1)).body.items;
		const released = await post(failRoute, item.id, { error: 'timed out after 600s', quota: false, runner: 'test' });
		expect(released).toEqual({ status: 200, body: { id: item.id, status: 'pending', attempts: 1, counted: true } });
	});

	it('releases an item without spending an attempt when the runner hit its quota', async () => {
		await queueLog();
		const [item] = (await getWork(1)).body.items;
		const released = await post(failRoute, item.id, { error: 'Claude AI usage limit reached|1796140800' });
		expect(released).toEqual({ status: 200, body: { id: item.id, status: 'pending', attempts: 0, counted: false } });
		expect((await getWork(1)).body.items).toHaveLength(1);
	});

	it('spends an attempt when the runner crashed, and parks the item and fails the log on the third', async () => {
		await queueLog();
		const outcomes = [];
		for (let attempt = 1; attempt <= 3; attempt++) {
			const [item] = (await getWork(1)).body.items;
			outcomes.push((await post(failRoute, item.id, { error: 'claude exited with code 1' })).body);
		}
		expect(outcomes.map((o) => [o.status, o.attempts, o.counted])).toEqual([
			['pending', 1, true],
			['pending', 2, true],
			['failed', 3, true]
		]);
		expect((await listQuickLogs(userId, DATE))[0]).toMatchObject({ status: 'failed', error: 'claude exited with code 1' });
	});

	it('answers 409 when the item is not leased', async () => {
		await queueLog();
		const [row] = await db.select().from(workItems);
		expect((await post(failRoute, row.id, { error: 'x' })).status).toBe(409);
	});
});
