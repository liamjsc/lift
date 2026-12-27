# CLAUDE.md — lift

Mobile-first PWA for tracking strength workouts. SvelteKit (TS/runes) + Drizzle/Neon Postgres +
Better Auth (Discord) on Vercel. Single live Neon DB (no dev/prod split) — **changes hit real
data, so migrate deliberately** (additive migrations run without asking; for genuinely
data-destroying ops, take a backup / dry-run first rather than pausing for sign-off).
`npm run check`, `npm test`, and `npm run build` before pushing; Vercel auto-deploys `master`.
**Demo data:** `npm run demo:seed` wipes the Neon `demo` branch (project `bold-pine-17596648`, in
the Vercel-managed Neon org) and seeds an invented lifter for portfolio screenshots. It reads
`DEMO_DATABASE_URL` and `DEMO_SESSION_TOKEN` from `.env` and refuses to run against prod's endpoint.
The seeded session lasts 30 days. When `DEMO_SESSION_TOKEN` stops signing in, rerun the seed.

**Design:** the look & feel is the **"Iron & Chalk"** system — see [`docs/design-system.md`](docs/design-system.md).
Tokens live in `src/app.css`; build all UI from `var(--token)` (never raw hex), numbers get `.num`
(mono), headings/labels/buttons use the display face, one molten accent per view. Use the shared
`AppHeader.svelte` for nav. Screenshot changes with the `lift-browser` skill before calling done.

## Queue the user's "upcoming" workout (agent workflow)

A Claude session can set the user's next workout, which appears in the app as
**"Upcoming → Start"**. Use the self-documenting CLI:

```sh
node scripts/lift-agent.mjs help          # full usage + the workout JSON schema
node scripts/lift-agent.mjs link          # one-time pairing (opens browser → user clicks Approve)
node scripts/lift-agent.mjs push <file>   # set the upcoming workout (or: push -  to read stdin)
```

Workout JSON: `{ title?, date?, replace?, exercises: [ { name, sets: [ {weight?, reps?} ] } ] }`.
Exercise names resolve via the catalog + aliases (unknown → 422 with suggestions;
`GET /api/exercises?q=` to search). Weights in lb; sets are created uncompleted (the prefill).
Run `node scripts/lift-agent.mjs help` for the authoritative format + an example.

**Agent discovery (any user, any machine):** the app self-describes over HTTP — `GET /llms.txt`
(markdown, in `static/llms.txt`) and `GET /api` (JSON) document the auth flow + the exact workout
schema. An agent that only has the app URL can read those and self-onboard. The API is strict:
input is validated (`validateUpcomingSpec`) and malformed bodies return 400 with a `problems`
list — callers normalize to our schema, we don't guess at variant formats.

## Architecture

- Schema: `src/lib/server/db/schema.ts` (Drizzle). `set_volume` is a view;
  `workout_session.status` = `planned|active|completed`. Migrations live in `drizzle/`. Prod's
  migration table records only 0000-0008: 0009 onward reached prod through runtime bootstraps or by
  hand, as idempotent SQL, and 0009's foreign keys exist under Postgres default names (`*_fkey`).
  `npm run db:migrate` would add duplicate foreign keys, so apply a new migration's SQL directly
  until that's reconciled.
- Rate limits: Better Auth keeps its counters in the `rate_limit` table (`storage: 'database'`),
  production only, keyed by client IP (`x-forwarded-for`, set by Vercel) and path.
- Imports: `/api/import` and the MCP `import_workouts` take at most 500 workouts and 10,000 sets
  per request (`IMPORT_MAX_*` in `workout.ts`), and `/api/import` refuses bodies over 1 MB (413).
- Workout data/mutations: `src/lib/server/workout.ts` (scoped to the authed `user.id`).
  History reads: `src/lib/server/history.ts`.
- Auth: `src/lib/server/auth.ts` (Better Auth: Discord + `bearer` + `deviceAuthorization`).
  Session resolved into `locals` in `hooks.server.ts`; `/api/auth/*` owned by Better Auth.
  Device pairing: only clients in `DEVICE_CLIENTS` (`src/lib/server/device.ts`, today just
  `lift-cli`) may start it, codes last 15 minutes, and `/device` shows the client from the stored
  request before the user approves. The token it returns is a full session.
  `better-auth` is pinned to `~1.6`. Version 1.7 drops the `mcp` plugin for `@better-auth/mcp`,
  which uses new tables and hashed tokens, and every live claude.ai connector's grant sits in
  the 1.6 tables (`oauth_application`, `oauth_access_token`). Moving to 1.7 needs a planned
  migration of those grants, not an `npm update`.
- MCP: `src/routes/mcp/+server.ts` on `mcp-handler` 2 (MCP SDK v2, stateless). Tools register
  through the local `tool()` helper, which hands each handler typed args and the authed user id.
  `mcp-stdio.mjs` still uses `@modelcontextprotocol/sdk` 1.x as a client.
- MCP scopes: every tool declares `read` or `write` and needs `lift.read` or `lift.write`. A new
  tool must pick one. A missing scope answers 403 `insufficient_scope`. Device-grant session
  tokens hold both. Connectors registered before `SCOPES_ENFORCED_AT` (`src/lib/server/scopes.ts`)
  hold only OIDC scopes and keep full access, so don't remove that rule while they're live.
- Cross-site requests: `crossSiteRefusal` (`src/lib/server/crossSite.ts`) runs first in
  `hooks.server.ts`. A write from another origin, or a form-type write with no Origin, gets 403.
  A write to a JSON API (`/api/*` outside `/api/auth`, `/mcp`, `*/api`) with a non-JSON body gets
  415. A write with no body passes. Exempt from the origin rule: `/mcp` (bearer only) and the
  OAuth endpoints that servers call without an Origin (`/api/auth/mcp/token`, `.../register`,
  `/api/auth/device/code`, `.../token`). SvelteKit's own check stays off in `vite.config.ts`
  because it runs before hooks and can't exempt the token endpoint claude.ai refreshes through.
  A new server-to-server endpoint goes on that list.
- Hosts: lift answers on `lift.weathertop.dev` (the one to share) and `lift-cyan.vercel.app`.
  Both live claude.ai connectors were added on lift-cyan and still call it, so it stays in
  `baseURL.allowedHosts`. Discovery, the device page link, and the MCP `resource` all follow the
  request's host (`protectedResourceMetadata` in `hooks.server.ts`).
- MCP consent: `hooks.server.ts` adds `prompt=consent` to `/api/auth/mcp/authorize` until the user
  has approved that client for the requested scopes, which sends them to `/oauth/consent`. The
  page shows the client name and the host the code goes to. Without the gate, Better Auth hands a
  code to any registered client's redirect URI with no screen.
- Agent API: `src/routes/api/workouts/+server.ts` + `src/routes/api/exercises/+server.ts`.
- Exercise tags: `exercise.primary_muscle`, `secondary_muscles` (jsonb array), `force`
  (`push|pull|static`), and `mechanic` (`compound|isolation`) use free-exercise-db's 17 muscle
  names. `scripts/backfill-exercise-tags.mjs` fills them on an existing catalog from
  free-exercise-db and from the vault registry (`scripts/vault-movements.mjs`, which holds the
  hand-written tags); `db:seed` writes them for a fresh one. Basketball and imported custom rows
  have no tags.
- Muscle taxonomy: `src/lib/muscles.ts` (client and server) holds the Big-6, each group's specific
  muscles, display labels, and search synonyms. `BIG6_CASE` in `dashboard.ts` still decides set
  counting, and `muscles.test.ts` fails if the two disagree.
- Exercise search: `src/lib/exerciseQuery.ts` parses and ranks (query, `group`, `muscle`, `force`,
  `sort=used|name`) over `loadCatalog(userId)` in `server/exercises.ts`, which reads the whole
  catalog with the user's usage in one query. `/api/exercises`, the MCP `search_exercises` tool,
  and the 422 suggestions run it on the server. The picker (`AddExerciseSheet.svelte`) loads the
  catalog once and runs it on the phone, so chips need no round trip. Its adds go through
  `addExercise` one at a time. "New workout" on `/workout` is `getOrCreateCurrentSession`.
- Meal log (macros): `src/lib/server/meals.ts` → `/api/meals` (+ `[id]` PATCH/DELETE), MCP
  `log_meals`/`get_meals`/`update_meal`/`delete_meal`. `/meals` is the overview (14 days and 4
  weeks of protein, `getNutritionOverview`); each day's full log is `/meals/[date]`. **The agent
  estimates the macros** — there is no food database here; lift stores the user's raw words next
  to the agent's numbers and totals the day. `meal.batch_id` is a stub for prepped-batch
  reconciliation (deferred, nothing writes it). Quick log is the exception, where lift has Claude
  do the estimating (next items).
- Quick log: the input on `/meals` and `/meals/[date]` posts `{ kind: "nutrition", text, date }` to
  `/api/quick-logs`, which stores a `quick_log` row (the user's words and the day). The prompt
  (`nutritionPrompt`), the result's JSON Schema (`NUTRITION_SCHEMA`), and its check
  (`checkNutrition`: 0-5,000 kcal, 0-500 g per macro) live in `src/lib/server/quickLog.ts`. A done
  result becomes `meal` rows with `source 'agent'` and `meal.quick_log_id`, after the day's existing
  meals. `quick_log.status` stores `pending`, `done`, or `failed`, and
  `POST /api/quick-logs/:id/retry` starts a failed log over. While a log waits, the page polls
  `GET /api/quick-logs?date=` every 3 seconds. The API is left out of `static/llms.txt`, because
  agents estimate macros themselves and use `/api/meals`. A second kind (such as `workout`) goes in
  `QuickLogKind`, `WorkKind`, `QUICK_LOG_KINDS`, and `KINDS`, with a handler in `HANDLERS` in
  `work.ts`.
- Quick log with `ANTHROPIC_API_KEY`: lift stores the log without a work item, answers, and then asks
  Claude itself under `waitUntil` (`askClaude` in `src/lib/server/claude.ts`: Sonnet 5.6, low effort,
  one retry, 110 seconds at most). A failure stores a line from `FAILURES`, never the API's words,
  which go to the server log. `result.startedAt` marks the attempt: a pending log with no work item
  reads as `failed` 2 minutes after it, so keep the attempt's limit under that. The key pays for every
  user, so each gets `DAILY_ESTIMATES` (40) a day, retries included, counted in one `rate_limit` row
  per user and day. Better Auth deletes `rate_limit` rows with an old `last_request`, so that row's is
  set 2 days ahead.
- Quick log without the key: the same statement that stores the log queues a `nutrition` work item
  for Liam's PC (next item). A pending log reads as `processing` while its item holds a live lease.
- Work contract: `src/lib/server/work.ts` and `/api/work/**` are lift's side of isengard's
  `docs/decisions/2026-12-01-claude-work.md`, ported from lookout. The runner on Liam's PC (the
  `schedule` repo) leases items with `Authorization: Bearer $WORK_TOKEN`, runs `claude -p` with no
  tools, and posts the result back. Every endpoint answers 404 without the token. Leases last 15
  minutes, a lost lease answers 409, an invalid result answers 422 and spends an attempt, a `/fail`
  with `quota: true` spends none, and the third spent attempt parks the item as `failed`. Each
  `work_items.kind` has a handler in `HANDLERS` (`check`, `apply`, `parked`). The runner's posts
  are JSON with no Origin, so `crossSiteRefusal` lets them through without an exemption.
- Tests that need SQL run on pglite: `vi.mock('./db', () => import('./db/testDb'))`, then
  `migrateTestDb()` applies the journaled migrations and 0015. See `work.test.ts`.
- Reference CLI: `scripts/lift-agent.mjs`.

See the vault for product context: `projects/workout-tracker/` (brief, plan, agent-integration spec).
