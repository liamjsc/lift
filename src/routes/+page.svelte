<script lang="ts">
	import { enhance } from '$app/forms';
	import MuscleBars from '$lib/components/MuscleBars.svelte';
	import TargetTrack from '$lib/components/TargetTrack.svelte';
	import TrendChart from '$lib/components/TrendChart.svelte';
	import FrequencyCalendar from '$lib/components/FrequencyCalendar.svelte';

	let { data, form } = $props();
	const d = $derived(data.dashboard);
	const t = $derived(data.trends);

	let showTrack = $state(false);
	let starring = $state(false);

	// Muscle hue per group lives in the design tokens; reference it by CSS variable.
	const hue = (group: string) => `var(--muscle-${group.toLowerCase()})`;
	function hueOf(group: string | null): string {
		return group ? hue(group) : 'var(--molten)';
	}
	function unitOf(metric: 'volume' | 'reps'): string {
		return metric === 'volume' ? 'lb' : 'reps';
	}
	function fmtVolume(v: number): string {
		return v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v));
	}

	let firstName = $derived((data.name || '').split(/\s+/)[0]);

	// Today's fuel (2026-09-09) — protein first, calories second, nothing else. The recent overview
	// lives at /meals and each day's meals at /meals/[date]; this card is a glance, not a dashboard.
	const n = $derived(data.nutrition.totals);
	const nt = $derived(data.nutritionTargets);
	const fuelPct = (v: number, max: number) => `${Math.min(100, Math.round((v / max) * 100))}%`;
	const fmtG = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

	function weekLabel(monday: string): string {
		const [y, m, dd] = monday.split('-').map(Number);
		const start = new Date(y, m - 1, dd);
		const end = new Date(y, m - 1, dd + 6);
		const f = (dt: Date) => dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
		return `${f(start)} – ${f(end)}`;
	}
</script>

<svelte:head>
	<title>lift</title>
</svelte:head>

<main>
	{#if !data.hasHistory}
		<section class="card onboard">
			<div class="eyebrow">Get started</div>
			<h2 class="ob-title">Set up your training with Claude</h2>
			<p class="ob-body">
				lift is driven by your Claude — it imports your history, builds your plan, and keeps it
				progressing. Connect it once and tell it what you want:
			</p>
			<a class="btn btn--primary btn--block" href="/connect">How to connect →</a>
			<p class="ob-note muted">
				Two minutes: add the lift connector in Claude, sign in, then say <em>“set up my workouts in
				lift.”</em> It does the rest — no forms, no reformatting.
			</p>
		</section>
	{/if}

	<section class="week card">
		<div class="weekhead">
			<div>
				<div class="eyebrow">This week</div>
				<h1 class="page-title">{firstName || 'Your training'}</h1>
			</div>
			<span class="range num">{weekLabel(d.weekStart)} · {d.totalSets} sets</span>
		</div>
		<MuscleBars rings={d.rings} />
	</section>

	<a class="btn btn--primary btn--block start" href="/workout">▸ Start today’s lift</a>

	<!-- Today's fuel — protein vs target, calories under it. Recent days at /meals. -->
	<a class="card fuel" href="/meals">
		<div class="fhead">
			<span class="label">Today’s fuel</span>
			<span class="fmore">{n.meals ? `${n.meals} logged` : 'Nothing logged'} ›</span>
		</div>
		<div class="frow">
			<span class="fbig num" class:hit={n.proteinG >= nt.proteinG.min}>
				{fmtG(n.proteinG)}<span class="funit">g protein</span>
			</span>
			<span class="ftgt num">/{nt.proteinG.min}–{nt.proteinG.max}</span>
		</div>
		<div class="ftrack">
			<div
				class="ffill"
				class:hit={n.proteinG >= nt.proteinG.min}
				style:width={fuelPct(n.proteinG, nt.proteinG.max)}
			></div>
		</div>
		<div class="fcal num">
			{n.calories.toLocaleString()}<span class="ftgt">
				/{nt.calories.min.toLocaleString()}–{nt.calories.max.toLocaleString()} kcal</span
			>
		</div>
	</a>

	<!-- PROGRESS — the main view (2026-08-17). One measure per group: working sets per week
	     against the weekly target, plus hoops as sessions per week. Below it, the two sections
	     that used to live on /progress: Frequency, then Favorite Lifts (6 months). -->
	<section class="progress">
		<div class="proghead">
			<h2 class="section-title">Progress · 12 weeks</h2>
			<span class="legend">
				<span class="key hit"></span>at target
				<span class="key over"></span>over
				<span class="key miss"></span>under
			</span>
		</div>

		<div class="tracks card">
			{#each d.series as s (s.group)}
				{@const now = s.sets[s.sets.length - 1] ?? 0}
				<article class="track" style:--accent={hue(s.group)}>
					<div class="thead">
						<h3 class="tname">{s.group}</h3>
						<span class="hits num" class:strong={s.weeksHit >= s.weeksCounted * 0.7}>
							hit {s.weeksHit}/{s.weeksCounted}
						</span>
						<span class="now num" class:done={now >= s.target}>
							{now}<span class="tgt">/{s.target}</span>
						</span>
					</div>
					<TargetTrack weeks={d.weeks} values={s.sets} target={s.target} color={hue(s.group)} />
				</article>
			{/each}

			{#each d.activities as a (a.type)}
				{@const now = a.sessions[a.sessions.length - 1] ?? 0}
				<article class="track activity" style:--accent="var(--activity)">
					<div class="thead">
						<h3 class="tname">{a.type}</h3>
						<span class="hits num">{a.total} in 12 wks</span>
						<span class="now num">{now}<span class="tgt">&nbsp;this wk</span></span>
					</div>
					<TargetTrack weeks={d.weeks} values={a.sessions} color="var(--activity)" />
				</article>
			{/each}
		</div>
		<p class="foot muted">
			Sets per week — the same count as the bars above. Freeform sessions count 3 per group;
			hoops counts sessions, not sets.
		</p>
	</section>

	<!-- Frequency (moved from /progress, 2026-08-17; sits above Favorite Lifts per Liam, 2026-08-18) -->
	<section>
		<h2 class="section-title">Frequency</h2>
		<div class="card">
			<FrequencyCalendar weeks={t.weeks} days={t.days} today={data.today} />
		</div>
	</section>

	<!-- Favorite Lifts (formerly "Trends"): starred exercises over ~6 months, weekly totals —
	     volume for loaded lifts, reps for bodyweight moves. This is where load progression shows. -->
	<section class="charts">
		<div class="trendhead">
			<h2 class="section-title">Favorite lifts · 6 months</h2>
			<button class="trackbtn" onclick={() => (showTrack = !showTrack)}>
				{showTrack ? '× Close' : '☆ Track a lift'}
			</button>
		</div>
		{#if showTrack}
			<form
				class="card trackform"
				method="POST"
				action="?/star"
				use:enhance={() => {
					starring = true;
					return async ({ result, update }) => {
						starring = false;
						if (result.type === 'success') showTrack = false;
						await update();
					};
				}}
			>
				<label>
					<span>Exercise</span>
					<input name="name" list="performed-exercises" placeholder="Bench press" required />
				</label>
				<datalist id="performed-exercises">
					{#each data.exercises as e (e.id)}<option value={e.name}></option>{/each}
				</datalist>
				<button class="btn btn--primary" type="submit" disabled={starring}>
					{starring ? 'Starring…' : '★ Star it'}
				</button>
				{#if form?.problems}
					<p class="err">{form.problems.join(' · ')}</p>
				{/if}
			</form>
		{/if}
		{#if t.starred.length === 0}
			<div class="card hint">
				<p>
					No favorite lifts yet — tap <strong>☆ Track a lift</strong> above and its weekly totals
					chart here.
				</p>
			</div>
		{:else}
			{#each t.starred as ex (ex.exerciseId)}
				<div class="card trend" style:--hue={hueOf(ex.group)}>
					<div class="xhead">
						<div class="xleft">
							<form
								method="POST"
								action="?/unstar"
								use:enhance={() => {
									return async ({ update }) => {
										await update();
									};
								}}
							>
								<input type="hidden" name="exerciseId" value={ex.exerciseId} />
								<button class="unstar" type="submit" aria-label={`Untrack ${ex.name}`} title="Untrack">
									★
								</button>
							</form>
							<a class="xname" href={`/history/exercise/${ex.exerciseId}`}>{ex.name} ›</a>
						</div>
						<span class="xlatest num">
							{fmtVolume(ex.latest)}
							<span class="xunit">{unitOf(ex.metric)}/wk</span>
						</span>
					</div>
					<TrendChart
						weeks={t.weeks}
						values={ex.values}
						color={hueOf(ex.group)}
						unit={unitOf(ex.metric)}
					/>
				</div>
			{/each}
		{/if}
	</section>

	<a class="loglink" href="/progress">Session log ›</a>
</main>

<style>
	main {
		max-width: var(--maxw);
		margin: 0 auto;
		padding: var(--sp-4) var(--sp-3) calc(var(--sp-6) + env(safe-area-inset-bottom));
		display: flex;
		flex-direction: column;
		gap: var(--sp-4);
	}
	.onboard {
		border: 1px solid color-mix(in srgb, var(--molten) 40%, var(--steel));
	}
	.ob-title {
		margin: 0.15rem 0 0.4rem;
		font-family: var(--font-display);
		font-weight: 600;
		font-size: var(--text-xl);
		color: var(--chalk);
	}
	.ob-body {
		margin: 0 0 var(--sp-3);
		font-size: var(--text-sm);
		color: var(--chalk-dim);
	}
	.ob-note {
		margin: var(--sp-3) 0 0;
		font-size: var(--text-xs);
	}
	.weekhead {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--sp-2);
		flex-wrap: wrap;
		margin-bottom: var(--sp-4);
	}
	.range {
		font-size: var(--text-sm);
		color: var(--chalk-dim);
		font-weight: 600;
		align-self: flex-end;
	}
	.start {
		margin-top: calc(-1 * var(--sp-1));
	}

	/* ---- Today's fuel (2026-09-09) ---- */
	.fuel {
		display: block;
		text-decoration: none;
		color: inherit;
	}
	.fhead {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--sp-3);
	}
	.fmore {
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.08em;
		font-size: var(--text-xs);
		color: var(--chalk-dim);
	}
	.frow {
		display: flex;
		align-items: baseline;
		gap: var(--sp-2);
		margin-top: var(--sp-2);
	}
	.fbig {
		font-size: var(--text-xl);
		font-weight: 600;
		color: var(--chalk); /* the number is the hero even when it's short of target */
		line-height: 1.1;
	}
	.fbig.hit {
		color: var(--success);
	}
	.funit {
		font-size: var(--text-sm);
		color: var(--chalk-dim);
		margin-left: 0.3rem;
	}
	.ftgt {
		font-size: var(--text-sm);
		color: var(--chalk-faint);
	}
	.ftrack {
		height: 8px;
		margin-top: var(--sp-2);
		background: var(--surface-2);
		border-radius: var(--r-pill);
		overflow: hidden;
	}
	.ffill {
		height: 100%;
		background: var(--success);
		opacity: 0.42; /* under target — opacity carries it, no second accent */
		border-radius: var(--r-pill);
		transition: width 0.45s var(--ease);
	}
	.ffill.hit {
		opacity: 1;
	}
	.fcal {
		margin-top: var(--sp-2);
		font-size: var(--text-sm);
		color: var(--chalk-dim);
	}

	/* ---- Progress · 12 weeks ---- */
	.proghead {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--sp-2);
		flex-wrap: wrap;
		margin: 0 var(--sp-1) var(--sp-2);
	}
	.section-title {
		padding: 0 var(--sp-1);
	}
	/* a title that stands alone above a card needs the air; the ones inside a head row don't */
	section > .section-title {
		margin: 0 0 var(--sp-2);
	}
	.legend {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		color: var(--chalk-faint);
	}
	.key {
		width: 9px;
		height: 9px;
		border-radius: 2px;
		display: inline-block;
		background: var(--chalk-dim);
	}
	/* neutral ramp on purpose — the encoding is opacity/brightness of the GROUP's own hue,
	   so the legend must not borrow one group's color and read as that group */
	.key.hit {
		background: var(--chalk-dim);
	}
	.key.over {
		background: var(--chalk);
	}
	.key.miss {
		background: color-mix(in srgb, var(--chalk-dim) 42%, transparent);
	}
	.legend .key:not(:first-child) {
		margin-left: 0.5rem;
	}
	.tracks {
		display: flex;
		flex-direction: column;
		gap: var(--sp-4);
		padding: var(--sp-4) var(--sp-3);
	}
	.track {
		border-left: 3px solid var(--accent);
		padding-left: var(--sp-3);
	}
	.thead {
		display: flex;
		align-items: baseline;
		gap: var(--sp-2);
		margin-bottom: 0.15rem;
	}
	.tname {
		margin: 0;
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.06em;
		font-weight: 600;
		font-size: var(--text-base);
		color: var(--chalk);
	}
	.hits {
		font-size: var(--text-xs);
		color: var(--chalk-faint);
		white-space: nowrap;
	}
	/* the one-glance answer to "am I consistent in this group?" */
	.hits.strong {
		color: var(--success);
	}
	.now {
		margin-left: auto;
		font-size: var(--text-base);
		font-weight: 800;
		color: var(--chalk);
		white-space: nowrap;
	}
	.now.done {
		color: var(--success);
	}
	.now .tgt {
		color: var(--chalk-dim);
		font-weight: 600;
		font-size: var(--text-xs);
	}
	.foot {
		margin: var(--sp-2) var(--sp-1) 0;
		font-size: var(--text-xs);
		color: var(--chalk-faint);
	}

	/* ---- Favorite lifts ---- */
	.charts {
		display: flex;
		flex-direction: column;
		gap: var(--sp-3);
	}
	.trendhead {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--sp-2);
	}
	.trackbtn {
		font-family: var(--font-display);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		font-size: var(--text-sm);
		color: var(--chalk-dim);
		background: none;
		border: 1px solid var(--steel);
		border-radius: var(--r-sm);
		padding: 0.35rem 0.7rem;
		min-height: var(--tap);
	}
	.trackbtn:active {
		background: var(--surface-2);
	}
	.trackform {
		display: flex;
		flex-direction: column;
		gap: var(--sp-3);
	}
	.trackform label {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
	}
	.trackform label span {
		font-family: var(--font-display);
		font-size: var(--text-xs);
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: var(--chalk-dim);
		font-weight: 600;
	}
	.trackform input {
		background: var(--surface-2);
		border: var(--border);
		border-radius: var(--r-sm);
		color: var(--chalk);
		padding: 0.55rem 0.7rem;
		font-size: var(--text-md, 1rem);
		min-height: var(--tap);
		width: 100%;
	}
	.trend {
		border-left: 3px solid var(--hue);
	}
	.xhead {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: var(--sp-2);
		margin-bottom: var(--sp-2);
	}
	.xleft {
		display: flex;
		align-items: center;
		gap: 0.15rem;
		min-width: 0;
	}
	.unstar {
		background: none;
		border: none;
		color: var(--chalk-dim);
		font-size: 1.05rem;
		line-height: 1;
		padding: 0 0.4rem 0 0;
		min-height: var(--tap);
		min-width: var(--tap);
	}
	.unstar:active {
		color: var(--chalk-faint);
	}
	.xname {
		font-family: var(--font-display);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--chalk);
		text-decoration: none;
		min-height: var(--tap);
		display: inline-flex;
		align-items: center;
	}
	.xname:active {
		color: var(--chalk-dim);
	}
	.xlatest {
		font-size: var(--text-lg);
		font-weight: 800;
		color: var(--chalk);
		white-space: nowrap;
	}
	.xunit {
		font-size: var(--text-xs);
		color: var(--chalk-dim);
		font-weight: 600;
	}
	.hint p {
		margin: 0;
		color: var(--chalk-dim);
		font-size: var(--text-sm);
	}
	.err {
		margin: 0;
		color: var(--danger);
		font-size: var(--text-sm);
	}
	.loglink {
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.06em;
		font-size: var(--text-sm);
		font-weight: 600;
		color: var(--chalk-dim);
		text-decoration: none;
		text-align: center;
		min-height: var(--tap);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border: var(--border);
		border-radius: var(--r-md);
	}
	.loglink:active {
		background: var(--surface-2);
	}
</style>
