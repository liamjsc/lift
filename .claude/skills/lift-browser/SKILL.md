---
name: lift-browser
description: Open and screenshot the live lift app, authenticated as the linked user, to visually verify a change. Use when working on the lift repo and asked to "see the app", "open the dashboard/workout/progress screen", "screenshot lift", or to confirm a UI change rendered in production. Composes the general `browser` skill with lift's base URL and bearer auth.
---

# lift-browser

Visually verify the **lift** app. This composes the general [`browser`](~/.claude/skills/browser)
screenshot engine with lift's specifics: the prod base URL and **bearer auth from the linked agent
token**, so authenticated pages render *as the signed-in user* without the Discord click-through.

## Prereqs
- The general `browser` skill is set up (Playwright installed in `~/.claude/skills/browser`; see its
  SKILL.md). If `node_modules` is missing there, install it first.
- The lift agent is linked on this host → `~/.config/lift/credentials` holds `{ token, base }`
  (created by `scripts/lift-agent.mjs link`). Without it, only public routes (`/login`, `/api`,
  `/llms.txt`) render; authed routes redirect to `/login`.

## Use it
```sh
.claude/skills/lift-browser/lift-shot.sh [route] [out.png]
```
Then **Read** the output PNG to view the page. Write PNGs to the session scratchpad, not the repo.

Why auth works: `hooks.server.ts` resolves the session from the `Authorization: Bearer` header on
page loads (Better Auth bearer plugin), so attaching the agent token authenticates a normal
navigation — no cookie or OAuth round-trip needed.

### Routes
- `/` — dashboard (Big-6 weekly set rings + 12-week progress) **[authed]**
- `/workout` — active-workout screen **[authed]**
- `/progress` — Progress (starred-lift weekly trends + frequency calendar + session log; `/history` redirects here) **[authed]**
- `/history/[id]`, `/history/exercise/[id]` — session / exercise detail **[authed]**
- `/login` — Discord sign-in **[public]**
- `/api`, `/llms.txt` — agent self-description / guide **[public]**

### Examples
```sh
SCRATCH=/path/to/scratchpad
.claude/skills/lift-browser/lift-shot.sh / "$SCRATCH/dashboard.png"        # dashboard, authed
.claude/skills/lift-browser/lift-shot.sh /workout "$SCRATCH/workout.png"   # workout screen
.claude/skills/lift-browser/lift-shot.sh /login "$SCRATCH/login.png"       # public login

# desktop viewport / extra flags pass through to the engine:
.claude/skills/lift-browser/lift-shot.sh / "$SCRATCH/wide.png" --width 1280 --height 800
```

## Notes
- Screenshot-based (navigate → capture → Read the image), not a live window.
- Targets prod (`lift-cyan.vercel.app`) by default — the `base` from the credentials file. To check
  a local `npm run dev`, pass a full `--url` straight to `~/.claude/skills/browser/shot.mjs` instead.
- This verifies the **deployed** app; remember Vercel auto-deploys `master`, so push first (or wait
  for the deploy) before screenshotting a just-made change.
