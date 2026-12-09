import { describe, expect, it } from 'vitest';
import {
	IMPORT_MAX_SETS,
	IMPORT_MAX_WORKOUTS,
	validateImportSpec,
	validateUpcomingSpec
} from '$lib/server/workout';

describe('validateUpcomingSpec', () => {
	it('accepts the llms.txt example as-is', () => {
		const v = validateUpcomingSpec({
			title: 'Push day',
			date: '2026-07-01',
			replace: true,
			exercises: [
				{ name: 'Bench press', sets: [{ weight: 135, reps: 8 }, { weight: 135, reps: 8 }] },
				{ name: 'Overhead press', sets: [{ weight: 95, reps: 5 }] },
				{ name: 'Pull-up', sets: [{ reps: 8 }, { reps: 6 }] }
			]
		});
		expect(v).toEqual({
			spec: {
				title: 'Push day',
				date: '2026-07-01',
				replace: true,
				exercises: [
					{ name: 'Bench press', exerciseId: undefined, sets: [{ weight: 135, reps: 8 }, { weight: 135, reps: 8 }] },
					{ name: 'Overhead press', exerciseId: undefined, sets: [{ weight: 95, reps: 5 }] },
					{
						name: 'Pull-up',
						exerciseId: undefined,
						sets: [
							{ weight: undefined, reps: 8 },
							{ weight: undefined, reps: 6 }
						]
					}
				]
			}
		});
	});

	it('reads numeric strings as pounds and reps', () => {
		const v = validateUpcomingSpec({
			exercises: [{ name: 'Back squat', sets: [{ weight: '185.00', reps: '5' }] }]
		});
		expect('spec' in v && v.spec.exercises[0].sets).toEqual([{ weight: 185, reps: 5 }]);
	});

	it('treats replace as off unless it is literally true', () => {
		const v = validateUpcomingSpec({ replace: 'yes', exercises: [{ name: 'Dip', sets: [] }] });
		expect('spec' in v && v.spec.replace).toBe(false);
	});

	it.each([
		['a kilogram unit', { unit: 'kg', exercises: [{ name: 'Bench press', sets: [{ weight: 60, reps: 8 }] }] }],
		['misnamed set fields', { exercises: [{ name: 'Bench press', sets: [{ lbs: 135, rep: 8 }] }] }],
		['fractional reps', { exercises: [{ name: 'Bench press', sets: [{ weight: 135, reps: 8.5 }] }] }],
		['a non-numeric weight', { exercises: [{ name: 'Bench press', sets: [{ weight: 'heavy', reps: 8 }] }] }],
		['no exercises', { exercises: [] }],
		['an exercise with no name', { exercises: [{ sets: [{ weight: 135, reps: 8 }] }] }],
		['a non-ISO date', { date: '7/1/2026', exercises: [{ name: 'Bench press', sets: [] }] }]
	])('rejects %s instead of guessing', (_label, body) => {
		expect(validateUpcomingSpec(body)).toHaveProperty('problems');
	});
});

describe('validateImportSpec limits', () => {
	const workout = (sets: number) => ({
		date: '2026-08-10',
		exercises: [{ name: 'Bench Press', sets: Array.from({ length: sets }, () => ({ weight: 135, reps: 8 })) }]
	});

	it('accepts a full batch at the caps', () => {
		const batch = Array.from({ length: IMPORT_MAX_WORKOUTS }, () => workout(IMPORT_MAX_SETS / IMPORT_MAX_WORKOUTS));
		expect('spec' in validateImportSpec({ workouts: batch })).toBe(true);
	});

	it('refuses more workouts than the cap without validating each one', () => {
		const r = validateImportSpec({ workouts: Array.from({ length: IMPORT_MAX_WORKOUTS + 1 }, () => ({})) });
		expect(r).toEqual({ problems: [expect.stringMatching(/capped at 500/)] });
	});

	it('refuses more sets than the cap', () => {
		const r = validateImportSpec({ workouts: [workout(IMPORT_MAX_SETS + 1)] });
		expect('problems' in r && r.problems.join()).toMatch(/capped at 10000 sets/);
	});
});
