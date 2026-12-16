// Seeds the exercise catalog: vault movements (authoritative) + free-exercise-db (breadth).
// Idempotent — safe to re-run. Run with: npm run db:seed
import { neon } from '@neondatabase/serverless';
import { vaultMovements } from './vault-movements.mjs';

const url = process.env.DATABASE_URL;
if (!url) {
	console.error('DATABASE_URL is not set');
	process.exit(1);
}
const sql = neon(url);

const slugify = (s) =>
	s
		.toLowerCase()
		.normalize('NFKD')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');

// free-exercise-db `equipment` → our first-class load_type.
const EQUIP_TO_LOAD = {
	barbell: 'barbell',
	'e-z curl bar': 'barbell',
	dumbbell: 'dumbbell_per_hand',
	cable: 'cable',
	machine: 'machine',
	'body only': 'bodyweight',
	kettlebells: 'other',
	bands: 'banded',
	'medicine ball': 'other',
	'exercise ball': 'other',
	'foam roll': 'other',
	other: 'other'
};

const rows = []; // { slug, name, loadType, equipment, category, muscle, secondary[], force, mechanic, source, parent, aliases[] }
const takenSlugs = new Set();
const takenAlias = new Set(); // lowercased

function addRow(r) {
	rows.push(r);
	takenSlugs.add(r.slug);
	takenAlias.add(r.name.toLowerCase());
	for (const a of r.aliases) takenAlias.add(a.toLowerCase());
}

// 1. Vault movements first — they win every collision.
for (const m of vaultMovements) {
	addRow({
		slug: m.slug,
		name: m.name,
		loadType: m.loadType,
		equipment: null,
		category: m.category,
		muscle: m.muscle,
		secondary: m.secondary,
		force: m.force,
		mechanic: m.mechanic,
		source: 'vault',
		parent: m.parent ?? null,
		aliases: m.aliases
	});
}

// 2. free-exercise-db (best effort — vault-only seed still works if offline).
const FED_URL =
	'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/dist/exercises.json';
let fed = [];
try {
	const res = await fetch(FED_URL);
	if (!res.ok) throw new Error('HTTP ' + res.status);
	fed = await res.json();
	console.log(`free-exercise-db: fetched ${fed.length}`);
} catch (e) {
	console.warn('free-exercise-db fetch failed — seeding vault movements only:', e.message);
}

let fedAdded = 0;
for (const ex of fed) {
	const name = (ex.name || '').trim();
	if (!name) continue;
	const slug = slugify(name);
	if (!slug || takenSlugs.has(slug) || takenAlias.has(name.toLowerCase())) continue;
	const equip = (ex.equipment || '').toLowerCase();
	addRow({
		slug,
		name,
		loadType: EQUIP_TO_LOAD[equip] ?? 'other',
		equipment: ex.equipment ?? null,
		category: ex.category ?? null,
		muscle: (ex.primaryMuscles && ex.primaryMuscles[0]) || null,
		secondary: ex.secondaryMuscles ?? [],
		force: ex.force ?? null,
		mechanic: ex.mechanic ?? null,
		source: 'free-exercise-db',
		parent: null,
		aliases: []
	});
	fedAdded++;
}
console.log(`rows to upsert: ${rows.length} (vault ${vaultMovements.length} + fed ${fedAdded})`);

// 3. Upsert exercises.
await sql`
	INSERT INTO exercise (slug, name, load_type, equipment, category, primary_muscle, secondary_muscles, force, mechanic, source)
	SELECT slug, name, load_type, equipment, category, primary_muscle, secondary::jsonb, force, mechanic, source FROM UNNEST(
		${rows.map((r) => r.slug)}::text[],
		${rows.map((r) => r.name)}::text[],
		${rows.map((r) => r.loadType)}::load_type[],
		${rows.map((r) => r.equipment)}::text[],
		${rows.map((r) => r.category)}::text[],
		${rows.map((r) => r.muscle)}::text[],
		${rows.map((r) => JSON.stringify(r.secondary))}::text[],
		${rows.map((r) => r.force)}::text[],
		${rows.map((r) => r.mechanic)}::text[],
		${rows.map((r) => r.source)}::text[]
	) AS t(slug, name, load_type, equipment, category, primary_muscle, secondary, force, mechanic, source)
	ON CONFLICT (slug) DO NOTHING
`;

// 4. Wire variant parents.
for (const r of rows.filter((r) => r.parent)) {
	await sql`
		UPDATE exercise SET parent_exercise_id = (SELECT id FROM exercise WHERE slug = ${r.parent})
		WHERE slug = ${r.slug}
	`;
}

// 5. Aliases (each exercise's own name + its aliases). Global lower(alias) uniqueness;
//    vault rows come first so they win.
const aliasSlugs = [];
const aliasTexts = [];
for (const r of rows) {
	const set = new Set([r.name.toLowerCase(), ...r.aliases.map((a) => a.toLowerCase())]);
	for (const a of set) {
		aliasSlugs.push(r.slug);
		aliasTexts.push(a);
	}
}
await sql`
	INSERT INTO exercise_alias (exercise_id, alias)
	SELECT e.id, t.alias
	FROM UNNEST(${aliasSlugs}::text[], ${aliasTexts}::text[]) AS t(slug, alias)
	JOIN exercise e ON e.slug = t.slug
	ON CONFLICT (lower(alias)) DO NOTHING
`;

const [{ count: exCount }] = await sql`SELECT count(*)::int AS count FROM exercise`;
const [{ count: alCount }] = await sql`SELECT count(*)::int AS count FROM exercise_alias`;
const [{ count: vaultCount }] =
	await sql`SELECT count(*)::int AS count FROM exercise WHERE source = 'vault'`;
console.log(`done ✓  exercises=${exCount} (vault=${vaultCount})  aliases=${alCount}`);
