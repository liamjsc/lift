import { describe, expect, it } from 'vitest';
import { setsVsTarget, type WeekGroupSets } from '$lib/server/dashboard';
import type { MuscleGroup } from '$lib/muscles';
import { freeformSetsByWeek } from '$lib/server/freeform';

// Three real weeks of logged sets and the user's real targets. 2026-08-10 also has a freeform
// Back + Arms day on top of what was logged.
const logged: WeekGroupSets[] = [
	{ wk: '2026-08-03', grp: 'Arms', sets: 7 },
	{ wk: '2026-08-03', grp: 'Back', sets: 10 },
	{ wk: '2026-08-03', grp: 'Chest', sets: 4 },
	{ wk: '2026-08-03', grp: 'Shoulders', sets: 11 },
	{ wk: '2026-08-10', grp: 'Arms', sets: 9 },
	{ wk: '2026-08-10', grp: 'Back', sets: 3 },
	{ wk: '2026-08-10', grp: 'Chest', sets: 6 },
	{ wk: '2026-08-10', grp: 'Legs', sets: 10 },
	{ wk: '2026-08-10', grp: 'Shoulders', sets: 6 },
	{ wk: '2026-08-17', grp: 'Arms', sets: 7 },
	{ wk: '2026-08-17', grp: 'Back', sets: 11 },
	{ wk: '2026-08-17', grp: 'Legs', sets: 10 },
	{ wk: '2026-08-17', grp: 'Shoulders', sets: 6 }
];
const freeform = freeformSetsByWeek([
	{ wk: '2026-08-10', grp: 'Back' },
	{ wk: '2026-08-10', grp: 'Arms' }
]);
const goals: Record<MuscleGroup, number> = {
	Chest: 7,
	Back: 8,
	Shoulders: 6,
	Arms: 6,
	Legs: 10,
	Core: 18
};

const by = <T extends { group: MuscleGroup }>(list: T[]) =>
	Object.fromEntries(list.map((x) => [x.group, x]));

describe('setsVsTarget rings', () => {
	const { rings, totalSets } = setsVsTarget(['2026-08-03', '2026-08-10'], logged, freeform, goals);
	const ring = by(rings);

	it('scores the current week, with freeform sets folded in', () => {
		expect(ring.Back).toEqual({ group: 'Back', sets: 6, target: 8, pct: 0.75 });
		expect(ring.Chest.sets).toBe(6);
		expect(ring.Chest.pct).toBeCloseTo(6 / 7);
	});

	it('fills the ring at target and stops there', () => {
		expect(ring.Legs.pct).toBe(1);
		expect(ring.Arms).toEqual({ group: 'Arms', sets: 12, target: 6, pct: 1 });
	});

	it('shows an empty ring for an untrained group', () => {
		expect(ring.Core).toEqual({ group: 'Core', sets: 0, target: 18, pct: 0 });
	});

	it('totals the week’s sets across groups', () => {
		expect(totalSets).toBe(40);
	});

	it('lists all six groups in Big-6 order', () => {
		expect(rings.map((r) => r.group)).toEqual(['Chest', 'Back', 'Shoulders', 'Arms', 'Legs', 'Core']);
	});
});

describe('setsVsTarget series', () => {
	const weeks = ['2026-08-03', '2026-08-10', '2026-08-17'];
	const series = by(setsVsTarget(weeks, logged, freeform, goals).series);

	it('aligns weekly sets to the weeks, zero where nothing was logged', () => {
		expect(series.Back.sets).toEqual([10, 6, 11]);
		expect(series.Legs.sets).toEqual([0, 10, 10]);
		expect(series.Core.sets).toEqual([0, 0, 0]);
	});

	it('counts hit weeks over closed weeks only', () => {
		expect(series.Back).toMatchObject({ weeksHit: 1, weeksCounted: 2 });
		expect(series.Arms).toMatchObject({ weeksHit: 2, weeksCounted: 2 });
		expect(series.Legs).toMatchObject({ weeksHit: 1, weeksCounted: 2 });
		expect(series.Chest).toMatchObject({ weeksHit: 0, weeksCounted: 2 });
	});

	it('carries the current target for the chart’s line', () => {
		expect(series.Core.target).toBe(18);
	});
});
