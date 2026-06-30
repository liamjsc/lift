# lift

A mobile-first web app for tracking strength workouts. SvelteKit + Drizzle/Neon Postgres +
Better Auth (Discord). Deployed on Vercel.

## Develop

```sh
npm run dev            # dev server (auth callbacks are registered for http://localhost:5173)
npm run check          # type + svelte-check
npm run build          # production build (adapter-vercel)
npm run db:generate    # generate a Drizzle migration from schema.ts
npm run db:migrate     # apply migrations to DATABASE_URL
npm run db:seed        # seed the exercise catalog (idempotent)
npm run db:import      # import the markdown workout logs (idempotent)
```

Env (`.env`): `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `DISCORD_CLIENT_ID`,
`DISCORD_CLIENT_SECRET`. Optional: `APP_TZ` (default `America/Los_Angeles`).

## Agent CLI — queue a workout from a Claude session

A Claude session can set the user's **upcoming** workout via `scripts/lift-agent.mjs`
(standalone, Node 18+, no deps). Base URL via `$LIFT_URL` (default the prod alias); token
cached at `~/.config/lift/credentials`.

```sh
# one-time pairing: opens the browser, you click Approve (device-authorization grant)
node scripts/lift-agent.mjs link

# set the upcoming workout (then open /workout and tap Start)
node scripts/lift-agent.mjs push workout.json   # or: ... push -   (read JSON from stdin)
node scripts/lift-agent.mjs get                  # show current upcoming
node scripts/lift-agent.mjs clear                # clear it
```

`workout.json` shape (exercise names resolve via the catalog + aliases; unknown names return
422 with suggestions):

```json
{
  "title": "Push day",
  "replace": true,
  "exercises": [
    { "name": "Bench press", "sets": [ { "weight": 135, "reps": 8 }, { "weight": 135, "reps": 8 } ] },
    { "name": "Overhead press", "sets": [ { "weight": 95, "reps": 5 } ] }
  ]
}
```
