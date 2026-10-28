import { describe, expect, it } from 'vitest';
import {
	freeformSetsByWeek,
	freeformTitle,
	resolveMuscleGroup,
	validateFreeformInput
} from '$lib/server/freeform';

describe('resolveMuscleGroup', () => {
	it.each([
		['biceps', 'Arms'],
		['triceps', 'Arms'],
		['lats', 'Back'],
		['Upper  Back', 'Back'],
		['traps', 'Back'],
		['quads', 'Legs'],
		['glutes', 'Legs'],
		['abs', 'Core'],
		['delts', 'Shoulders'],
		['CHEST', 'Chest']
	])('maps "%s" to %s', (word, group) => {
		expect(resolveMuscleGroup(word)).toBe(group);
	});

	it.each(['cardio', '', '   '])('does not guess at %j', (word) => {
		expect(resolveMuscleGroup(word)).toBeNull();
	});
});

describe('validateFreeformInput', () => {
	it('takes the user’s words and defaults intensity to medium', () => {
		const v = validateFreeformInput({
			muscleGroups: ['biceps', 'upper back'],
			date: '2026-08-14',
			notes: 'pull-ups, EZ-bar curls, chin-ups'
		});
		expect(v).toEqual({
			input: {
				muscleGroups: ['Arms', 'Back'],
				intensity: 'medium',
				date: '2026-08-14',
				title: null,
				notes: 'pull-ups, EZ-bar curls, chin-ups'
			}
		});
	});

	it('counts a group once however many words name it', () => {
		const v = validateFreeformInput({ muscleGroups: 'biceps, triceps, arms' });
		expect('input' in v && v.input.muscleGroups).toEqual(['Arms']);
	});

	it('accepts a stated intensity in any case', () => {
		const v = validateFreeformInput({ muscleGroups: ['legs'], intensity: 'HEAVY' });
		expect('input' in v && v.input.intensity).toBe('heavy');
	});

	it.each([
		{ muscleGroups: ['cardio'] },
		{ muscleGroups: [] },
		{ muscleGroups: ['back'], intensity: 'extreme' },
		{ muscleGroups: ['back'], date: '8/14/2026' }
	])('rejects %j rather than dropping or guessing', (body) => {
		expect(validateFreeformInput(body)).toHaveProperty('problems');
	});
});

describe('freeformTitle', () => {
	it('names the groups and the effort', () => {
		expect(
			freeformTitle({ muscleGroups: ['Back', 'Arms'], intensity: 'medium' })
		).toBe('Back + Arms — medium');
	});
});

describe('freeformSetsByWeek', () => {
	it('counts a flat 3 sets per group per session', () => {
		const byWeek = freeformSetsByWeek([
			{ wk: '2026-08-10', grp: 'Back' },
			{ wk: '2026-08-10', grp: 'Arms' }
		]);
		expect(Object.fromEntries(byWeek.get('2026-08-10')!)).toEqual({ Back: 3, Arms: 3 });
	});

	it('adds up two freeform days in one week', () => {
		const byWeek = freeformSetsByWeek([
			{ wk: '2026-08-10', grp: 'Back' },
			{ wk: '2026-08-10', grp: 'Back' },
			{ wk: '2026-08-17', grp: 'Back' }
		]);
		expect(byWeek.get('2026-08-10')!.get('Back')).toBe(6);
		expect(byWeek.get('2026-08-17')!.get('Back')).toBe(3);
	});

	it('ignores anything outside the Big-6', () => {
		expect(freeformSetsByWeek([{ wk: '2026-08-10', grp: 'Cardio' }]).size).toBe(0);
	});
});
