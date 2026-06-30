// Imports the vault's markdown training logs into the DB. Handles BOTH formats:
//   - table:  | Back squat | 4x4 @ 135 lb |   /   | Bench press | 5-5-4 @ 155 lb (PR) |
//   - bold:   - **Bench press** — 115×8, 135×8, 135×7
// Resolves names via exercise_alias; unparseable result cells are preserved as notes
// (data is never dropped). Idempotent: re-importing a date replaces that session.
//
// Run with:  npm run db:import [-- <logDir>]   (default logDir = the vault fitness logs)
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { neon } from '@neondatabase/serverless';

const LOG_DIR =
	process.argv[2] ||
	process.env.LOG_DIR ||
	'/Users/liamjsc/code/mew/projects/fitness/log';
const USERNAME = 'liam';

const url = process.env.DATABASE_URL;
if (!url) {
	console.error('DATABASE_URL is not set');
	process.exit(1);
}
const sql = neon(url);

// ---------- parsing helpers ----------
const numbersIn = (s) => (s.match(/\d+(?:\.\d+)?/g) || []).map(Number);

// A weight string → a single representative lb number (or null for bodyweight).
function parseWeight(wp) {
	if (!wp) return null;
	const w = wp.toLowerCase();
	if (w.includes('bodyweight') || /\bbw\b/.test(w)) return null;
	const nums = numbersIn(w);
	if (!nums.length) return null;
	// range "135-155" or drop "155→145" → use the last (top/working or final) value.
	return nums[nums.length - 1];
}

// A reps fragment → list of per-set rep counts, or {sets,repsEach} expansion, or null.
// Returns an array of rep values (one per set); rep value may be null (unknown count).
function parseReps(rp) {
	if (rp == null) return null;
	let s = rp
		.toLowerCase()
		.replace(/\(.*?\)/g, '')
		.replace(/\+.*$/, '') // "4x3 + holds/negatives"
		.replace(/reps?\/?(side|leg)?/g, '')
		.replace(/\bsets?\b/g, '')
		.replace(/\btotal\b/g, '')
		.replace(/bodyweight|\bbw\b/g, '') // "3x10 bodyweight" → "3x10"
		.replace(/~/g, '')
		.trim();
	if (!s) return null;

	let m;
	// N x M  (optionally a rep range "9-10" → take low end)
	if ((m = s.match(/^(\d+)\s*x\s*(\d+)(?:\s*-\s*\d+)?$/))) {
		return Array(Number(m[1])).fill(Number(m[2]));
	}
	// N x   (reps unknown)
	if ((m = s.match(/^(\d+)\s*x\s*$/))) {
		return Array(Number(m[1])).fill(null);
	}
	// explicit per-set list "5-5-4", "4-4-4-6"
	if (/^\d+(\s*-\s*\d+)+$/.test(s)) {
		return s.split('-').map((x) => Number(x.trim()));
	}
	// single number
	if (/^\d+$/.test(s)) return [Number(s)];
	return null; // unparseable (e.g. "few", "stopped", "attempted")
}

// Parse one result cell → { sets:[{reps,weight}], parsed:boolean }
function parseResult(rawCell) {
	const raw = rawCell.trim();
	if (!raw || raw === '—') return { sets: [], parsed: false };

	const sets = [];
	let anyParsed = false;
	// Split into comma segments ("8 @ 135, 4-5-5 @ 185 lb").
	for (const segRaw of raw.split(',')) {
		const seg = segRaw.trim();
		if (!seg) continue;
		let repsPart, weightPart;
		if (seg.includes('@')) {
			[repsPart, weightPart] = seg.split('@').map((x) => x.trim());
		} else if (/\blb\b/i.test(seg) && !/x/i.test(seg)) {
			// weight-only segment ("135-145 lb")
			repsPart = '';
			weightPart = seg;
		} else {
			repsPart = seg; // bodyweight reps ("3x4", "5-5-4")
			weightPart = '';
		}
		const weight = parseWeight(weightPart);
		const reps = parseReps(repsPart);
		if (reps) {
			for (const r of reps) sets.push({ reps: r, weight });
			anyParsed = true;
		} else if (weight != null) {
			sets.push({ reps: null, weight }); // weight known, reps not
			anyParsed = true;
		}
	}
	return { sets, parsed: anyParsed };
}

// Bold-format set list → [{reps,weight}]. Bare numbers inherit the last weight.
function parseBoldSets(str) {
	const sets = [];
	let lastWeight = null;
	for (const tokRaw of str.split(',')) {
		const tok = tokRaw.trim().replace(/\(.*?\)/g, '').trim();
		if (!tok) continue;
		let m;
		if ((m = tok.match(/^(\d+(?:\.\d+)?)\s*lb\s*[×x]\s*(\d+)$/i))) {
			lastWeight = Number(m[1]);
			sets.push({ reps: Number(m[2]), weight: lastWeight });
		} else if ((m = tok.match(/^(\d+(?:\.\d+)?)\s*[×x]\s*(\d+)$/i))) {
			lastWeight = Number(m[1]);
			sets.push({ reps: Number(m[2]), weight: lastWeight });
		} else if ((m = tok.match(/^(\d+)$/))) {
			sets.push({ reps: Number(m[1]), weight: lastWeight });
		}
	}
	return sets;
}

// ---------- file → session ----------
function dateFromFile(file) {
	const m = file.match(/(\d{4}-\d{2}-\d{2})/);
	return m ? m[1] : null;
}

function parseFile(text) {
	const exercises = []; // {name, raw, isPr, sets}
	const noteLines = [];
	for (const line of text.split('\n')) {
		// table row:  | Name | Result |
		let m = line.match(/^\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|/);
		if (m) {
			const name = m[1].trim();
			const result = m[2].trim();
			if (/^exercise$/i.test(name) || /^-+$/.test(name) || name === '') continue;
			if (/^result$/i.test(result)) continue;
			const isPr = /\(pr\)/i.test(result);
			const { sets, parsed } = parseResult(result);
			exercises.push({ name, raw: result, isPr, sets, parsed });
			continue;
		}
		// bold row:  - **Name** — sets
		m = line.match(/^\s*[-*]\s*\*\*([^*]+)\*\*\s*[—-]\s*(.+)$/);
		if (m) {
			const name = m[1].trim();
			const rest = m[2].trim();
			const isPr = /\(pr\)/i.test(rest);
			const sets = parseBoldSets(rest);
			exercises.push({ name, raw: rest, isPr, sets, parsed: sets.length > 0 });
			continue;
		}
		// notes
		m = line.match(/^\s*\*\*Notes:?\*\*\s*(.*)$/i) || line.match(/^\s*##\s*Notes/i);
		if (m && m[1]) noteLines.push(m[1].trim());
	}
	return { exercises, notes: noteLines.join(' ') || null };
}

// strip a trailing "(...)" qualifier from an exercise name for alias lookup
const cleanName = (n) => n.replace(/\(.*?\)/g, '').trim();

// ---------- run ----------
const files = readdirSync(LOG_DIR)
	.filter((f) => f.endsWith('.md') && dateFromFile(f))
	.sort();
console.log(`Found ${files.length} log files in ${LOG_DIR}`);

// default user
const [u] = await sql`
	INSERT INTO "user" (username, name) VALUES (${USERNAME}, 'Liam')
	ON CONFLICT (username) DO UPDATE SET username = EXCLUDED.username
	RETURNING id
`;
const userId = u.id;

// alias resolution cache; auto-create custom exercise for unresolved names
const resolveCache = new Map();
const unresolved = new Map(); // name -> count
async function resolveExercise(name) {
	const key = cleanName(name).toLowerCase();
	if (resolveCache.has(key)) return resolveCache.get(key);
	const r = await sql`
		SELECT e.id FROM exercise_alias a JOIN exercise e ON e.id = a.exercise_id
		WHERE lower(a.alias) = ${key} LIMIT 1
	`;
	let id;
	if (r.length) {
		id = r[0].id;
	} else {
		unresolved.set(key, (unresolved.get(key) || 0) + 1);
		const slug = 'import-' + key.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
		const [ins] = await sql`
			INSERT INTO exercise (slug, name, load_type, source, is_custom)
			VALUES (${slug}, ${cleanName(name)}, 'other', 'import', true)
			ON CONFLICT (slug) DO UPDATE SET slug = EXCLUDED.slug
			RETURNING id
		`;
		id = ins.id;
		await sql`INSERT INTO exercise_alias (exercise_id, alias) VALUES (${id}, ${key})
			ON CONFLICT (lower(alias)) DO NOTHING`;
	}
	resolveCache.set(key, id);
	return id;
}

const parsedFiles = files
	.map((f) => ({ date: dateFromFile(f), ...parseFile(readFileSync(join(LOG_DIR, f), 'utf8')) }))
	.filter((f) => f.exercises.length);

// idempotency: drop existing sessions for these dates (cascades to sets)
const dates = parsedFiles.map((f) => f.date);
await sql`DELETE FROM workout_session WHERE user_id = ${userId} AND date = ANY(${dates}::date[])`;

let nSessions = 0,
	nExercises = 0,
	nSets = 0,
	nUnparsed = 0;

for (const f of parsedFiles) {
	const [s] = await sql`
		INSERT INTO workout_session (user_id, date, notes) VALUES (${userId}, ${f.date}, ${f.notes})
		RETURNING id
	`;
	nSessions++;
	let order = 0;
	for (const ex of f.exercises) {
		const exId = await resolveExercise(ex.name);
		const seNotes = ex.parsed ? null : ex.raw; // keep the raw cell when we couldn't parse sets
		if (!ex.parsed) nUnparsed++;
		const [se] = await sql`
			INSERT INTO session_exercise (session_id, exercise_id, order_index, notes)
			VALUES (${s.id}, ${exId}, ${order++}, ${seNotes}) RETURNING id
		`;
		nExercises++;
		// mark the heaviest set as PR if the cell flagged (PR)
		let prIdx = -1;
		if (ex.isPr && ex.sets.length) {
			let best = -1;
			ex.sets.forEach((st, i) => {
				const w = st.weight ?? 0;
				if (w > best) {
					best = w;
					prIdx = i;
				}
			});
		}
		let so = 0;
		for (let i = 0; i < ex.sets.length; i++) {
			const st = ex.sets[i];
			await sql`
				INSERT INTO set_entry (session_exercise_id, order_index, weight, reps, is_pr)
				VALUES (${se.id}, ${so++}, ${st.weight}, ${st.reps}, ${i === prIdx})
			`;
			nSets++;
		}
	}
}

console.log(`\nImported: ${nSessions} sessions, ${nExercises} exercises, ${nSets} sets`);
console.log(`Exercises with unparseable result (kept as notes): ${nUnparsed}`);
if (unresolved.size) {
	console.log(`\nUnresolved names → created as custom 'other' (review these):`);
	for (const [n, c] of [...unresolved.entries()].sort((a, b) => b[1] - a[1])) {
		console.log(`  ${n} (${c})`);
	}
} else {
	console.log('All exercise names resolved ✓');
}
