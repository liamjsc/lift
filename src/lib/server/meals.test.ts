import { describe, expect, it } from 'vitest';
import {
	buildNutritionOverview,
	NUTRITION_TARGETS,
	totalsFor,
	validateMealInput,
	type Meal,
	type MealDay
} from '$lib/server/meals';

const meal = (m: Partial<Meal> & Pick<Meal, 'description'>): Meal => ({
	id: crypto.randomUUID(),
	date: '2026-09-11',
	slot: 'meal',
	calories: null,
	proteinG: null,
	carbsG: null,
	fatG: null,
	items: null,
	notes: null,
	source: 'agent',
	...m
});

describe('totalsFor', () => {
	it('sums a real day of meals', () => {
		const day = [
			meal({ description: 'two large beef & bean burritos', calories: 1710, proteinG: 98, carbsG: 124, fatG: 93 }),
			meal({ description: 'a bbq chicken sandwich', calories: 560, proteinG: 38, carbsG: 56, fatG: 19 }),
			meal({ description: 'an avocado bagel with 2 eggs', calories: 545, proteinG: 24, carbsG: 62, fatG: 23 })
		];
		expect(totalsFor(day)).toEqual({
			calories: 2815,
			proteinG: 160,
			carbsG: 242,
			fatG: 135,
			meals: 3,
			partial: false
		});
	});

	it('keeps gram totals to one decimal', () => {
		const t = totalsFor([
			meal({ description: 'a', proteinG: 33.3, carbsG: 0.1, fatG: 0.7 }),
			meal({ description: 'b', proteinG: 33.3, carbsG: 0.2, fatG: 0.1 }),
			meal({ description: 'c', proteinG: 33.3 })
		]);
		expect(t).toMatchObject({ proteinG: 99.9, carbsG: 0.3, fatG: 0.8 });
	});

	it('flags the day as partial when a meal has no estimate', () => {
		const t = totalsFor([
			meal({ description: 'Banana bread', calories: 420, proteinG: 6 }),
			meal({ description: 'something at the party' })
		]);
		expect(t).toMatchObject({ calories: 420, proteinG: 6, meals: 2, partial: true });
	});

	it('is zero for an empty day', () => {
		expect(totalsFor([])).toEqual({
			calories: 0,
			proteinG: 0,
			carbsG: 0,
			fatG: 0,
			meals: 0,
			partial: false
		});
	});
});

describe('validateMealInput', () => {
	it('reads snake_case and string macros an agent might send', () => {
		const v = validateMealInput({
			description: 'Bbq chicken, potatoes',
			calories: '780',
			protein_g: '58.0',
			carbs_g: 62,
			fat_g: 30
		});
		expect('input' in v && v.input).toMatchObject({
			calories: 780,
			proteinG: 58,
			carbsG: 62,
			fatG: 30
		});
	});

	it('rounds calories to whole numbers and grams to tenths', () => {
		const v = validateMealInput({ description: 'x', calories: 619.6, proteinG: 33.96 });
		expect('input' in v && v.input).toMatchObject({ calories: 620, proteinG: 34 });
	});

	it.each([
		{ description: 'x', proteinG: 'lots' },
		{ description: 'x', calories: -50 },
		{ description: '   ', calories: 400 }
	])('rejects %j rather than logging a wrong total', (body) => {
		expect(validateMealInput(body)).toHaveProperty('problems');
	});
});

describe('buildNutritionOverview', () => {
	const day = (date: string, ...macros: Partial<Meal>[]): MealDay => {
		const meals = macros.map((m) => meal({ description: 'x', date, ...m }));
		return { date, meals, totals: totalsFor(meals) };
	};
	const SUNDAY = '2026-12-13'; // its week runs Mon Dec 7 to Sun Dec 13

	it('shows an empty range as unlogged days and empty weeks', () => {
		const o = buildNutritionOverview([], SUNDAY, NUTRITION_TARGETS);
		const empty = { loggedDays: 0, hitDays: 0, avgProteinG: null, avgCalories: null };
		expect(o.days).toHaveLength(14);
		expect(o.days[0]).toEqual({ date: '2026-11-30', totals: null });
		expect(o.days[13]).toEqual({ date: SUNDAY, totals: null });
		expect(o.window).toEqual(empty);
		expect(o.weeks).toEqual([
			{ monday: '2026-12-07', ...empty },
			{ monday: '2026-11-30', ...empty },
			{ monday: '2026-11-23', ...empty },
			{ monday: '2026-11-16', ...empty }
		]);
	});

	it('fills every one of the last 14 days, oldest first, around the logged ones', () => {
		const o = buildNutritionOverview(
			[day('2026-12-12', { proteinG: 170 }), day('2026-12-01', { proteinG: 90 }), day('2026-11-20', { proteinG: 200 })],
			SUNDAY,
			NUTRITION_TARGETS
		);
		expect(o.days.map((d) => d.date)).toEqual([
			'2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06',
			'2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'
		]);
		expect(o.days.filter((d) => d.totals).map((d) => [d.date, d.totals!.proteinG])).toEqual([
			['2026-12-01', 90],
			['2026-12-12', 170]
		]);
		expect(o.window).toMatchObject({ loggedDays: 2, hitDays: 1, avgProteinG: 130 });
	});

	it('groups weeks Monday to Sunday across a month boundary', () => {
		const wednesday = '2026-12-02';
		const o = buildNutritionOverview(
			[
				day('2026-12-02', { proteinG: 160 }),
				day('2026-11-30', { proteinG: 100 }),
				day('2026-11-29', { proteinG: 180 }),
				day('2026-11-23', { proteinG: 150 })
			],
			wednesday,
			NUTRITION_TARGETS
		);
		expect(o.weeks.map((w) => [w.monday, w.loggedDays, w.hitDays])).toEqual([
			['2026-11-30', 2, 1],
			['2026-11-23', 2, 1],
			['2026-11-16', 0, 0],
			['2026-11-09', 0, 0]
		]);
	});

	it('averages over logged days only', () => {
		const o = buildNutritionOverview(
			[
				day('2026-12-08', { proteinG: 150, calories: 2400 }),
				day('2026-12-10', { proteinG: 100, calories: 1800 }, { proteinG: 65.5, calories: 1001 })
			],
			SUNDAY,
			NUTRITION_TARGETS
		);
		expect(o.weeks[0]).toEqual({
			monday: '2026-12-07',
			loggedDays: 2,
			hitDays: 1,
			avgProteinG: 157.8,
			avgCalories: 2601
		});
	});

	it('counts a day whose meals have no estimate as logged at zero', () => {
		const o = buildNutritionOverview(
			[day('2026-12-08', { proteinG: 150, calories: 2400 }), day('2026-12-09', {})],
			SUNDAY,
			NUTRITION_TARGETS
		);
		expect(o.days.find((d) => d.date === '2026-12-09')!.totals).toMatchObject({ proteinG: 0, partial: true });
		expect(o.weeks[0]).toMatchObject({ loggedDays: 2, avgProteinG: 75, avgCalories: 1200 });
	});

	it('counts a hit at exactly the protein minimum and a miss just under it', () => {
		const o = buildNutritionOverview(
			[day('2026-12-11', { proteinG: 160 }), day('2026-12-12', { proteinG: 159.9 }), day(SUNDAY, { proteinG: 100 }, { proteinG: 60 })],
			SUNDAY,
			NUTRITION_TARGETS
		);
		expect(o.weeks[0].hitDays).toBe(2);
		expect(o.window.hitDays).toBe(2);
	});
});
