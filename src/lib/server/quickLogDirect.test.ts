import { eq, sql } from 'drizzle-orm';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { meal, quickLog, rateLimit, user, workItems } from './db/schema';
import { BURRITOS, DATE, EGGS, TEXT } from './quickLog.fixtures';

/** The direct path, with the real SDK and SQL. Only the network and Vercel's waitUntil are stubbed. */

const env: Record<string, string | undefined> = vi.hoisted(() => ({}));
const background: Promise<unknown>[] = vi.hoisted(() => []);
vi.mock('$env/dynamic/private', () => ({ env }));
vi.mock('./db', () => import('./db/testDb'));
vi.mock('@vercel/functions', () => ({ waitUntil: (promise: Promise<unknown>) => background.push(promise) }));

const { db, migrateTestDb } = await import('./db/testDb');
const { createQuickLog, listQuickLogs, retryQuickLog, nutritionPrompt, FAILURES } = await import('./quickLog');

const reply = (text: string, stop_reason = 'end_turn') =>
	Response.json({
		id: 'msg_1',
		type: 'message',
		role: 'assistant',
		model: 'claude-sonnet-5-6',
		content: [{ type: 'thinking', thinking: '', signature: 'x' }, { type: 'text', text }],
		stop_reason,
		stop_sequence: null,
		usage: { input_tokens: 10, output_tokens: 20 }
	});
const meals = (...list: unknown[]) => reply(JSON.stringify({ meals: list }));
const RAW = 'raw API words nobody should see';
const refusal = (status: number, type: string, error_code?: string) =>
	Response.json(
		{ type: 'error', error: { type, message: RAW, ...(error_code && { details: { error_code } }) }, request_id: 'req_1' },
		{ status, headers: { 'retry-after-ms': '1' } }
	);

const claude = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const settle = () => Promise.all(background.splice(0));

let userId: string;
let otherId: string;
const create = (text = TEXT, by = userId) => createQuickLog(by, 'nutrition', text, DATE);
const read = async (by = userId) => (await listQuickLogs(by, DATE))[0];
const startedAgo = (id: string, seconds: number) =>
	db
		.update(quickLog)
		.set({ result: sql`jsonb_build_object('startedAt', now() - make_interval(secs => ${seconds}))` })
		.where(eq(quickLog.id, id));

beforeAll(async () => {
	await migrateTestDb();
	[{ id: userId }, { id: otherId }] = await db
		.insert(user)
		.values([{ name: 'Test' }, { name: 'Other' }])
		.returning({ id: user.id });
});

beforeEach(async () => {
	env.ANTHROPIC_API_KEY = 'test-key';
	claude.mockReset();
	vi.stubGlobal('fetch', claude);
	vi.spyOn(console, 'error').mockImplementation(() => {});
	await db.delete(meal);
	await db.delete(quickLog);
	await db.delete(workItems);
	await db.delete(rateLimit);
});

afterEach(async () => {
	await settle();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('a log with an API key', () => {
	it('is stored before Claude answers, then becomes meals, with no work item', async () => {
		let answer!: (response: Response) => void;
		claude.mockReturnValue(new Promise((resolve) => (answer = resolve)));
		const log = await create();
		expect(log).toMatchObject({ text: TEXT, date: DATE, status: 'pending', error: null });
		expect((await read()).status).toBe('pending');

		answer(meals(BURRITOS, EGGS));
		await settle();
		expect(await read()).toMatchObject({ id: log.id, status: 'done', error: null });
		const saved = await db.select().from(meal).where(eq(meal.quickLogId, log.id)).orderBy(meal.orderIndex);
		expect(saved.map((m) => [m.userId, m.date, m.description, m.calories, m.source])).toEqual([
			[userId, DATE, BURRITOS.description, 2000, 'agent'],
			[userId, DATE, EGGS.description, 156, 'agent']
		]);
		expect(await db.select().from(workItems)).toEqual([]);
	});

	it('sends the prompt with a schema the API accepts', async () => {
		claude.mockResolvedValue(meals(EGGS));
		await create();
		await settle();
		const [url, init] = claude.mock.calls[0];
		expect(url).toBe('https://api.anthropic.com/v1/messages');
		expect(new Headers(init.headers).get('authorization')).toBe('Bearer test-key');
		const body = JSON.parse(init.body as string);
		expect(body).toMatchObject({
			model: 'claude-sonnet-5-6',
			messages: [{ role: 'user', content: nutritionPrompt(TEXT, DATE) }],
			output_config: { format: { type: 'json_schema', schema: { required: ['meals'], additionalProperties: false } } }
		});
		const keys = new Set<string>();
		JSON.stringify(body.output_config.format.schema, (key, value) => (keys.add(key), value));
		for (const refused of ['minimum', 'maximum', 'maxItems']) expect(keys).not.toContain(refused);
	});

	it.each([
		['numbers past the limits', () => meals({ ...EGGS, calories: 9000 }), FAILURES.bad_answer],
		['JSON cut short', () => reply('{"meals": ['), FAILURES.bad_answer],
		['an answer that hit the token limit', () => reply(JSON.stringify({ meals: [EGGS] }), 'max_tokens'), FAILURES.bad_answer],
		['an answer that missed the schema', () => reply('', 'schema_enforcement_failed'), FAILURES.bad_answer],
		['a refusal', () => reply('No.', 'refusal'), FAILURES.bad_answer],
		['no credits', () => refusal(402, 'billing_error'), FAILURES.no_credits],
		['a spend cap', () => refusal(429, 'rate_limit_error', 'enforced_spend_limit_reached'), FAILURES.no_credits],
		['a bad key', () => refusal(401, 'authentication_error'), FAILURES.refused],
		['a rejected request', () => refusal(400, 'invalid_request_error'), FAILURES.refused],
		['a rate limit', () => refusal(429, 'rate_limit_error'), FAILURES.unavailable],
		['an overloaded API', () => refusal(529, 'overloaded_error'), FAILURES.unavailable]
	])('fails on %s, says why, and adds no meals', async (_, response, error) => {
		claude.mockImplementation(async () => response());
		await create();
		await settle();
		expect(await read()).toMatchObject({ status: 'failed', error });
		expect(await db.select().from(meal)).toEqual([]);
		expect(JSON.stringify(await db.select().from(quickLog))).not.toContain(RAW);
	});

	it('gives every kind of failure its own words', () => {
		expect(new Set(Object.values(FAILURES)).size).toBe(Object.keys(FAILURES).length);
	});

	it('tries once more after a timeout, then fails', async () => {
		claude.mockRejectedValue(new DOMException('The operation was aborted', 'AbortError'));
		await create();
		await settle();
		expect(claude).toHaveBeenCalledTimes(2);
		expect(await read()).toMatchObject({ status: 'failed', error: FAILURES.unavailable });
	});

	it('succeeds when the second try does', async () => {
		claude.mockResolvedValueOnce(refusal(529, 'overloaded_error')).mockResolvedValueOnce(meals(EGGS));
		await create();
		await settle();
		expect((await read()).status).toBe('done');
	});
});

describe('retrying a direct log', () => {
	it('starts a failed log over', async () => {
		claude.mockResolvedValueOnce(refusal(402, 'billing_error'));
		const { id } = await create();
		await settle();
		claude.mockResolvedValueOnce(meals(EGGS));
		expect(await retryQuickLog(userId, id)).toMatchObject({ id, status: 'pending', error: null });
		await settle();
		expect(await read()).toMatchObject({ id, status: 'done', error: null });
		expect(await db.select().from(meal)).toHaveLength(1);
		expect(await retryQuickLog(userId, id)).toBe('not_failed');
	});

	it("leaves another user's log alone", async () => {
		claude.mockImplementation(async () => refusal(402, 'billing_error'));
		const { id } = await create();
		await settle();
		expect(await retryQuickLog(otherId, id)).toBe('missing');
		expect(await listQuickLogs(otherId, DATE)).toEqual([]);
		expect((await read()).status).toBe('failed');
		expect(claude).toHaveBeenCalledTimes(1);
	});

	it('starts one attempt for a double tap', async () => {
		claude.mockResolvedValueOnce(refusal(402, 'billing_error'));
		const { id } = await create();
		await settle();
		claude.mockResolvedValue(meals(EGGS));
		const taps = await Promise.all([retryQuickLog(userId, id), retryQuickLog(userId, id)]);
		await settle();
		expect(taps.filter((tap) => tap === 'not_failed')).toHaveLength(1);
		expect(claude).toHaveBeenCalledTimes(2);
		expect(await db.select().from(rateLimit)).toMatchObject([{ count: 2 }]);
	});

	it('takes over a log the queue failed', async () => {
		env.ANTHROPIC_API_KEY = undefined;
		const { id } = await create();
		await db.update(quickLog).set({ status: 'failed', error: 'result is not JSON' }).where(eq(quickLog.id, id));
		env.ANTHROPIC_API_KEY = 'test-key';
		claude.mockResolvedValueOnce(refusal(402, 'billing_error')).mockResolvedValueOnce(meals(EGGS));
		await retryQuickLog(userId, id);
		await settle();
		expect(await read()).toMatchObject({ status: 'failed', error: FAILURES.no_credits });
		await retryQuickLog(userId, id);
		await settle();
		expect((await read()).status).toBe('done');
		expect(await db.select().from(workItems)).toHaveLength(1);
	});
});

describe('an attempt whose function died', () => {
	it('reads as pending for 2 minutes, then as failed, and can be retried', async () => {
		claude.mockResolvedValue(meals(EGGS));
		const { id } = await create();
		await settle();
		await db.delete(meal);
		const die = (seconds: number) =>
			db.update(quickLog).set({ status: 'pending' }).where(eq(quickLog.id, id)).then(() => startedAgo(id, seconds));

		await die(115);
		expect(await read()).toMatchObject({ status: 'pending', error: null });
		expect(await retryQuickLog(userId, id)).toBe('not_failed');

		await die(125);
		expect(await read()).toMatchObject({ status: 'failed', error: FAILURES.interrupted });
		claude.mockResolvedValue(meals(EGGS));
		expect(await retryQuickLog(userId, id)).toMatchObject({ status: 'pending' });
		expect((await read()).status).toBe('pending');
		await settle();
		expect((await read()).status).toBe('done');
	});

	describe('that comes back after a retry', () => {
		const answers: ((response: Response) => void)[] = [];
		const calls = (n: number) => vi.waitFor(() => expect(answers).toHaveLength(n));

		beforeEach(async () => {
			answers.length = 0;
			claude.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
			const { id } = await create();
			await calls(1);
			await startedAgo(id, 125);
			await retryQuickLog(userId, id);
			await calls(2);
		});

		it('adds the meals once when both succeed', async () => {
			for (const answer of answers) answer(meals(EGGS));
			await settle();
			expect((await read()).status).toBe('done');
			expect(await db.select().from(meal)).toHaveLength(1);
		});

		it('cannot fail the retry', async () => {
			answers[0](refusal(402, 'billing_error'));
			await background[0];
			expect((await read()).status).toBe('pending');
			answers[1](meals(EGGS));
			await settle();
			expect((await read()).status).toBe('done');
		});
	});
});

describe('the daily cap', () => {
	it('keeps the 41st log as failed without calling Claude, and counts retries', async () => {
		claude.mockImplementation(async () => refusal(402, 'billing_error'));
		const first = await create('log 1');
		await settle();
		await Promise.all(Array.from({ length: 38 }, (_, i) => create(`log ${i + 2}`)));
		await retryQuickLog(userId, first.id);
		await settle();
		expect(claude).toHaveBeenCalledTimes(40);

		const over = await create('one too many');
		expect(over).toMatchObject({ text: 'one too many', status: 'failed', error: FAILURES.daily_cap });
		expect(await retryQuickLog(userId, first.id)).toMatchObject({ status: 'failed', error: FAILURES.daily_cap });
		await settle();
		expect(claude).toHaveBeenCalledTimes(40);

		claude.mockImplementation(async () => meals(EGGS));
		await create(TEXT, otherId);
		await settle();
		expect((await read(otherId)).status).toBe('done');
	});

	it('starts again the next day', async () => {
		claude.mockImplementation(async () => meals(EGGS));
		await create();
		await db.update(rateLimit).set({ count: 40 });
		expect((await create()).status).toBe('failed');
		vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 86_400_000 });
		try {
			expect((await create()).status).toBe('pending');
		} finally {
			vi.useRealTimers();
		}
	});
});

it('queues for the PC as before when there is no key', async () => {
	env.ANTHROPIC_API_KEY = undefined;
	const log = await create();
	await settle();
	expect(log.status).toBe('pending');
	expect(claude).not.toHaveBeenCalled();
	expect(await db.select().from(workItems)).toMatchObject([{ kind: 'nutrition', status: 'pending', payload: { quickLogId: log.id } }]);
	await db.update(quickLog).set({ createdAt: sql`now() - interval '1 day'` });
	expect(await read()).toMatchObject({ status: 'pending', error: null });
	expect(await db.select().from(rateLimit)).toEqual([]);
});
