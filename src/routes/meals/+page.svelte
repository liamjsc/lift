<script lang="ts">
	import QuickLog from '$lib/components/QuickLog.svelte';
	import type { NutritionDay } from '$lib/server/meals';

	// Recent eating at a glance: "am I hitting protein lately?" Protein is the hero, calories
	// ride along quietly, carbs and fat stay on the day view. Every day links to its full log.
	let { data } = $props();

	const o = $derived(data.overview);
	const t = $derived(o.targets);
	const nothingLogged = $derived([o.window, ...o.weeks].every((s) => s.loggedDays === 0));
	const processing = $derived(
		data.quickLogs.filter((log) => log.status === 'pending' || log.status === 'processing').length
	);

	function localDate(date: string): Date {
		const [y, m, d] = date.split('-').map(Number);
		return new Date(y, m - 1, d);
	}
	const dayLabel = (date: string) =>
		localDate(date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
	const initial = (date: string) =>
		localDate(date).toLocaleDateString(undefined, { weekday: 'narrow' });
	function weekLabel(monday: string): string {
		const start = localDate(monday);
		const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
		const f = (dt: Date) => dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
		return `${f(start)} – ${f(end)}`;
	}
	const fmtG = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
	const kcal = (n: number) => n.toLocaleString();
	const hit = (proteinG: number) => proteinG >= t.proteinG.min;

	// Same anchoring as the day view and TargetTrack: the scale tops out at the top of the
	// target band, so the line at its bottom sits at a fixed height and a full bar means "in band".
	const barPct = (proteinG: number) => Math.min(100, (proteinG / t.proteinG.max) * 100);
	const markFromTop = $derived(1 - t.proteinG.min / t.proteinG.max);

	function describe(d: NutritionDay): string {
		const when = d.date === data.today ? 'Today' : dayLabel(d.date);
		return d.totals
			? `${when}: ${fmtG(d.totals.proteinG)}g protein, ${kcal(d.totals.calories)} kcal`
			: `${when}: nothing logged`;
	}
</script>

<svelte:head>
	<title>Nutrition · lift</title>
</svelte:head>

<main>
	<header>
		<div class="eyebrow">Nutrition</div>
		<h1 class="page-title">Last {o.days.length} days</h1>
		{#if processing}
			<a class="pending" href="/meals/{data.today}"
				><span class="num">{processing}</span> {processing === 1 ? 'log' : 'logs'} processing today</a
			>
		{/if}
	</header>

	<QuickLog date={data.today} logs={data.quickLogs} />

	{#if nothingLogged}
		<section class="card empty">
			<p>Nothing logged in the last {o.weeks.length} weeks.</p>
			<p class="muted">
				Type what you ate above, or tell your agent — “ground beef burrito for lunch, three ice
				cream sandwiches after dinner” — and it lands here with the macros estimated.
			</p>
		</section>
	{:else}
		<section class="card recent">
			{#if o.window.avgProteinG != null && o.window.avgCalories != null}
				<p class="headline">
					<span class="hero num" class:hit={hit(o.window.avgProteinG)}
						>{fmtG(o.window.avgProteinG)}<span class="unit">g protein avg</span></span
					>
					<span class="sub num"
						>{kcal(o.window.avgCalories)} kcal avg · {o.window.hitDays}/{o.days.length} days hit</span
					>
				</p>
			{:else}
				<p class="headline sub">Nothing logged in the last {o.days.length} days.</p>
			{/if}

			<div class="strip" style:--mark-top={markFromTop}>
				{#each o.days as d (d.date)}
					<a class="col" href="/meals/{d.date}" aria-label={describe(d)} title={describe(d)}>
						<span class="bar">
							{#if d.totals}
								<span
									class="fill"
									class:hit={hit(d.totals.proteinG)}
									style:height="{barPct(d.totals.proteinG)}%"
								></span>
							{/if}
						</span>
						<span class="dow" class:today={d.date === data.today}>{initial(d.date)}</span>
					</a>
				{/each}
				<span class="mark" aria-hidden="true"></span>
			</div>
		</section>

		<section class="card weeks">
			<h2 class="section-title">By week</h2>
			<ul>
				{#each o.weeks as w (w.monday)}
					<li>
						<div class="wrow">
							<span class="range num">{weekLabel(w.monday)}</span>
							{#if w.avgProteinG != null}
								<span class="wprot num" class:hit={hit(w.avgProteinG)}>{fmtG(w.avgProteinG)}g</span>
							{:else}
								<span class="none">nothing logged</span>
							{/if}
						</div>
						{#if w.avgCalories != null}
							<div class="wmeta num">
								{kcal(w.avgCalories)} kcal · {w.loggedDays}/7 logged · {w.hitDays} hit
							</div>
						{/if}
					</li>
				{/each}
			</ul>
		</section>
	{/if}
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

	.pending {
		display: inline-block;
		margin-top: var(--sp-1);
		font-size: var(--text-sm);
		color: var(--chalk-dim);
		text-decoration: none;
	}

	/* ---- the 14-day window ---- */
	.headline {
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: var(--sp-1);
	}
	.hero {
		font-size: var(--text-2xl);
		font-weight: 600;
		line-height: 1.1;
		color: var(--chalk);
	}
	.hero.hit {
		color: var(--success);
	}
	.unit {
		font-family: var(--font-display);
		font-size: var(--text-sm);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.1em;
		color: var(--chalk-dim);
		margin-left: var(--sp-2);
	}
	.sub {
		font-size: var(--text-sm);
		color: var(--chalk-dim);
	}

	.strip {
		--plot: 96px;
		position: relative;
		display: grid;
		grid-template-columns: repeat(14, 1fr);
		gap: 2px;
		margin-top: var(--sp-4);
	}
	.col {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--sp-1);
		min-height: var(--tap);
		text-decoration: none;
		border-radius: var(--r-sm);
	}
	.bar {
		width: 70%;
		height: var(--plot);
		display: flex;
		align-items: flex-end;
		background: var(--surface-2);
		border-radius: 4px 4px 0 0;
		overflow: hidden;
		transition: background 0.15s var(--ease);
	}
	.col:hover .bar {
		background: var(--steel);
	}
	.fill {
		width: 100%;
		min-height: 3px; /* a logged day with no estimate still shows it was logged */
		background: var(--chalk-dim);
		border-radius: 4px 4px 0 0;
	}
	.fill.hit {
		background: var(--success);
	}
	.mark {
		position: absolute;
		left: 0;
		right: 0;
		top: calc(var(--plot) * var(--mark-top));
		border-top: 1px solid var(--chalk-dim);
		opacity: 0.65;
		pointer-events: none;
	}
	.dow {
		font-family: var(--font-display);
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--chalk-faint);
		padding-bottom: 2px;
	}
	.dow.today {
		color: var(--chalk);
		box-shadow: inset 0 -2px 0 var(--chalk);
	}

	/* ---- by week ---- */
	.weeks ul {
		list-style: none;
		margin: var(--sp-2) 0 0;
		padding: 0;
	}
	.weeks li {
		padding: var(--sp-3) 0;
		border-top: var(--border);
	}
	.weeks li:first-child {
		border-top: none;
	}
	.wrow {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--sp-3);
	}
	.range {
		font-size: var(--text-sm);
		color: var(--chalk);
	}
	.wprot {
		font-size: var(--text-lg);
		font-weight: 600;
		color: var(--chalk);
	}
	.wprot.hit {
		color: var(--success);
	}
	.none {
		font-size: var(--text-sm);
		color: var(--chalk-faint);
	}
	.wmeta {
		margin-top: var(--sp-1);
		font-size: var(--text-xs);
		color: var(--chalk-dim);
	}

	.empty p {
		margin: 0 0 var(--sp-2);
	}
</style>
