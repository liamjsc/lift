import { describe, expect, it } from 'vitest';
import { planFillDown, type FillDownSet } from '$lib/fillDown';

const done = '2026-10-27T17:05:00.000Z';
const squat = (): FillDownSet[] => [
	{ id: 's1', weight: '185.00', reps: 5, completedAt: done },
	{ id: 's2', weight: '185.00', reps: 6, completedAt: null },
	{ id: 's3', weight: '185.00', reps: 6, completedAt: null },
	{ id: 's4', weight: '185.00', reps: 6, completedAt: done },
	{ id: 's5', weight: '190', reps: 6, completedAt: null }
];

describe('planFillDown', () => {
	it('carries a new weight to later sets not yet logged', () => {
		expect(planFillDown(squat(), 1, { weight: '190' })).toEqual([
			{ id: 's3', patch: { weight: '190' } }
		]);
	});

	it('never touches earlier sets or completed sets', () => {
		const ids = planFillDown(squat(), 1, { reps: 8 }).map((u) => u.id);
		expect(ids).toEqual(['s3', 's5']);
	});

	it('changes only the field that was edited', () => {
		expect(planFillDown(squat(), 1, { reps: 8 })).toEqual([
			{ id: 's3', patch: { reps: 8 } },
			{ id: 's5', patch: { reps: 8 } }
		]);
	});

	it('carries a cleared weight as bodyweight', () => {
		expect(planFillDown(squat(), 1, { weight: null })).toEqual([
			{ id: 's3', patch: { weight: null } },
			{ id: 's5', patch: { weight: null } }
		]);
	});

	it('has nothing to do from the last set', () => {
		expect(planFillDown(squat(), 4, { weight: '200' })).toEqual([]);
	});
});
