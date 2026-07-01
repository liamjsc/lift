<script lang="ts">
	import AppHeader from '$lib/components/AppHeader.svelte';

	let { data } = $props();
	const s = $derived(data.summary);

	function fmtDate(d: string): string {
		const [y, m, day] = d.slice(0, 10).split('-').map(Number);
		return new Date(y, m - 1, day).toLocaleDateString(undefined, {
			weekday: 'long',
			month: 'long',
			day: 'numeric'
		});
	}
	function fmtVolume(v: number): string {
		return v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v));
	}
	function topSetStr(ex: (typeof s.exercises)[number]): string {
		const t = ex.topSet;
		if (!t) return '—';
		const w = t.weight == null ? null : Number(t.weight);
		if (w != null && t.reps != null) return `${w} × ${t.reps}`;
		if (w != null) return `${w}`;
		if (t.reps != null) return `${t.reps} reps`;
		return '—';
	}
	// Trend label vs the previous session. est-1RM deltas are in lb; bodyweight deltas in reps.
	function upLabel(ex: (typeof s.exercises)[number]): string {
		const n = ex.delta ?? 0;
		return ex.metric === 'reps' ? `▲ ${n} rep${n === 1 ? '' : 's'}` : `▲ ${n} lb`;
	}
</script>

<svelte:head>
	<title>Workout complete — lift</title>
</svelte:head>

<AppHeader active="" />

<main>
	<header class="hero">
		<div class="eyebrow">Workout complete</div>
		<h1 class="page-title">{s.title ?? fmtDate(s.date)}</h1>
		<div class="submeta muted num">{fmtDate(s.date)}</div>
	</header>

	<section class="stats">
		<div class="stat">
			<span class="snum num">{fmtVolume(s.volume)}</span><span class="sunit">lb</span>
			<span class="slabel">Volume</span>
		</div>
		<div class="stat">
			<span class="snum num">{s.setCount}</span>
			<span class="slabel">Sets</span>
		</div>
		<div class="stat">
			<span class="snum num">{s.durationMin ?? '—'}</span><span class="sunit">{s.durationMin != null ? 'min' : ''}</span>
			<span class="slabel">Duration</span>
		</div>
	</section>

	{#if s.recordCount > 0}
		<div class="prbanner">
			🔥 {s.recordCount} personal record{s.recordCount === 1 ? '' : 's'} this session
		</div>
	{/if}

	<section class="exlist">
		<h2 class="section-title">Exercises · {s.exerciseCount}</h2>
		{#each s.exercises as ex (ex.exerciseId)}
			<a class="exrow" href={`/history/exercise/${ex.exerciseId}`}>
				<div class="exmain">
					<span class="exname">{ex.name}</span>
					<span class="exsub num">{ex.setCount} sets · top {topSetStr(ex)}</span>
				</div>
				{#if ex.isRecord}
					<span class="badge pr">PR</span>
				{:else if ex.isFirst}
					<span class="badge new">NEW</span>
				{:else if ex.delta != null && ex.delta > 0}
					<span class="badge up num">{upLabel(ex)}</span>
				{:else if ex.delta != null && ex.delta < 0}
					<span class="badge down num">▼ {Math.abs(ex.delta)}{ex.metric === 'reps' ? '' : ' lb'}</span>
				{:else}
					<span class="badge same">=</span>
				{/if}
			</a>
		{/each}
	</section>

	<div class="actions">
		<a class="btn btn--primary btn--block" href="/">Done</a>
		<a class="viewlog" href={`/history/${s.id}`}>View full log →</a>
	</div>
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
	.hero {
		text-align: center;
		padding: var(--sp-3) 0 var(--sp-1);
	}
	.hero .page-title {
		margin: 0.2rem 0;
		font-size: var(--text-2xl);
	}
	.submeta {
		font-size: var(--text-sm);
	}
	.stats {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: var(--sp-3);
	}
	.stat {
		background: var(--surface);
		border: var(--border);
		border-radius: var(--r-md);
		padding: var(--sp-3);
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: center;
		gap: 0.2rem;
		text-align: center;
	}
	.snum {
		font-size: 1.5rem;
		font-weight: 800;
		color: var(--chalk);
	}
	.sunit {
		font-size: var(--text-xs);
		color: var(--chalk-dim);
	}
	.slabel {
		flex-basis: 100%;
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.1em;
		font-size: var(--text-xs);
		color: var(--chalk-dim);
		margin-top: 0.2rem;
	}
	.prbanner {
		background: color-mix(in srgb, var(--molten) 16%, transparent);
		border: 1px solid color-mix(in srgb, var(--molten) 45%, transparent);
		color: var(--molten);
		border-radius: var(--r-md);
		padding: var(--sp-3);
		text-align: center;
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.06em;
		font-weight: 600;
		font-size: var(--text-sm);
	}
	.exlist {
		display: flex;
		flex-direction: column;
		gap: var(--sp-2);
	}
	.exlist .section-title {
		margin-bottom: var(--sp-1);
	}
	.exrow {
		display: flex;
		align-items: center;
		gap: var(--sp-3);
		padding: 0.7rem 0.9rem;
		min-height: 60px;
		background: var(--surface);
		border: var(--border);
		border-radius: var(--r-md);
		text-decoration: none;
		color: inherit;
	}
	.exrow:active {
		background: var(--surface-2);
	}
	.exmain {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		min-width: 0;
	}
	.exname {
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.03em;
		font-weight: 600;
		color: var(--chalk);
	}
	.exsub {
		font-size: var(--text-xs);
		color: var(--chalk-dim);
	}
	.badge {
		margin-left: auto;
		flex: none;
		padding: 0.2rem 0.55rem;
		border-radius: var(--r-pill);
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.06em;
		font-size: var(--text-xs);
		font-weight: 700;
	}
	.badge.pr {
		background: var(--molten);
		color: var(--molten-ink);
	}
	.badge.new {
		background: var(--surface-2);
		color: var(--chalk-dim);
	}
	.badge.up {
		background: color-mix(in srgb, var(--success) 18%, transparent);
		color: var(--success);
	}
	.badge.down {
		background: transparent;
		color: var(--chalk-faint);
	}
	.badge.same {
		background: transparent;
		color: var(--chalk-faint);
	}
	.actions {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--sp-3);
		margin-top: var(--sp-2);
	}
	.viewlog {
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.06em;
		font-size: var(--text-sm);
		font-weight: 600;
		color: var(--molten);
		text-decoration: none;
	}
</style>
