import type { NutritionMeal } from './quickLog';

/** Liam's example log from the plan, answered the way Claude would. */
export const TEXT = 'large burrito x2, 2 eggs breakfast';
export const DATE = '2026-12-15';

export const BURRITOS: NutritionMeal = {
	slot: null,
	description: 'large burrito x2',
	calories: 2000,
	proteinG: 90,
	carbsG: 220,
	fatG: 80,
	items: [{ name: 'large burrito', qty: '2', calories: 2000, proteinG: 90, carbsG: 220, fatG: 80 }]
};

export const EGGS: NutritionMeal = {
	slot: 'breakfast',
	description: '2 eggs breakfast',
	calories: 156,
	proteinG: 12.6,
	carbsG: 1.2,
	fatG: 10.6,
	items: [{ name: 'egg', qty: '2', calories: 156, proteinG: 12.6, carbsG: 1.2, fatG: 10.6 }]
};

export const answer = (meals: unknown[] = [BURRITOS, EGGS]) => ({
	result: { meals },
	usage: { input_tokens: 10, output_tokens: 20 },
	runner: 'test'
});
