import { sql } from 'drizzle-orm';
import { db } from './db';
import {
	EMPTY_QUERY,
	queryExercises,
	type CatalogExercise,
	type ExerciseQuery
} from '$lib/exerciseQuery';

/**
 * The whole catalog with one user's history on each row: completed sessions in the last 365
 * days, the last date it was done, and whether it is starred. About 900 rows, read in one query.
 */
export async function loadCatalog(userId: string): Promise<CatalogExercise[]> {
	if (!db) throw new Error('DATABASE_URL not configured');
	const result = await db.execute(sql`
		select e.id, e.name, e.load_type as "loadType", e.equipment,
			e.primary_muscle as "primaryMuscle", e.secondary_muscles as "secondaryMuscles",
			e.force, e.mechanic,
			coalesce(a.aliases, '{}') as aliases,
			coalesce(u.used, 0)::int as "usedCount",
			u.last_used::text as "lastUsed",
			(s.exercise_id is not null) as starred
		from exercise e
		left join (
			select se.exercise_id,
				count(distinct ws.id) filter (where ws.date > current_date - 365) as used,
				max(ws.date) as last_used
			from session_exercise se
			join workout_session ws on ws.id = se.session_id
			where ws.user_id = ${userId} and ws.status = 'completed'
			group by se.exercise_id
		) u on u.exercise_id = e.id
		left join starred_exercise s on s.exercise_id = e.id and s.user_id = ${userId}
		left join (
			select a.exercise_id, array_agg(lower(a.alias) order by a.alias) as aliases
			from exercise_alias a
			join exercise x on x.id = a.exercise_id
			where lower(a.alias) <> lower(x.name)
			group by a.exercise_id
		) a on a.exercise_id = e.id
	`);
	return result.rows as CatalogExercise[];
}

/** Catalog search for agents and the API: filtered, ranked, and capped at `limit`. */
export async function findExercises(
	userId: string,
	query: ExerciseQuery,
	limit = 30
): Promise<CatalogExercise[]> {
	return queryExercises(await loadCatalog(userId), query).slice(0, limit);
}

/** Up to five catalog names close to each name that failed to resolve, for a 422's suggestions. */
export async function suggestExercises(
	userId: string,
	names: string[]
): Promise<{ name: string; suggestions: string[] }[]> {
	const catalog = names.length ? await loadCatalog(userId) : [];
	return names.map((name) => ({
		name,
		suggestions: queryExercises(catalog, { ...EMPTY_QUERY, q: name })
			.slice(0, 5)
			.map((e) => e.name)
	}));
}
