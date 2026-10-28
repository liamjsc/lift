import { describe, expect, it } from 'vitest';
import { est1RM } from '$lib/server/history';

describe('est1RM', () => {
	it('applies Brzycki, w × 36 / (37 − reps), rounded', () => {
		expect(est1RM(185, 5)).toBe(208);
		expect(est1RM(135, 6)).toBe(157);
	});

	it('is the lifted weight for a single', () => {
		expect(est1RM(165, 1)).toBe(165);
	});

	it('caps reps at 12, where the formula stops holding', () => {
		expect(est1RM(100, 12)).toBe(144);
		expect(est1RM(100, 15)).toBe(144);
	});

	it.each([
		[null, 5],
		[185, null],
		[0, 5],
		[185, 0]
	])('has no estimate for weight %j × reps %j', (weight, reps) => {
		expect(est1RM(weight, reps)).toBeNull();
	});
});
