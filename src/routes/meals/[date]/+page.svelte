<script lang="ts">
	import QuickLog from '$lib/components/QuickLog.svelte';

	// One day of eating. Protein is the hero number (Liam's constraint is protein, not calories),
	// then calories, then carbs/fat as a quiet third line. Each meal shows its LABEL, the words
	// he actually said, and the agent's macro estimate — in that order, because the words are the
	// record and the numbers are an estimate of them.
	let { data } = $props();

	const day = $derived(data.day);
	const t = $derived(data.targets);

	function dayLabel(date: string): string {
		const [y, m, d] = date.split('-').map(Number);
		const dt = new Date(y, m - 1, d);
		return dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
	}
	const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
	const kcal = (n: number) => n.toLocaleString();

	// Bars are anchored to the TOP of the target range, with a marker at the bottom of it — the
	// same "reach the line, overflow is visible" idea as TargetTrack on home.
	const pct = (v: number, max: number) => `${Math.min(100, Math.round((v / max) * 100))}%`;
	const markAt = (min: number, max: number) => `${Math.round((min / max) * 100)}%`;
</script>

<svelte:head>
	<title>Meals · lift</title>
</svelte:head>

<main>
	<nav class="daynav">
		<a class="step" href="/meals/{data.prev}" aria-label="Previous day">‹</a>
		<div class="dlabel">
			<a class="eyebrow back" href="/meals">‹ Nutrition</a>
			<h1 class="page-title">{data.date === data.today ? 'Today' : dayLabel(data.date)}</h1>
		</div>
		{#if data.next}
			<a class="step" href="/meals/{data.next}" aria-label="Next day">›</a>
		{:else}
			<span class="step off" aria-hidden="true">›</span>
		{/if}
	</nav>

	<QuickLog date={data.date} logs={data.quickLogs} />

	<section class="card totals">
		<div class="row">
			<span class="label">Protein</span>
			<span class="big num" class:hit={day.totals.proteinG >= t.proteinG.min}>
				{fmt(day.totals.proteinG)}<span class="tgt">/{t.proteinG.min}–{t.proteinG.max} g</span>
			</span>
		</div>
		<div class="track">
			<div
				class="fill"
				class:hit={day.totals.proteinG >= t.proteinG.min}
				style:width={pct(day.totals.proteinG, t.proteinG.max)}
			></div>
			<span class="mark" style:left={markAt(t.proteinG.min, t.proteinG.max)}></span>
		</div>

		<div class="row second">
			<span class="label">Calories</span>
			<span class="mid num" class:hit={day.totals.calories >= t.calories.min}>
				{kcal(day.totals.calories)}<span class="tgt"
					>/{kcal(t.calories.min)}–{kcal(t.calories.max)}</span
				>
			</span>
		</div>
		<div class="track thin">
			<div
				class="fill"
				class:hit={day.totals.calories >= t.calories.min}
				style:width={pct(day.totals.calories, t.calories.max)}
			></div>
			<span class="mark" style:left={markAt(t.calories.min, t.calories.max)}></span>
		</div>

		<p class="split muted num">
			{fmt(day.totals.carbsG)}g carbs · {fmt(day.totals.fatG)}g fat · {day.totals.meals}
			{day.totals.meals === 1 ? 'meal' : 'meals'}
		</p>
		{#if day.totals.partial}
			<p class="split muted">Some meals have no estimate yet — the totals run low.</p>
		{/if}
	</section>

	{#if day.meals.length === 0}
		<section class="card empty">
			<p>Nothing logged for this day.</p>
			<p class="muted">
				Type what you ate above, or tell your agent — “ground beef burrito for lunch, three ice
				cream sandwiches after dinner” — and it lands here with the macros estimated.
			</p>
		</section>
	{:else}
		<ul class="meals">
			{#each day.meals as m (m.id)}
				<li class="card meal">
					<header>
						<span class="slot">{m.slot ?? 'Meal'}</span>
						{#if m.calories != null}<span class="kcal num">{kcal(m.calories)} kcal</span>{/if}
					</header>
					<p class="desc">{m.description}</p>
					{#if m.proteinG != null || m.carbsG != null || m.fatG != null}
						<p class="macros num">
							{#if m.proteinG != null}<span class="prot">{fmt(m.proteinG)}g protein</span>{/if}
							{#if m.carbsG != null || m.fatG != null}
								<span class="rest"
									>{[
										m.carbsG == null ? null : `${fmt(m.carbsG)}c`,
										m.fatG == null ? null : `${fmt(m.fatG)}f`
									]
										.filter(Boolean)
										.join(' · ')}</span
								>
							{/if}
						</p>
					{:else}
						<p class="macros muted">no estimate yet</p>
					{/if}
					{#if m.notes}<p class="notes muted">{m.notes}</p>{/if}
				</li>
			{/each}
		</ul>
	{/if}

	<p class="foot muted">
		Macros are an estimate of what you described — ask your agent to fix any that look wrong.
	</p>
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

	.daynav {
		display: grid;
		grid-template-columns: var(--tap) 1fr var(--tap);
		align-items: center;
		gap: var(--sp-2);
	}
	.dlabel {
		text-align: center;
	}
	.back {
		position: relative;
		display: inline-flex;
		align-items: center;
		min-height: var(--tap);
		margin-block: calc(var(--sp-4) * -1);
		padding: 0 var(--sp-3);
		text-decoration: none;
	}
	.step {
		font-family: var(--font-display);
		font-size: var(--text-xl);
		color: var(--chalk-dim);
		text-decoration: none;
		min-height: var(--tap);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border-radius: var(--r-md);
		border: var(--border);
	}
	.step.off {
		opacity: 0.3;
		border-color: transparent;
	}

	/* ---- day totals ---- */
	.totals {
		display: flex;
		flex-direction: column;
		gap: var(--sp-2);
	}
	.row {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--sp-3);
	}
	.row.second {
		margin-top: var(--sp-3);
	}
	.big {
		font-size: var(--text-2xl);
		font-weight: 600;
		color: var(--chalk); /* the number is the hero even when it's short of target */
		line-height: 1.1;
	}
	.mid {
		font-size: var(--text-lg);
		color: var(--chalk);
	}
	.big.hit,
	.mid.hit {
		color: var(--success);
	}
	.tgt {
		font-size: var(--text-sm);
		color: var(--chalk-faint);
		margin-left: 0.35rem;
	}
	.track {
		position: relative;
		height: 12px;
		background: var(--surface-2);
		border-radius: var(--r-pill);
		overflow: hidden;
	}
	.track.thin {
		height: 8px;
	}
	.fill {
		height: 100%;
		background: var(--success);
		opacity: 0.42; /* below target — same "opacity carries it" rule as TargetTrack */
		border-radius: var(--r-pill);
		transition: width 0.45s var(--ease);
	}
	.fill.hit {
		opacity: 1;
	}
	.mark {
		position: absolute;
		top: 0;
		bottom: 0;
		width: 2px;
		background: var(--chalk-dim);
		opacity: 0.65;
	}
	.split {
		margin: var(--sp-2) 0 0;
		font-size: var(--text-sm);
	}

	/* ---- the day's meals ---- */
	.meals {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: var(--sp-3);
	}
	.meal header {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--sp-3);
	}
	.slot {
		font-family: var(--font-display);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.12em;
		font-size: var(--text-sm);
		color: var(--chalk);
	}
	.kcal {
		font-size: var(--text-sm);
		color: var(--chalk-dim);
	}
	.desc {
		margin: var(--sp-2) 0 0;
		color: var(--chalk);
	}
	.macros {
		margin: var(--sp-2) 0 0;
		font-size: var(--text-sm);
		display: flex;
		gap: var(--sp-3);
		flex-wrap: wrap;
	}
	.prot {
		color: var(--chalk);
	}
	.rest {
		color: var(--chalk-faint);
	}
	.notes {
		margin: var(--sp-1) 0 0;
		font-size: var(--text-sm);
	}
	.empty p {
		margin: 0 0 var(--sp-2);
	}
	.foot {
		font-size: var(--text-xs);
		margin: 0;
		text-align: center;
	}
</style>
