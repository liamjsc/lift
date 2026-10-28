import { describe, expect, it } from 'vitest';
import { totalsFor, validateMealInput, type Meal } from '$lib/server/meals';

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
