/**
 * The muscle taxonomy, shared by client and server. Two tiers: the Big-6 groups the rings count
 * in, and free-exercise-db's 17 specific muscles (the values of `exercise.primary_muscle` and
 * `secondary_muscles`). Display labels and search synonyms carry the words Liam uses
 * ("rhomboids", "trapezius", "upper back").
 *
 * `BIG6_CASE` in server/dashboard.ts maps muscles to groups for set counting and stays the source
 * of truth there; muscles.test.ts fails if the two disagree on any muscle.
 */

export const BIG6 = ['Chest', 'Back', 'Shoulders', 'Arms', 'Legs', 'Core'] as const;
export type MuscleGroup = (typeof BIG6)[number];

/** Each group's specific muscles, in the order the picker shows them. */
export const GROUP_MUSCLES = {
	Chest: ['chest'],
	Back: ['lats', 'middle back', 'traps', 'lower back', 'neck'],
	Shoulders: ['shoulders'],
	Arms: ['biceps', 'triceps', 'forearms'],
	Legs: ['quadriceps', 'hamstrings', 'glutes', 'calves', 'adductors', 'abductors'],
	Core: ['abdominals']
} as const satisfies Record<MuscleGroup, readonly string[]>;

export type Muscle = (typeof GROUP_MUSCLES)[MuscleGroup][number];

export const MUSCLES: readonly Muscle[] = BIG6.flatMap((g) => GROUP_MUSCLES[g]);

export const MUSCLE_LABEL: Record<Muscle, string> = {
	chest: 'Chest',
	lats: 'Lats',
	'middle back': 'Mid back (rhomboids)',
	traps: 'Traps (trapezius)',
	'lower back': 'Lower back',
	neck: 'Neck',
	shoulders: 'Shoulders',
	biceps: 'Biceps',
	triceps: 'Triceps',
	forearms: 'Forearms',
	quadriceps: 'Quads',
	hamstrings: 'Hamstrings',
	glutes: 'Glutes',
	calves: 'Calves',
	adductors: 'Adductors',
	abductors: 'Abductors',
	abdominals: 'Abs'
};

const GROUP_OF = new Map<string, MuscleGroup>(
	BIG6.flatMap((g) => GROUP_MUSCLES[g].map((m) => [m, g] as const))
);

export function isBig6(s: string): s is MuscleGroup {
	return (BIG6 as readonly string[]).includes(s);
}

export function isMuscle(s: string): s is Muscle {
	return GROUP_OF.has(s);
}

/** The Big-6 group a muscle counts toward, or null for anything outside the 17 ("cardio"). */
export function groupOf(muscle: string | null): MuscleGroup | null {
	return muscle == null ? null : (GROUP_OF.get(muscle) ?? null);
}

/** Everyday words beyond the muscle names, labels, and group names. */
const SYNONYMS: Record<string, readonly Muscle[]> = {
	pecs: ['chest'],
	lat: ['lats'],
	latissimus: ['lats'],
	'upper back': ['middle back', 'traps'],
	'mid back': ['middle back'],
	rhomboid: ['middle back'],
	rhomboids: ['middle back'],
	trap: ['traps'],
	trapezius: ['traps'],
	delt: ['shoulders'],
	delts: ['shoulders'],
	deltoids: ['shoulders'],
	'rear delts': ['shoulders'],
	bicep: ['biceps'],
	tricep: ['triceps'],
	forearm: ['forearms'],
	quad: ['quadriceps'],
	quads: ['quadriceps'],
	hams: ['hamstrings'],
	hamstring: ['hamstrings'],
	glute: ['glutes'],
	calf: ['calves'],
	abs: ['abdominals'],
	obliques: ['abdominals']
};

const TERMS = new Map<string, readonly Muscle[]>([
	...BIG6.map((g) => [g.toLowerCase(), GROUP_MUSCLES[g]] as const),
	...MUSCLES.map((m) => [m, [m]] as const),
	...MUSCLES.map((m) => [MUSCLE_LABEL[m].toLowerCase(), [m]] as const),
	...Object.entries(SYNONYMS)
]);

/**
 * The muscles a whole word or phrase names: a group ("back"), a muscle ("traps"), a label, or a
 * synonym ("rhomboids", "upper back"). Null when it names none.
 */
export function musclesForTerm(raw: string): readonly Muscle[] | null {
	const s = raw.trim().toLowerCase().replace(/\s+/g, ' ');
	return TERMS.get(s) ?? null;
}
