// Wipes the Neon `demo` branch and seeds an invented lifter for portfolio screenshots.
// Run with: npm run demo:seed. Needs DEMO_DATABASE_URL and DEMO_SESSION_TOKEN in .env.
// To shoot, run the dev server with DATABASE_URL set to the demo URL, and send
// `Authorization: Bearer <DEMO_SESSION_TOKEN>` to the dev server only.
import { randomUUID } from 'node:crypto';
import { neon } from '@neondatabase/serverless';

function refuse(why) {
	console.error(`demo-seed refused: ${why}`);
	process.exit(1);
}

// Each Neon branch has its own compute endpoint. Pooled and direct URLs differ only by "-pooler".
function endpointOf(name) {
	try {
		return new URL(process.env[name]).hostname.replace('-pooler.', '.');
	} catch {
		refuse(`${name} is not a valid URL`);
	}
}

if (!process.env.DEMO_DATABASE_URL) refuse('DEMO_DATABASE_URL is not set');
if (!process.env.DATABASE_URL) refuse('DATABASE_URL is not set, so the demo URL cannot be checked against prod');
if (endpointOf('DEMO_DATABASE_URL') === endpointOf('DATABASE_URL')) {
	refuse('DEMO_DATABASE_URL points at the same database as DATABASE_URL');
}
const token = process.env.DEMO_SESSION_TOKEN;
if (!token) refuse('DEMO_SESSION_TOKEN is not set');

const TZ = process.env.APP_TZ ?? 'America/Los_Angeles';
const WEEKS = 12;
const LIFT_WEEKDAYS = [1, 2, 4, 5]; // Mon, Tue, Thu, Fri
const RUN_WEEKDAY = 6;

const USER = { name: 'Nora Lindqvist', email: 'nora@example.com', username: 'nora' };

// Each line: [exercise, sets, reps, weight in lb (null = bodyweight), superset group]
const REGIMEN = {
	name: 'Upper / Lower · Block 2',
	templates: [
		{
			name: 'Upper A – Bench & Rows',
			lines: [
				['Bench press', 4, 6, 185],
				['Barbell row', 4, 8, 155],
				['Overhead press', 3, 8, 105],
				['Wide-Grip Lat Pulldown', 3, 10, 140],
				['Skullcrusher', 3, 10, 65, 'A'],
				['Hammer curl', 3, 10, 35, 'A']
			]
		},
		{
			name: 'Lower A – Squat',
			lines: [
				['Back squat', 4, 5, 245],
				['Romanian deadlift', 3, 8, 205],
				['Bulgarian split squat', 3, 8, 40],
				['Standing calf raise', 3, 12, 90, 'A'],
				['Hanging leg raise', 3, 12, null, 'A']
			]
		},
		{
			name: 'Upper B – Incline & Chins',
			lines: [
				['Incline Dumbbell Press', 4, 8, 65],
				['Chin-up', 3, 8, null],
				['Seated Cable Rows', 3, 10, 150],
				['Lateral raise', 3, 12, 25, 'A'],
				['Face pull', 3, 15, 50, 'A'],
				['Dumbbell Flyes', 3, 12, 35],
				['Dumbbell curl', 3, 10, 35]
			]
		},
		{
			name: 'Lower B – Deadlift',
			lines: [
				['Barbell Deadlift', 3, 5, 315],
				['Leg Press', 4, 10, 360],
				['Lying Leg Curls', 3, 12, 90, 'A'],
				['Cable Crunch', 3, 15, 70, 'A'],
				['Walking lunge', 3, 12, null]
			]
		}
	]
};

// Slightly under what a full week of the regimen delivers, so a skipped day shows as a miss.
const GOALS = { Chest: 10, Back: 14, Shoulders: 9, Arms: 9, Legs: 20, Core: 6 };
const STARRED = ['Bench press', 'Back squat', 'Chin-up'];

// [description, calories, protein g, carbs g, fat g]
const MENU = {
	breakfast: [
		['three eggs scrambled with spinach, two slices of sourdough', 520, 30, 40, 26],
		['greek yogurt with granola and blueberries', 410, 28, 52, 10],
		['oatmeal with a scoop of whey and a banana', 480, 35, 70, 8]
	],
	lunch: [
		['chicken burrito bowl, rice, black beans, salsa, a little cheese', 780, 52, 85, 22],
		['turkey and swiss on rye, an apple', 620, 40, 66, 20],
		['big bowl of leftover chili with cornbread', 700, 42, 70, 26]
	],
	snack: [
		['protein shake with milk', 300, 40, 14, 9],
		['cottage cheese and pineapple', 240, 24, 22, 5],
		['handful of almonds and a string cheese', 260, 13, 6, 21]
	],
	dinner: [
		['salmon, roasted potatoes, green beans', 720, 46, 55, 32],
		['steak, rice, broccoli', 820, 60, 70, 30],
		['chicken thighs with rice and roasted carrots', 760, 50, 72, 28]
	]
};
const MEAL_DAYS = 10;

function mulberry32(seed) {
	return () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function addDays(date, n) {
	const d = new Date(`${date}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() + n);
	return d.toISOString().slice(0, 10);
}
const weekdayOf = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();
// Postgres parses a zone name in timestamptz input, so local times need no offset math here.
const localTime = (date, minutes) =>
	`${date} ${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')} ${TZ}`;

// Weights climb one plate step every three weeks, so the oldest sessions are lightest.
function weightAt(target, weeksAgo) {
	if (target == null) return null;
	const step = target >= 200 ? 10 : target >= 40 ? 5 : 2.5;
	return target - step * Math.floor(weeksAgo / 3);
}

/**
 * Every row the demo needs, keyed by table in insert order. `catalog` maps exercise name to id.
 * Today holds an active session of the first template: its first exercise done, its second
 * half done. History runs the templates in rotation back from today.
 */
function buildDemo(today, now, catalog) {
	const rand = mulberry32(7);
	const pick = (list) => list[Math.floor(rand() * list.length)];
	const exerciseId = (name) => catalog.get(name) ?? refuse(`exercise "${name}" is not in the catalog`);

	const userId = randomUUID();
	const regimenId = randomUUID();
	const templates = REGIMEN.templates.map((t, i) => ({ ...t, id: randomUUID(), orderIndex: i }));

	const rows = {
		user: [{ id: userId, name: USER.name, email: USER.email, username: USER.username, email_verified: true }],
		session: [
			{
				id: randomUUID(),
				user_id: userId,
				token,
				expires_at: new Date(now.getTime() + 30 * 86400000).toISOString()
			}
		],
		goal: Object.entries(GOALS).map(([muscle_group, weekly_set_target]) => ({
			user_id: userId,
			muscle_group,
			weekly_set_target
		})),
		starred_exercise: STARRED.map((name, i) => ({ user_id: userId, exercise_id: exerciseId(name), order_index: i })),
		regimen: [{ id: regimenId, user_id: userId, name: REGIMEN.name, is_active: true }],
		workout_template: templates.map((t) => ({
			id: t.id,
			user_id: userId,
			regimen_id: regimenId,
			name: t.name,
			order_index: t.orderIndex
		})),
		template_exercise: templates.flatMap((t) =>
			t.lines.map(([name, sets, reps, weight, superset], i) => ({
				id: randomUUID(),
				template_id: t.id,
				exercise_id: exerciseId(name),
				order_index: i,
				target_sets: sets,
				target_reps: reps,
				target_weight: weight,
				superset_group: superset ?? null
			}))
		),
		workout_session: [],
		session_exercise: [],
		set_entry: [],
		meal: []
	};

	function addSession(template, date, weeksAgo, live) {
		const sessionId = randomUUID();
		const startMin = 17 * 60 + 30 + Math.floor(rand() * 60);
		rows.workout_session.push({
			id: sessionId,
			user_id: userId,
			date,
			title: template.name,
			status: live ? 'active' : 'completed',
			source: 'template',
			template_id: template.id,
			activity_type: null,
			duration_min: null,
			started_at: live ? new Date(now.getTime() - 28 * 60000).toISOString() : localTime(date, startMin),
			ended_at: live ? null : localTime(date, startMin + 55 + Math.floor(rand() * 25))
		});
		let doneCount = 0;
		template.lines.forEach(([name, sets, reps, weight, superset], i) => {
			const seId = randomUUID();
			rows.session_exercise.push({
				id: seId,
				session_id: sessionId,
				exercise_id: exerciseId(name),
				order_index: i,
				superset_group: superset ?? null
			});
			const repsTarget = weight == null ? reps - Math.floor(weeksAgo / 4) : reps;
			for (let j = 0; j < sets; j++) {
				const done = !live || i === 0 || (i === 1 && j < sets / 2);
				let actual = repsTarget;
				if (done && j === sets - 1 && rand() < 0.35) actual -= 1 + Math.floor(rand() * 2);
				else if (done && j === 0 && rand() < 0.1) actual += 1;
				rows.set_entry.push({
					id: randomUUID(),
					session_exercise_id: seId,
					order_index: j,
					weight: weightAt(weight, weeksAgo),
					reps: actual,
					target_weight: weightAt(weight, weeksAgo),
					target_reps: repsTarget,
					completed_at: live && done ? new Date(now.getTime() - (24 - 3 * doneCount++) * 60000).toISOString() : null
				});
			}
		});
	}

	const start = addDays(today, -7 * WEEKS + 1);
	const liftDates = [];
	for (let date = start; date < today; date = addDays(date, 1)) {
		const wd = weekdayOf(date);
		if (LIFT_WEEKDAYS.includes(wd) && rand() > 0.1) liftDates.push(date);
		if (wd === RUN_WEEKDAY && rand() < 0.75) {
			rows.workout_session.push({
				id: randomUUID(),
				user_id: userId,
				date,
				title: 'Running',
				status: 'completed',
				source: 'agent',
				template_id: null,
				activity_type: 'Running',
				duration_min: 25 + 5 * Math.floor(rand() * 5),
				started_at: null,
				ended_at: `${date}T12:00:00Z`
			});
		}
	}
	const n = templates.length;
	liftDates.forEach((date, i) => {
		const weeksAgo = Math.floor((Date.parse(today) - Date.parse(date)) / (7 * 86400000));
		addSession(templates[(((i - liftDates.length) % n) + n) % n], date, weeksAgo, false);
	});
	addSession(templates[0], today, 0, true);

	for (let k = MEAL_DAYS - 1; k >= 0; k--) {
		const date = addDays(today, -k);
		const slots = k === 0 ? ['breakfast', 'lunch', 'snack'] : ['breakfast', 'lunch', 'snack', 'dinner'];
		slots.forEach((slot, i) => {
			const [description, calories, protein_g, carbs_g, fat_g] = k === 0 ? MENU[slot][0] : pick(MENU[slot]);
			rows.meal.push({
				id: randomUUID(),
				user_id: userId,
				date,
				slot,
				description,
				calories,
				protein_g,
				carbs_g,
				fat_g,
				order_index: i,
				source: 'agent'
			});
		});
	}

	return rows;
}

const sql = neon(process.env.DEMO_DATABASE_URL);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const names = [...new Set([...REGIMEN.templates.flatMap((t) => t.lines.map((l) => l[0])), ...STARRED])];
const found = await sql`select id, name from exercise where name = any(${names})`;
const rows = buildDemo(today, new Date(), new Map(found.map((r) => [r.name, r.id])));

const insert = (table, list) => {
	const cols = Object.keys(list[0]).map((c) => `"${c}"`).join(', ');
	return sql.query(
		`insert into "${table}" (${cols}) select ${cols} from jsonb_populate_recordset(null::"${table}", $1::jsonb)`,
		[JSON.stringify(list)]
	);
};

// Deleting users cascades to every row they own. The rest hold rows with no user, or keys.
await sql.transaction([
	sql`delete from "user"`,
	sql`delete from oauth_access_token`,
	sql`delete from oauth_consent`,
	sql`delete from oauth_application`,
	sql`delete from device_code`,
	sql`delete from verification`,
	sql`delete from jwks`,
	sql`delete from exercise where is_custom`,
	...Object.entries(rows).map(([table, list]) => insert(table, list))
]);

const counts = Object.entries(rows).map(([t, list]) => `${t} ${list.length}`).join(', ');
console.log(`demo-seed: ${USER.name} on ${today}. ${counts}`);
