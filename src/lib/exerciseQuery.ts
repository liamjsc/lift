import { BIG6, GROUP_MUSCLES, musclesForTerm, type Muscle } from './muscles';

/**
 * Filtering and ranking the exercise catalog, shared by `GET /api/exercises`, the MCP
 * `search_exercises` tool, and the exercise picker (which loads the catalog once and filters on
 * the phone, so chips answer without a network round trip).
 */

export const FORCES = ['push', 'pull', 'static'] as const;
export type Force = (typeof FORCES)[number];

/** One catalog exercise as one user sees it: its tags plus that user's history with it. */
export type CatalogExercise = {
	id: string;
	name: string;
	loadType: string;
	equipment: string | null;
	primaryMuscle: string | null;
	secondaryMuscles: string[];
	force: Force | null;
	mechanic: 'compound' | 'isolation' | null;
	/** Other names it resolves by ("ohp", "rdl"), lowercase. */
	aliases: string[];
	/** Completed sessions with this exercise in the last 365 days. */
	usedCount: number;
	/** Date of the most recent completed session with it, YYYY-MM-DD. */
	lastUsed: string | null;
	starred: boolean;
};

export type ExerciseSort = 'used' | 'name';

export type ExerciseQuery = {
	q: string;
	/** Matches on primary or secondary muscle; null means no muscle filter. */
	muscles: readonly Muscle[] | null;
	force: Force | null;
	sort: ExerciseSort;
};

export const EMPTY_QUERY: ExerciseQuery = { q: '', muscles: null, force: null, sort: 'name' };

export type ExerciseQueryInput = {
	q?: string | null;
	group?: string | null;
	/** Muscle names, labels, or synonyms, each possibly comma-separated. */
	muscle?: string | readonly string[] | null;
	force?: string | null;
	sort?: string | null;
};

/** Validate caller input. Unknown values come back as problems rather than being ignored. */
export function parseExerciseQuery(
	input: ExerciseQueryInput
): { query: ExerciseQuery } | { problems: string[] } {
	const problems: string[] = [];

	let muscles: Muscle[] | null = null;
	const groupRaw = input.group?.trim();
	const group = groupRaw ? BIG6.find((g) => g.toLowerCase() === groupRaw.toLowerCase()) : undefined;
	if (groupRaw && !group) problems.push(`group "${groupRaw}" must be one of: ${BIG6.join(', ')}`);
	if (group) muscles = [...GROUP_MUSCLES[group]];

	const terms = [input.muscle ?? []]
		.flat()
		.flatMap((m) => m.split(','))
		.map((m) => m.trim())
		.filter(Boolean);
	if (terms.length) {
		const named = new Set<Muscle>();
		for (const term of terms) {
			const found = musclesForTerm(term);
			if (!found) problems.push(`muscle "${term}" is not a muscle we know`);
			else found.forEach((m) => named.add(m));
		}
		const outside = group ? [...named].filter((m) => !muscles!.includes(m)) : [];
		if (outside.length) problems.push(`muscle "${outside.join(', ')}" is not part of ${group}`);
		muscles = [...named];
	}

	const forceRaw = input.force?.trim().toLowerCase();
	const force = FORCES.find((f) => f === forceRaw) ?? null;
	if (forceRaw && !force) problems.push(`force "${input.force}" must be one of: ${FORCES.join(', ')}`);

	const sortRaw = input.sort?.trim().toLowerCase();
	if (sortRaw && sortRaw !== 'used' && sortRaw !== 'name') {
		problems.push(`sort "${input.sort}" must be "used" or "name"`);
	}

	if (problems.length) return { problems };
	return {
		query: {
			q: input.q?.trim() ?? '',
			muscles: muscles?.length ? muscles : null,
			force,
			sort: sortRaw === 'used' ? 'used' : 'name'
		}
	};
}

/** 0 = primary muscle in the set, 1 = only a secondary one, null = neither. */
function muscleTier(ex: CatalogExercise, muscles: readonly string[]): 0 | 1 | null {
	if (ex.primaryMuscle && muscles.includes(ex.primaryMuscle)) return 0;
	if (ex.secondaryMuscles.some((m) => muscles.includes(m))) return 1;
	return null;
}

type Ranked = {
	ex: CatalogExercise;
	/** 0 = the name or an alias matches; 1 or 2 = the query names its primary or a secondary muscle. */
	queryTier: number;
	muscleTier: number;
	prefix: boolean;
};

const words = (s: string) => s.split(/[^a-z0-9]+/).filter(Boolean);

/** Every typed word starts some word of the name: "lat pull" finds "Wide-Grip Lat Pulldown". */
function nameMatches(name: string, tokens: string[]): boolean {
	const ws = words(name);
	return tokens.every((t) => ws.some((w) => w.startsWith(t)));
}

function rank(
	ex: CatalogExercise,
	query: ExerciseQuery,
	q: string,
	qMuscles: readonly Muscle[] | null
): Ranked | null {
	let queryTier = 0;
	let prefix = false;
	if (q) {
		const names = [ex.name.toLowerCase(), ...ex.aliases];
		prefix = names.some((n) => n.startsWith(q));
		const tokens = words(q);
		if (!prefix && !names.some((n) => nameMatches(n, tokens))) {
			const t = qMuscles ? muscleTier(ex, qMuscles) : null;
			if (t == null) return null;
			queryTier = 1 + t;
		}
	}
	let mTier = 0;
	if (query.muscles) {
		const t = muscleTier(ex, query.muscles);
		if (t == null) return null;
		mTier = t;
	}
	if (query.force && ex.force !== query.force) return null;
	return { ex, queryTier, muscleTier: mTier, prefix };
}

/**
 * The exercises matching `query`, best first. A name match beats a muscle-word match and a
 * primary-muscle match beats a secondary one. Then `used` puts this user's most-done exercises
 * first, then starred ones; `name` keeps the catalog order (prefix matches, shorter names).
 */
export function queryExercises(
	rows: readonly CatalogExercise[],
	query: ExerciseQuery
): CatalogExercise[] {
	const q = query.q.toLowerCase();
	const qMuscles = q ? musclesForTerm(q) : null;
	const ranked = rows.flatMap((ex) => rank(ex, query, q, qMuscles) ?? []);
	const byName = (a: Ranked, b: Ranked) =>
		Number(b.prefix) - Number(a.prefix) ||
		(q && a.queryTier === 0 ? a.ex.name.length - b.ex.name.length : 0) ||
		a.ex.name.localeCompare(b.ex.name);
	const byUse = (a: Ranked, b: Ranked) =>
		b.ex.usedCount - a.ex.usedCount || Number(b.ex.starred) - Number(a.ex.starred);
	return ranked
		.sort(
			(a, b) =>
				a.queryTier - b.queryTier ||
				a.muscleTier - b.muscleTier ||
				(query.sort === 'used' ? byUse(a, b) : 0) ||
				byName(a, b)
		)
		.map((r) => r.ex);
}
