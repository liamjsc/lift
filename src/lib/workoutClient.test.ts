import { describe, expect, it } from 'vitest';
import { displayWeight, formatPrev } from '$lib/workoutClient';

describe('displayWeight', () => {
	it('drops the numeric column’s trailing zeros', () => {
		expect(displayWeight('185.00')).toBe('185');
		expect(displayWeight('92.50')).toBe('92.5');
	});

	it('is blank for bodyweight', () => {
		expect(displayWeight(null)).toBe('');
	});
});

describe('formatPrev', () => {
	it('shows weight × reps', () => {
		expect(formatPrev({ weight: '185.00', reps: 5 })).toBe('185 × 5');
	});

	it('shows reps alone for bodyweight', () => {
		expect(formatPrev({ weight: null, reps: 8 })).toBe('8 reps');
	});

	it('shows a dash with no previous set', () => {
		expect(formatPrev(undefined)).toBe('—');
	});
});
