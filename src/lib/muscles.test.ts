import { describe, expect, it } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { BIG6_CASE } from '$lib/server/dashboard';
import { BIG6, GROUP_MUSCLES, MUSCLES, groupOf, musclesForTerm } from './muscles';

/** muscle → group as dashboard.ts's BIG6_CASE counts sets. */
function sqlMapping(): Map<string, string> {
	const text = new PgDialect().sqlToQuery(BIG6_CASE).sql;
	const map = new Map<string, string>();
	for (const [, eq, list, group] of text.matchAll(
		/when lower\(e\.primary_muscle\) (?:= '([^']+)'|in \(([^)]+)\)) then '(\w+)'/g
	)) {
		const muscles = eq ? [eq] : list.split(',').map((m) => m.trim().replace(/^'|'$/g, ''));
		for (const m of muscles) map.set(m, group);
	}
	return map;
}

describe('muscle taxonomy', () => {
	it('agrees with the dashboard set-counting SQL on every muscle', () => {
		const sql = sqlMapping();
		expect(sql.size).toBe(17);
		expect([...sql.keys()].sort()).toEqual([...MUSCLES].sort());
		for (const [muscle, group] of sql) expect(groupOf(muscle)).toBe(group);
	});

	it('gives each muscle exactly one group', () => {
		expect(new Set(MUSCLES).size).toBe(MUSCLES.length);
		expect(Object.keys(GROUP_MUSCLES)).toEqual([...BIG6]);
	});

	it('leaves anything outside the 17 ungrouped', () => {
		expect(groupOf('cardio')).toBeNull();
		expect(groupOf(null)).toBeNull();
	});

	it.each([
		['back', ['lats', 'middle back', 'traps', 'lower back', 'neck']],
		['Upper back', ['middle back', 'traps']],
		['rhomboids', ['middle back']],
		['trapezius', ['traps']],
		['Mid back (rhomboids)', ['middle back']],
		['  delts ', ['shoulders']],
		['quads', ['quadriceps']],
		['glutes', ['glutes']],
		['abs', ['abdominals']]
	])('resolves "%s"', (term, muscles) => {
		expect(musclesForTerm(term)).toEqual(muscles);
	});

	it('names nothing for words that are not muscles', () => {
		expect(musclesForTerm('row')).toBeNull();
		expect(musclesForTerm('')).toBeNull();
	});
});
