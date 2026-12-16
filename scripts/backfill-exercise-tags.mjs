// Fills exercise.secondary_muscles, force, and mechanic (drizzle/0014) on an existing catalog.
// free-exercise-db rows copy them from the source, matched by name, then by slug. Vault rows take
// them from the registry in vault-movements.mjs, primary_muscle included. Import rows are left
// alone. Idempotent: every run writes the same values.
// Run with: node --env-file=.env scripts/backfill-exercise-tags.mjs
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

const FED_URL =
	'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/dist/exercises.json';
const res = await fetch(FED_URL);
if (!res.ok) throw new Error(`free-exercise-db fetch failed: HTTP ${res.status}`);
const fed = await res.json();
const fedByName = new Map(fed.map((e) => [e.name.trim(), e]));
const fedBySlug = new Map(fed.map((e) => [slugify(e.name.trim()), e]));
const vault = new Map(vaultMovements.map((m) => [m.slug, m]));

const rows = await sql`select id, slug, name, source from exercise`;
const updates = []; // { id, primary (null keeps the current value), secondary[], force, mechanic }
const unmatched = [];
const matched = { name: 0, slug: 0, vault: 0 };
for (const r of rows) {
	if (r.source === 'vault') {
		const m = vault.get(r.slug);
		if (!m) {
			unmatched.push(`${r.name} (vault)`);
			continue;
		}
		matched.vault++;
		updates.push({ id: r.id, primary: m.muscle, secondary: m.secondary, force: m.force, mechanic: m.mechanic });
	} else if (r.source === 'free-exercise-db') {
		let ex = fedByName.get(r.name.trim());
		if (ex) matched.name++;
		else if ((ex = fedBySlug.get(r.slug))) matched.slug++;
		else {
			unmatched.push(`${r.name} (free-exercise-db)`);
			continue;
		}
		updates.push({
			id: r.id,
			primary: null,
			secondary: ex.secondaryMuscles ?? [],
			force: ex.force ?? null,
			mechanic: ex.mechanic ?? null
		});
	} else {
		unmatched.push(`${r.name} (${r.source})`);
	}
}

await sql`
	update exercise e set
		primary_muscle = coalesce(t.primary_muscle, e.primary_muscle),
		secondary_muscles = t.secondary::jsonb,
		force = t.force,
		mechanic = t.mechanic
	from unnest(
		${updates.map((u) => u.id)}::uuid[],
		${updates.map((u) => u.primary)}::text[],
		${updates.map((u) => JSON.stringify(u.secondary))}::text[],
		${updates.map((u) => u.force)}::text[],
		${updates.map((u) => u.mechanic)}::text[]
	) as t(id, primary_muscle, secondary, force, mechanic)
	where e.id = t.id
`;

console.log(
	`tagged ${updates.length} of ${rows.length}: ${matched.vault} vault, ` +
		`${matched.name} free-exercise-db by name, ${matched.slug} by slug`
);
if (unmatched.length) console.log(`untagged ${unmatched.length}: ${unmatched.join(', ')}`);

const strength = await sql`
	select coalesce(force, 'null') as force, count(*)::int as n
	from exercise where category = 'strength' group by 1 order by 2 desc
`;
console.log('strength rows by force:', Object.fromEntries(strength.map((r) => [r.force, r.n])));
const gaps = await sql`
	select distinct e.name, e.primary_muscle, e.force
	from exercise e
	join session_exercise se on se.exercise_id = e.id
	join workout_session ws on ws.id = se.session_id
	where ws.date >= current_date - 365
		and (e.force is null or e.primary_muscle is null or e.primary_muscle = 'back')
`;
console.log(
	gaps.length
		? `used in the last 365 days without force or a specific primary muscle: ${gaps.map((g) => g.name).join(', ')}`
		: 'every exercise used in the last 365 days has force and a specific primary muscle'
);
