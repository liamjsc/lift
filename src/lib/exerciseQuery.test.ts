import { describe, expect, it } from 'vitest';
import {
	EMPTY_QUERY,
	parseExerciseQuery,
	queryExercises,
	type CatalogExercise,
	type ExerciseQuery
} from './exerciseQuery';

// Liam's catalog rows on 2026-12-15 (tags after the 0014 backfill, his real usage and stars).
const rows: CatalogExercise[] = [
	{ name: 'Pull-up', primaryMuscle: 'lats', secondaryMuscles: ['middle back', 'biceps'], force: 'pull', aliases: ['false grip pull-ups', 'pull-ups', 'pullup'], usedCount: 23, lastUsed: '2026-12-11', starred: true },
	{ name: 'Chin-up', primaryMuscle: 'lats', secondaryMuscles: ['middle back', 'biceps'], force: 'pull', aliases: ['chin-ups', 'chinup'], usedCount: 8, lastUsed: '2026-12-08', starred: false },
	{ name: 'Barbell row', primaryMuscle: 'middle back', secondaryMuscles: ['lats', 'biceps', 'shoulders'], force: 'pull', aliases: ['barbell rows', 'bent-over row', 'pendlay row'], usedCount: 12, lastUsed: '2026-07-07', starred: false },
	{ name: 'T-Bar Row with Handle', primaryMuscle: 'middle back', secondaryMuscles: ['biceps', 'lats'], force: 'pull', aliases: [], usedCount: 4, lastUsed: '2026-09-21', starred: false },
	{ name: 'One-Arm Dumbbell Row', primaryMuscle: 'middle back', secondaryMuscles: ['biceps', 'lats', 'shoulders'], force: 'pull', aliases: [], usedCount: 1, lastUsed: '2026-12-11', starred: false },
	{ name: 'Barbell Deadlift', primaryMuscle: 'lower back', secondaryMuscles: ['calves', 'forearms', 'glutes', 'hamstrings', 'lats', 'middle back', 'quadriceps', 'traps'], force: 'pull', aliases: [], usedCount: 1, lastUsed: '2026-10-20', starred: false },
	{ name: 'Romanian deadlift', primaryMuscle: 'hamstrings', secondaryMuscles: ['glutes', 'lower back'], force: 'pull', aliases: ['rdl', 'romanian deadlifts'], usedCount: 15, lastUsed: '2026-08-19', starred: false },
	{ name: 'Bench press', primaryMuscle: 'chest', secondaryMuscles: ['shoulders', 'triceps'], force: 'push', aliases: ['bench', 'flat bench'], usedCount: 28, lastUsed: '2026-12-08', starred: true },
	{ name: 'Back squat', primaryMuscle: 'quadriceps', secondaryMuscles: ['glutes', 'hamstrings'], force: 'push', aliases: ['squat'], usedCount: 25, lastUsed: '2026-10-27', starred: true },
	{ name: 'Face pull', primaryMuscle: 'shoulders', secondaryMuscles: ['middle back', 'traps'], force: 'pull', aliases: ['face pulls'], usedCount: 1, lastUsed: '2026-02-08', starred: false },
	{ name: 'Barbell Shrug', primaryMuscle: 'traps', secondaryMuscles: [], force: 'pull', aliases: [], usedCount: 0, lastUsed: null, starred: false },
	{ name: 'Wide-Grip Lat Pulldown', primaryMuscle: 'lats', secondaryMuscles: ['biceps', 'middle back', 'shoulders'], force: 'pull', aliases: [], usedCount: 0, lastUsed: null, starred: false },
	{ name: 'Lateral raise', primaryMuscle: 'shoulders', secondaryMuscles: [], force: 'push', aliases: ['lat raises', 'side raise'], usedCount: 14, lastUsed: '2026-12-11', starred: false },
	{ name: 'Overhead press', primaryMuscle: 'shoulders', secondaryMuscles: ['triceps'], force: 'push', aliases: ['military press', 'ohp'], usedCount: 16, lastUsed: '2026-08-05', starred: false },
	{ name: 'Rowing, Stationary', primaryMuscle: 'quadriceps', secondaryMuscles: ['biceps', 'calves', 'glutes', 'hamstrings', 'lower back', 'middle back'], force: 'pull', aliases: [], usedCount: 0, lastUsed: null, starred: false }
].map((r) => ({ ...r, id: r.name, loadType: 'other', equipment: null, mechanic: null }) as CatalogExercise);

function names(input: Parameters<typeof parseExerciseQuery>[0], from = rows): string[] {
	const parsed = parseExerciseQuery(input);
	if ('problems' in parsed) throw new Error(parsed.problems.join('; '));
	return queryExercises(from, parsed.query).map((e) => e.name);
}

describe('queryExercises', () => {
	it('puts Pull-up first for Back + pull by use, primary muscles before secondary', () => {
		expect(names({ group: 'Back', force: 'pull', sort: 'used' })).toEqual([
			'Pull-up',
			'Barbell row',
			'Chin-up',
			'T-Bar Row with Handle',
			'Barbell Deadlift',
			'One-Arm Dumbbell Row',
			'Barbell Shrug',
			'Wide-Grip Lat Pulldown',
			'Romanian deadlift',
			'Face pull',
			'Rowing, Stationary'
		]);
	});

	it('narrows a group to the picked muscles, matching secondary ones after primary', () => {
		expect(names({ group: 'Back', muscle: 'traps', sort: 'used' })).toEqual([
			'Barbell Shrug',
			'Barbell Deadlift',
			'Face pull'
		]);
	});

	it('filters by force alone', () => {
		expect(names({ force: 'push', sort: 'used' })).toEqual([
			'Bench press',
			'Back squat',
			'Overhead press',
			'Lateral raise'
		]);
	});

	it('leads the unfiltered used list with the most-done exercises, then starred, then A to Z', () => {
		const starredUnused = rows.map((r) => (r.name === 'Wide-Grip Lat Pulldown' ? { ...r, starred: true } : r));
		const list = names({ sort: 'used' }, starredUnused);
		expect(list.slice(0, 4)).toEqual(['Bench press', 'Back squat', 'Pull-up', 'Overhead press']);
		expect(list.slice(-4)).toEqual([
			'One-Arm Dumbbell Row',
			'Wide-Grip Lat Pulldown',
			'Barbell Shrug',
			'Rowing, Stationary'
		]);
	});

	it('breaks a usage tie with the starred exercise', () => {
		const starred = rows.map((r) => (r.name === 'One-Arm Dumbbell Row' ? { ...r, starred: true } : r));
		const list = names({ group: 'Back', sort: 'used' }, starred);
		expect(list.indexOf('One-Arm Dumbbell Row')).toBeLessThan(list.indexOf('Barbell Deadlift'));
	});

	it('ranks name matches by use when sorting by use, and prefix then length by name', () => {
		expect(names({ q: 'row', sort: 'used' }).slice(0, 4)).toEqual([
			'Barbell row',
			'T-Bar Row with Handle',
			'One-Arm Dumbbell Row',
			'Rowing, Stationary'
		]);
		expect(names({ q: 'row' }).slice(0, 4)).toEqual([
			'Rowing, Stationary',
			'Barbell row',
			'One-Arm Dumbbell Row',
			'T-Bar Row with Handle'
		]);
	});

	it('matches aliases', () => {
		expect(names({ q: 'OHP' })).toEqual(['Overhead press']);
	});

	it('treats a muscle word as a search, primary muscles first, after any name match', () => {
		expect(names({ q: 'rhomboids', sort: 'used' })).toEqual([
			'Barbell row',
			'T-Bar Row with Handle',
			'One-Arm Dumbbell Row',
			'Pull-up',
			'Chin-up',
			'Barbell Deadlift',
			'Face pull',
			'Rowing, Stationary',
			'Wide-Grip Lat Pulldown'
		]);
		expect(names({ q: 'lat', sort: 'used' }).slice(0, 4)).toEqual([
			'Lateral raise',
			'Wide-Grip Lat Pulldown',
			'Pull-up',
			'Chin-up'
		]);
	});

	it('matches typed words against the starts of words, not inside them', () => {
		expect(names({ q: 'lat pull' })).toEqual(['Wide-Grip Lat Pulldown']);
		expect(names({ q: 't-bar' })).toEqual(['T-Bar Row with Handle']);
		expect(names({ q: 'ench' })).toEqual([]);
	});

	it('composes a query with filters', () => {
		expect(names({ q: 'row', group: 'Back', force: 'pull', sort: 'used' })).toEqual([
			'Barbell row',
			'T-Bar Row with Handle',
			'One-Arm Dumbbell Row',
			'Rowing, Stationary'
		]);
	});
});

describe('parseExerciseQuery', () => {
	const query = (input: Parameters<typeof parseExerciseQuery>[0]): ExerciseQuery => {
		const parsed = parseExerciseQuery(input);
		if ('problems' in parsed) throw new Error(parsed.problems.join('; '));
		return parsed.query;
	};

	it('defaults to the whole catalog by name', () => {
		expect(query({})).toEqual(EMPTY_QUERY);
	});

	it('takes a group in any case, and muscles by name, label, or synonym', () => {
		expect(query({ group: 'back' }).muscles).toEqual(['lats', 'middle back', 'traps', 'lower back', 'neck']);
		expect(query({ group: 'Back', muscle: ['lats', 'traps'] }).muscles).toEqual(['lats', 'traps']);
		expect(query({ muscle: 'upper back' }).muscles).toEqual(['middle back', 'traps']);
		expect(query({ muscle: 'lats, Mid back (rhomboids)' }).muscles).toEqual(['lats', 'middle back']);
	});

	it('refuses what it does not know', () => {
		expect(parseExerciseQuery({ group: 'Glutes' })).toEqual({
			problems: ['group "Glutes" must be one of: Chest, Back, Shoulders, Arms, Legs, Core']
		});
		expect(parseExerciseQuery({ group: 'Chest', muscle: 'lats' })).toEqual({
			problems: ['muscle "lats" is not part of Chest']
		});
		expect(parseExerciseQuery({ muscle: 'spleen', force: 'twist', sort: 'popular' })).toEqual({
			problems: [
				'muscle "spleen" is not a muscle we know',
				'force "twist" must be one of: push, pull, static',
				'sort "popular" must be "used" or "name"'
			]
		});
	});
});
