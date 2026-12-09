#!/usr/bin/env node
/**
 * lift agent CLI (Phase 4c) — lets a Claude session pair with the lift web app and queue the
 * user's "upcoming" workout. Standalone (Node 18+, no deps); a Claude session shells out to it.
 *
 *   node scripts/lift-agent.mjs link                 # pair (opens browser, you click Approve)
 *   node scripts/lift-agent.mjs push <file.json|->   # set the upcoming workout
 *   node scripts/lift-agent.mjs get                  # show the current upcoming workout
 *   node scripts/lift-agent.mjs clear                # clear the upcoming workout
 *
 * Base URL: $LIFT_URL (default https://lift.weathertop.dev). Token cached at
 * ~/.config/lift/credentials. Workout JSON shape (see /api/workouts):
 *   { "title": "...", "replace": true,
 *     "exercises": [ { "name": "Bench press", "sets": [ {"weight":135,"reps":8} ] } ] }
 */
import { homedir } from 'node:os';
import { join } from 'node:path';
import { chmodSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFile } from 'node:child_process';

const BASE = (process.env.LIFT_URL ?? 'https://lift.weathertop.dev').replace(/\/$/, '');
const CLIENT_ID = 'lift-cli';
const CRED_DIR = join(homedir(), '.config', 'lift');
const CRED_FILE = join(CRED_DIR, 'credentials');
const GRANT = 'urn:ietf:params:oauth:grant-type:device_code';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function saveToken(token) {
	mkdirSync(CRED_DIR, { recursive: true });
	writeFileSync(CRED_FILE, JSON.stringify({ token, base: BASE }, null, 2), { mode: 0o600 });
	// The write's mode only applies to a new file; this tightens one an older version left 0644.
	chmodSync(CRED_FILE, 0o600);
}
function loadToken() {
	if (!existsSync(CRED_FILE)) return null;
	try {
		return JSON.parse(readFileSync(CRED_FILE, 'utf8')).token ?? null;
	} catch {
		return null;
	}
}
function openBrowser(url) {
	const cmd =
		process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open';
	execFile(cmd, [url], () => {});
}

async function link() {
	const codeRes = await fetch(`${BASE}/api/auth/device/code`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ client_id: CLIENT_ID })
	});
	if (!codeRes.ok) {
		console.error('Failed to start device pairing:', await codeRes.text());
		process.exit(1);
	}
	const d = await codeRes.json();
	const url = d.verification_uri_complete ?? d.verification_uri;
	// The code is embedded in this link, so the user just opens it and clicks Approve —
	// no code to type or compare. (user_code shown only as a reference.)
	console.log('\n  ── Pair lift ───────────────────────────────────────────');
	console.log('  Open this link and click Approve (you may need to sign in):');
	console.log(`\n    ${url}\n`);
	console.log(`  (pairing code: ${d.user_code} — already filled in for you)`);
	console.log('  ────────────────────────────────────────────────────────');
	console.log('  Waiting for approval…');
	openBrowser(url); // best-effort; if the agent runs elsewhere, the user opens the link above

	let interval = (d.interval ?? 5) * 1000;
	const deadline = Date.now() + (d.expires_in ?? 900) * 1000;
	while (Date.now() < deadline) {
		await sleep(interval);
		const tokRes = await fetch(`${BASE}/api/auth/device/token`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ grant_type: GRANT, device_code: d.device_code, client_id: CLIENT_ID })
		});
		const body = await tokRes.json().catch(() => ({}));
		if (tokRes.ok && body.access_token) {
			saveToken(body.access_token);
			console.log(`\n  ✓ Paired. Token saved to ${CRED_FILE}\n`);
			return;
		}
		if (body.error === 'authorization_pending') continue;
		if (body.error === 'slow_down') {
			interval += 5000;
			continue;
		}
		if (body.error === 'access_denied') {
			console.error('\n  ✗ Denied in the browser.\n');
			process.exit(1);
		}
		if (body.error === 'expired_token') break;
	}
	console.error('\n  ✗ Pairing timed out. Run `link` again.\n');
	process.exit(1);
}

async function authed(path, init = {}) {
	const token = loadToken();
	if (!token) {
		console.error('Not paired. Run: node scripts/lift-agent.mjs link');
		process.exit(1);
	}
	const res = await fetch(`${BASE}${path}`, {
		...init,
		headers: { ...(init.headers ?? {}), authorization: `Bearer ${token}` }
	});
	if (res.status === 401) {
		console.error('Token expired or invalid. Re-pair: node scripts/lift-agent.mjs link');
		process.exit(1);
	}
	return res;
}

async function push(arg) {
	if (!arg) {
		console.error('Usage: push <file.json | ->   (- reads workout JSON from stdin)');
		process.exit(1);
	}
	const raw = arg === '-' ? readFileSync(0, 'utf8') : readFileSync(arg, 'utf8');
	let payload;
	try {
		payload = JSON.parse(raw);
	} catch (e) {
		console.error('Invalid JSON:', e.message);
		process.exit(1);
	}
	const res = await authed('/api/workouts', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(payload)
	});
	const body = await res.json().catch(() => ({}));
	if (res.status === 422) {
		console.error('Some exercises could not be resolved:');
		for (const u of body.unresolved ?? [])
			console.error(`  - "${u.name}"${u.suggestions?.length ? ` → try: ${u.suggestions.join(', ')}` : ''}`);
		process.exit(1);
	}
	if (res.status === 409) {
		console.error('An upcoming workout already exists. Add "replace": true to overwrite.');
		process.exit(1);
	}
	if (!res.ok) {
		console.error('Failed:', body.message ?? JSON.stringify(body));
		process.exit(1);
	}
	console.log(`✓ Upcoming workout set. Open ${BASE}/workout to start it.`);
}

async function get() {
	const res = await authed('/api/workouts');
	console.log(JSON.stringify((await res.json()).upcoming, null, 2));
}
async function clear() {
	const res = await authed('/api/workouts', { method: 'DELETE' });
	console.log(`Cleared ${(await res.json()).cleared} upcoming workout(s).`);
}

const HELP = `lift agent CLI — queue the user's "upcoming" workout in the lift app.

USAGE
  node ${process.argv[1] || 'scripts/lift-agent.mjs'} <command>

COMMANDS
  link            Pair this machine with lift (one-time). Opens the browser; the
                  user clicks Approve. Caches a token at ~/.config/lift/credentials.
  push <file|->   Set the upcoming workout from a JSON file ('-' reads stdin).
  get             Print the current upcoming workout (JSON).
  clear           Clear the upcoming workout.
  help            Show this.

WORKOUT JSON (push)
  {
    "title": "Push day",        // optional
    "date": "2026-07-01",       // optional, YYYY-MM-DD; defaults to today
    "replace": true,            // optional; overwrite an existing upcoming workout
    "exercises": [
      { "name": "Bench press",  // resolved via the catalog + aliases (case-insensitive)
        "sets": [ { "weight": 135, "reps": 8 }, { "weight": 135, "reps": 8 } ] },
      { "name": "Pull-up",      // bodyweight: omit weight (or null)
        "sets": [ { "reps": 8 }, { "reps": 6 } ] }
    ]
  }

NOTES
  - Weights are in pounds. Sets are created UNCOMPLETED — they become the prefill;
    the user taps each ✓ in the app to confirm during the workout.
  - Unknown exercise names return HTTP 422 with suggestions. Run a search first:
      curl -s "$LIFT_URL/api/exercises?q=incline%20press" -H "authorization: Bearer <token>"
    (or just pick a near name — the error lists suggestions to retry with).
  - Without "replace": true, posting when an upcoming workout already exists → 409.
  - Base URL: $LIFT_URL (default https://lift.weathertop.dev).

EXAMPLE
  echo '{"title":"Push","replace":true,"exercises":[{"name":"Bench press","sets":[{"weight":135,"reps":8}]}]}' \\
    | node ${process.argv[1] || 'scripts/lift-agent.mjs'} push -`;

function help() {
	console.log(HELP);
}

const [cmd, arg] = process.argv.slice(2);
const cmds = { link, push: () => push(arg), get, clear, help, '--help': help, '-h': help };
if (!cmd || !cmds[cmd]) {
	console.log(HELP);
	process.exit(cmd ? 1 : 0);
}
Promise.resolve(cmds[cmd]()).catch((e) => {
	console.error(e);
	process.exit(1);
});
