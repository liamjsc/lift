import { eq, sql } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { meal, quickLog, user, workItems } from './db/schema';
import { BURRITOS, DATE, EGGS, TEXT } from './quickLog.fixtures';

vi.mock('$env/dynamic/private', () => ({ env: {} }));
vi.mock('./db', () => import('./db/testDb'));

const { db, migrateTestDb } = await import('./db/testDb');
const { checkNutrition, createQuickLog, listQuickLogs, nutritionPrompt, nutritionWork, retryQuickLog, NUTRITION_SCHEMA } = await import('./quickLog');
const { lease } = await import('./work');
const logsRoute = await import('../../routes/api/quick-logs/+server');
const retryRoute = await import('../../routes/api/quick-logs/[id]/retry/+server');

type Handler = (event: object) => Promise<Response>;
const locals = (id: string | null) => ({ user: id ? { id } : null });
async function call(handler: unknown, event: object) {
	try {
		const response = await (handler as Handler)(event);
		return { status: response.status, body: await response.json() };
	} catch (thrown) {
		return { status: (thrown as { status: number }).status, body: null };
	}
}
const postLog = (userId: string | null, body: unknown) =>
	call(logsRoute.POST, {
		request: new Request('http://lift.test/api/quick-logs', { method: 'POST', body: JSON.stringify(body) }),
		locals: locals(userId)
	});
const getLogs = (userId: string | null, date: string) => {
	const url = new URL(`http://lift.test/api/quick-logs?date=${date}`);
	return call(logsRoute.GET, { url, locals: locals(userId) });
};
const retry = (userId: string | null, id: string) => call(retryRoute.POST, { params: { id }, locals: locals(userId) });

beforeAll(migrateTestDb);

describe('nutritionPrompt', () => {
	const prompt = nutritionPrompt(TEXT, DATE);

	it('carries the words and fixes the day', () => {
		expect(prompt).toContain(`<log>\n${TEXT}\n</log>`);
		expect(prompt).toContain('Tuesday, December 15, 2026 (2026-12-15)');
		expect(prompt).toContain('Every entry belongs to 2026-12-15.');
	});

	it('gives the estimating rules the MCP server gives agents', () => {
		expect(prompt).toContain('one entry per meal or snack');
		expect(prompt).toContain('free-text label');
		expect(prompt).toContain('Estimate from typical portions');
		expect(prompt).toContain("Don't ask for grams or brands");
		expect(prompt).toContain('items itemizes');
	});
});

describe('checkNutrition', () => {
	const result = (meals: unknown[]) => ({ meals });

	it('accepts the schema, posted parsed or as text', () => {
		expect(checkNutrition(result([BURRITOS, EGGS]))).toEqual({ ok: true, value: [BURRITOS, EGGS] });
		expect(checkNutrition(JSON.stringify(result([EGGS])))).toEqual({ ok: true, value: [EGGS] });
	});

	it('trims labels, rounds grams to a tenth, and drops blank quantities', () => {
		const checked = checkNutrition(
			result([{ ...EGGS, slot: '  breakfast ', proteinG: 12.64, items: [{ name: ' egg ', qty: ' ', proteinG: 6.33 }] }])
		);
		expect(checked).toEqual({
			ok: true,
			value: [{ ...EGGS, slot: 'breakfast', proteinG: 12.6, items: [{ name: 'egg', proteinG: 6.3 }] }]
		});
		expect(checkNutrition(result([{ ...EGGS, slot: '   ' }]))).toMatchObject({ ok: true, value: [{ slot: null }] });
	});

	it('rejects results outside the schema or past sane numbers', () => {
		const cases: [unknown, string][] = [
			['{"meals": [', 'result is not JSON'],
			[{}, 'result has no meals'],
			[result([]), 'result has no meals'],
			[result([{ ...EGGS, description: '  ' }]), 'meals[0].description is empty'],
			[result([EGGS, { ...BURRITOS, calories: 5001 }]), 'meals[1].calories must be a whole number from 0 to 5000'],
			[result([{ ...EGGS, calories: 155.5 }]), 'meals[0].calories must be a whole number from 0 to 5000'],
			[result([{ ...EGGS, proteinG: 501 }]), 'meals[0].proteinG must be a number from 0 to 500'],
			[result([{ ...EGGS, fatG: -1 }]), 'meals[0].fatG must be a number from 0 to 500'],
			[result([{ ...EGGS, carbsG: '1' }]), 'meals[0].carbsG must be a number from 0 to 500'],
			[result([{ ...EGGS, slot: 3 }]), 'meals[0].slot is not a string or null'],
			[result([{ ...EGGS, items: undefined }]), 'meals[0].items is not an array'],
			[result([{ ...EGGS, items: [{ qty: '2' }] }]), 'meals[0].items[0].name is empty'],
			[result([{ ...EGGS, items: [{ name: 'egg', calories: 9000 }] }]), 'meals[0].items[0].calories must be a number from 0 to 5000']
		];
		for (const [value, error] of cases) expect(checkNutrition(value)).toEqual({ ok: false, error });
	});

	it('matches the limits it sends the runner', () => {
		const meal = NUTRITION_SCHEMA.properties.meals.items;
		expect(meal.properties.calories).toMatchObject({ type: 'integer', minimum: 0, maximum: 5000 });
		expect(meal.properties.proteinG).toMatchObject({ minimum: 0, maximum: 500 });
		expect(meal.required).toEqual(['slot', 'description', 'calories', 'proteinG', 'carbsG', 'fatG', 'items']);
	});
});

describe('a quick log', () => {
	let userId: string;
	let otherId: string;
	const itemOf = async (logId: string) => {
		const [log] = await db.select().from(quickLog).where(eq(quickLog.id, logId));
		return (await db.select().from(workItems).where(eq(workItems.id, log.workItemId!)))[0];
	};
	const failLog = async (logId: string) => {
		const item = await itemOf(logId);
		await db.update(workItems).set({ status: 'failed', attempts: 3 }).where(eq(workItems.id, item.id));
		await nutritionWork.parked(item, 'result is not JSON');
	};

	beforeAll(async () => {
		[{ id: userId }, { id: otherId }] = await db
			.insert(user)
			.values([{ name: 'Test' }, { name: 'Other' }])
			.returning({ id: user.id });
	});

	beforeEach(async () => {
		await db.delete(meal);
		await db.delete(quickLog);
		await db.delete(workItems);
	});

	it('is stored with a queued nutrition item that carries its prompt and schema', async () => {
		const log = await createQuickLog(userId, 'nutrition', TEXT, DATE);
		expect(log).toMatchObject({ kind: 'nutrition', text: TEXT, date: DATE, status: 'pending', error: null, doneAt: null });
		expect(log.createdAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
		expect(new Date(log.createdAt).getTime()).toBeGreaterThan(Date.now() - 60_000);
		expect(await itemOf(log.id)).toMatchObject({
			kind: 'nutrition',
			model: 'sonnet',
			status: 'pending',
			prompt: nutritionPrompt(TEXT, DATE),
			schema: NUTRITION_SCHEMA,
			payload: { quickLogId: log.id }
		});
	});

	it('reads as processing only while its item holds a live lease', async () => {
		const log = await createQuickLog(userId, 'nutrition', TEXT, DATE);
		const status = async () => (await listQuickLogs(userId, DATE))[0].status;
		expect(await status()).toBe('pending');
		const [item] = await lease(1);
		expect(await status()).toBe('processing');
		await db.update(workItems).set({ leaseUntil: sql`now() - interval '1 second'` }).where(eq(workItems.id, item.id));
		expect(await status()).toBe('pending');
		expect(log.id).toBe((await listQuickLogs(userId, DATE))[0].id);
	});

	it("lists one user's logs for one day, oldest first", async () => {
		const second = await createQuickLog(userId, 'nutrition', 'chicken and rice', DATE);
		const first = await createQuickLog(userId, 'nutrition', 'oatmeal', DATE);
		await db.update(quickLog).set({ createdAt: sql`now() - interval '1 hour'` }).where(eq(quickLog.id, first.id));
		await createQuickLog(userId, 'nutrition', 'toast', '2026-12-14');
		await createQuickLog(otherId, 'nutrition', 'pizza', DATE);
		expect((await listQuickLogs(userId, DATE)).map((log) => log.id)).toEqual([first.id, second.id]);
	});

	it('applies a result once, however often it is applied', async () => {
		const log = await createQuickLog(userId, 'nutrition', TEXT, DATE);
		const item = await itemOf(log.id);
		await nutritionWork.apply(item, [BURRITOS, EGGS]);
		await nutritionWork.apply(item, [BURRITOS, EGGS]);
		const meals = await db.select().from(meal).where(eq(meal.quickLogId, log.id));
		expect(meals.map((m) => m.description).sort()).toEqual([BURRITOS.description, EGGS.description].sort());
		const [done] = await listQuickLogs(userId, DATE);
		expect(done).toMatchObject({ status: 'done', error: null });
		expect(done.doneAt).not.toBeNull();
	});

	it('stores no items list for a meal that has none', async () => {
		const log = await createQuickLog(userId, 'nutrition', 'black coffee', DATE);
		await nutritionWork.apply(await itemOf(log.id), [{ ...EGGS, description: 'black coffee', items: [] }]);
		expect((await db.select().from(meal))[0].items).toBeNull();
	});

	it('fails only the log whose current item was parked', async () => {
		const log = await createQuickLog(userId, 'nutrition', TEXT, DATE);
		const item = await itemOf(log.id);
		await nutritionWork.parked({ ...item, id: item.id + 1000 }, 'stale item');
		expect((await listQuickLogs(userId, DATE))[0].status).toBe('pending');
		await failLog(log.id);
		expect((await listQuickLogs(userId, DATE))[0]).toMatchObject({ status: 'failed', error: 'result is not JSON' });
	});

	it('retries a failed log with a fresh item, and only a failed one', async () => {
		const log = await createQuickLog(userId, 'nutrition', TEXT, DATE);
		expect(await retryQuickLog(userId, log.id)).toBe('not_failed');
		const firstItem = await itemOf(log.id);
		await failLog(log.id);

		expect(await retryQuickLog(otherId, log.id)).toBe('missing');
		expect(await retryQuickLog(userId, 'not-a-uuid')).toBe('missing');
		const retried = await retryQuickLog(userId, log.id);
		expect(retried).toMatchObject({ id: log.id, status: 'pending', error: null });

		const fresh = await itemOf(log.id);
		expect(fresh.id).not.toBe(firstItem.id);
		expect(fresh).toMatchObject({ status: 'pending', attempts: 0, prompt: firstItem.prompt, payload: { quickLogId: log.id } });
		expect((await lease(5)).map((item) => item.id)).toEqual([fresh.id]);
		expect(await retryQuickLog(userId, log.id)).toBe('not_failed');
	});
});

describe('the quick log API', () => {
	let userId: string;

	beforeAll(async () => {
		[{ id: userId }] = await db.insert(user).values({ name: 'Api' }).returning({ id: user.id });
	});

	beforeEach(async () => {
		await db.delete(quickLog);
		await db.delete(workItems);
	});

	it('answers 401 without a session', async () => {
		expect((await postLog(null, { kind: 'nutrition', text: TEXT, date: DATE })).status).toBe(401);
		expect((await getLogs(null, DATE)).status).toBe(401);
		expect((await retry(null, crypto.randomUUID())).status).toBe(401);
	});

	it('refuses an empty, overlong, or misdated log with a problem per field', async () => {
		const problems = async (body: unknown) => {
			const res = await postLog(userId, body);
			expect(res.status).toBe(400);
			return res.body.problems;
		};
		expect(await problems({ kind: 'nutrition', text: '   ', date: DATE })).toEqual(['"text" is required: what you ate, in your words']);
		expect(await problems({ kind: 'nutrition', text: 'x'.repeat(2001), date: DATE })).toEqual(['"text" is capped at 2000 characters']);
		expect(await problems({ kind: 'workout', text: TEXT, date: '2026-02-31' })).toEqual([
			'"kind" must be one of: nutrition',
			'"date" must be YYYY-MM-DD, the day the log is for'
		]);
		expect(await problems('large burrito')).toEqual(['body must be a JSON object']);
		expect(await db.select().from(quickLog)).toEqual([]);
	});

	it('stores a log, lists it for its day, and retries it once it fails', async () => {
		const created = await postLog(userId, { kind: 'nutrition', text: `  ${TEXT}  `, date: DATE });
		expect(created).toMatchObject({ status: 201, body: { log: { text: TEXT, date: DATE, status: 'pending' } } });
		const { id } = created.body.log;

		expect(await getLogs(userId, DATE)).toMatchObject({ status: 200, body: { date: DATE, logs: [{ id, status: 'pending' }] } });
		expect((await getLogs(userId, '2026-12-14')).body.logs).toEqual([]);
		expect((await getLogs(userId, 'today')).status).toBe(400);

		expect((await retry(userId, id)).status).toBe(409);
		await db.update(quickLog).set({ status: 'failed', error: 'result is not JSON' }).where(eq(quickLog.id, id));
		expect(await retry(userId, id)).toMatchObject({ status: 200, body: { log: { id, status: 'pending', error: null } } });
		expect((await retry(userId, crypto.randomUUID())).status).toBe(404);
	});
});
