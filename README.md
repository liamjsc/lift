# lift

lift is a phone-first web app for logging strength workouts, coached by a Claude agent over MCP.
It runs at [lift.weathertop.dev](https://lift.weathertop.dev). Anyone can sign in with Discord.

At the gym you open the upcoming workout and tap through it, with every set pre-filled from your
plan. The agent reads what you logged and keeps the plan current. The plan is a set of workout
templates, each a list of sets × reps @ weight. When you beat a target cleanly, the agent raises
the weight. It also logs runs, games, and meals you describe in plain English. lift has no food
database, so the agent estimates the macros and lift stores your words next to its numbers.

## Stack

- SvelteKit 2 with Svelte 5 runes and TypeScript, deployed on Vercel.
- Postgres on Neon, through Drizzle ORM.
- Better Auth for Discord sign-in. It also acts as the OAuth 2.1 server for MCP clients and runs
  the device grant (RFC 8628) that pairs the CLI.
- An MCP server at `/mcp`, built on `mcp-handler` and the MCP TypeScript SDK. It has 23 tools.
- Vitest for the pure logic in `src/lib`.

## Connect an agent

Every path acts as one signed-in user and sees only that user's data.

**claude.ai, or any remote MCP client.** Add `https://lift.weathertop.dev/mcp` as a custom
connector. The client registers itself, you sign in with Discord, and lift shows a consent screen
that names the client and the site it sends you back to. Read tools need the `lift.read` scope,
and write tools need `lift.write`. The [connect page](https://lift.weathertop.dev/connect) walks
through it.

**Claude Code, or another local MCP client.** `mcp-stdio.mjs` is a stdio MCP server that forwards
every tool call to the hosted `/mcp`. On first run it prints a pairing link, and you approve it in
the browser. Clone this repo, run `npm install`, then add it to your client's config:

```json
{ "mcpServers": { "lift": { "command": "node", "args": ["/path/to/lift/mcp-stdio.mjs"] } } }
```

**Any agent with a shell.** `GET /llms.txt` is a guide written for agents, and `GET /api` is the
same contract as JSON. `scripts/lift-agent.mjs` pairs with one command and queues a workout from
a JSON file. It needs Node 18 or later and nothing else:

```sh
node scripts/lift-agent.mjs link                # pair once: open the link, click Approve
node scripts/lift-agent.mjs push workout.json   # set the upcoming workout
node scripts/lift-agent.mjs help                # the workout JSON schema and an example
```

Both CLIs save the token to `~/.config/lift/credentials` with mode `0600`.

## Develop

```sh
npm install
npm run dev     # dev server on http://localhost:5173
npm run check   # svelte-check and TypeScript
npm test        # Vitest
npm run build   # production build for Vercel
```

`.env` needs `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `DISCORD_CLIENT_ID`, and
`DISCORD_CLIENT_SECRET`. `APP_TZ` is optional and defaults to `America/Los_Angeles`. Discord's
callback is registered for `http://localhost:5173`.

Migrations are SQL files in `drizzle/`. `npm run db:generate` writes one from
`src/lib/server/db/schema.ts`. Read the schema note in [CLAUDE.md](CLAUDE.md) before you apply
one, because the migration journal and prod have drifted.

## Where things live

- `src/routes/mcp/+server.ts` has the MCP tools and the instructions the server sends the agent.
- `src/lib/server/` holds data access and the pure logic, such as `workout.ts`, `history.ts`,
  `meals.ts`, and `scopes.ts`.
- `src/hooks.server.ts` resolves the session, refuses cross-site writes, and puts the consent
  screen in front of MCP authorization.
- `src/routes/oauth/consent` and `src/routes/device` are the two approval screens.
- `docs/design-system.md` describes "Iron & Chalk", the app's design system.
- `scripts/` holds the agent CLI and the data scripts.
