# lift — Design System ("Iron & Chalk")

**This is the source of truth for how lift looks and feels. All UI references and adheres to it.**
Tokens live in [`src/app.css`](../src/app.css); this doc explains the intent so choices stay
coherent as the app grows. When you build or change a screen, derive every color, size, and type
decision from the tokens here — don't introduce ad-hoc hex values or font sizes.

> New UI checklist: use `var(--token)` (never raw hex), numbers get `.num` (mono + tabular),
> headings/labels/buttons use the **display** face, one molten accent per view, ≥48px tap targets,
> visible focus, reduced-motion respected. Then screenshot it (`/lift-browser` skill) and look.

---

## 1. Direction

lift is a strength-training app used **one-handed, on the gym floor, often in dim light**. The
identity is drawn from that world: **cast iron, chalk, bumper plates, the stamped numbers on a
weight**. Dark and glanceable, not a generic dashboard.

- **Mood:** industrial, confident, utilitarian. Quiet structure, one hot accent.
- **The one risk / signature:** numbers are **stamped in mono**, treated like the markings on a
  plate — the data is the hero, and it reads as equipment, not spreadsheet.
- **Spend boldness in one place:** the molten-orange accent marks the single primary action on a
  screen (Start a lift, complete a set). Everything else stays charcoal + chalk.

Deliberately **not** the three AI defaults (cream + serif + terracotta; near-black + acid-green;
broadsheet hairlines). Iron is dark, but the accent is molten orange (heated steel), never neon.

---

## 2. Color

Charcoal is **warm** (toward iron), never blue-grey. Text is **chalk** (warm off-white), never pure
white. One accent: **molten**.

| Token | Hex | Use |
|---|---|---|
| `--iron-900` | `#121317` | deepest, behind everything |
| `--bg` | `#15161A` | app background |
| `--surface` | `#1C1E24` | cards, raised panels |
| `--surface-2` | `#23262D` | inputs, empty bars, nested wells |
| `--steel` | `#2A2C33` | borders, ring tracks, dividers |
| `--steel-2` | `#3A3D46` | stronger hairline, bodyweight bars |
| `--chalk` | `#ECE7DE` | primary text |
| `--chalk-dim` | `#9A988F` | secondary text, labels |
| `--chalk-faint` | `#6E6C65` | tertiary, disabled |
| `--molten` | `#FF5A1F` | **the** accent — primary action, brand |
| `--molten-press` | `#E24A12` | molten button :active |
| `--molten-ink` | `#1A0E08` | text/icon on a molten fill |
| `--success` | `#4FB477` | target met, completed |
| `--danger` | `#F0617F` | destructive, errors |

**Muscle hues** (informational — they encode *which group*, so they're allowed to be many; kept
desaturated to sit on iron): `--muscle-chest` `#FF6B3D`, `--muscle-back` `#5B8DEF`,
`--muscle-shoulders` `#E0A53B`, `--muscle-arms` `#C77DFF`, `--muscle-legs` `#4FB477`,
`--muscle-core` `#F0617F`. Reference by group: `var(--muscle-{group-lowercased})`.

---

## 3. Typography

Three faces, three jobs. Never use a system/Inter/Arial default for headings.

- **Display — Oswald** (condensed). Headings, eyebrows, section titles, labels, **buttons**, nav,
  exercise names. Always a little **uppercase + letterspaced** for the labels/eyebrows. This carries
  the industrial personality. Token: `--font-display`.
- **Body — Barlow.** Prose, descriptions, helper text. Token: `--font-body`.
- **Mono — JetBrains Mono.** **Every number and data value** — weights, reps, set counts, dates,
  volume. Add the `.num` class (mono + `tabular-nums`) so columns align. This is the signature.
  Token: `--font-mono`.

**Scale** (`--text-xs`→`--text-2xl`: `.72 / .8 / .95 / 1.15 / 1.45 / 1.85 rem`). Helper classes:
`.eyebrow` (molten, uppercase, wide track), `.page-title` (display, xl), `.section-title` (display,
uppercase), `.label` (display, dim, uppercase), `.muted` (dim text), `.num` (mono).

Big numerals (ring counts, hero stats) go larger per-component but always mono.

---

## 4. Spacing, radii, layout

- **Spacing** `--sp-1..6` = `.25 / .5 / .75 / 1 / 1.5 / 2 rem`. Use tokens, not magic numbers.
- **Radii** `--r-sm` 8 · `--r-md` 12 · `--r-lg` 16 · `--r-pill`. Cards are `--r-lg`, buttons `--r-md`.
- **Content column** `--maxw` (32rem), centered; pages pad `--sp-3/4` and add
  `env(safe-area-inset-bottom)`.
- **Borders** `var(--border)` = 1px `--steel`. Dark UI separates with surface steps + hairlines,
  not shadows — avoid heavy drop shadows.

---

## 5. Components (classes in `app.css`)

- **`.card`** — `--surface` + `--border` + `--r-lg`. The default container. A progress/category card
  may carry a 3px `border-left` in its muscle hue.
- **`.btn`** — display face, uppercase, ≥48px, `--r-md`. **`.btn--primary`** = molten fill +
  `--molten-ink` (the one bold action). **`.btn--block`** = full width. Default `.btn` = outline on
  surface for secondary actions.
- **`AppHeader.svelte`** — the shared top bar (brand + nav + sign-out). **Use it on every authed
  screen** instead of re-rolling a header, so nav is identical everywhere. `active` highlights the
  tab (molten underline); `showNav={false}` for focused screens.
- **`MuscleRing` / `MuscleBars`** — dashboard primitives; both read muscle hue via CSS var and use
  `.num` for values. (Ring number is centered with `align-items:center` — never `baseline`.)
- **`TargetTrack`** — the home Progress track: weekly sets per group, scale anchored to the TARGET
  (dashed `--chalk-dim` line at a fixed height) rather than to the data. At/above target = hue at
  full opacity; below = same hue at 0.42; the part above the line = hue mixed 45% with `--chalk`,
  so exceeding reads as overflow. Never invent a second accent for "good" — opacity carries it.

---

## 6. Motion

Restrained. Ring fills ease in (`--ease`, ~0.45s). Buttons nudge 1px on `:active`. One orchestrated
page-load reveal is welcome; scattered micro-animations are not. Always honor
`prefers-reduced-motion` (handled globally in `app.css`).

---

## 7. Voice & copy

Write from the user's side of the screen, active voice, sentence case, no filler. An action keeps
its name through the flow (the button says **Start today's lift**, the screen it opens says it too).
Empty states invite action ("No workout queued — add an exercise, or ask your agent to plan one"),
errors say what happened and how to fix it, never apologize. Numbers are facts — present them plainly
("3.6k lb", "12 reps"), let the mono type do the talking.

---

## 8. Working on the design

1. Build with tokens; if you need a value that isn't a token, add a token (don't inline a hex).
2. Keep one molten accent per view — if two things shout, demote one.
3. **Screenshot and look** before calling it done — use the `lift-browser` skill (it can load authed
   pages). A picture catches alignment/contrast bugs the code hides.
4. Note anything you tried/rejected here so the next pass doesn't relitigate it.
