<script lang="ts">
	import AppHeader from '$lib/components/AppHeader.svelte';
	import MuscleRing from '$lib/components/MuscleRing.svelte';
	import Sparkbars from '$lib/components/Sparkbars.svelte';

	let { data } = $props();
	const d = $derived(data.dashboard);

	// Muscle hue per group lives in the design tokens; reference it by CSS variable.
	const hue = (group: string) => `var(--muscle-${group.toLowerCase()})`;

	let firstName = $derived((data.name || '').split(/\s+/)[0]);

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

<AppHeader active="home" />

<main>
	<section class="week card">
		<div class="weekhead">
			<div>
				<div class="eyebrow">This week</div>
				<h1 class="page-title">{firstName || 'Your training'}</h1>
			</div>
			<span class="range num">{weekLabel(d.weekStart)} · {d.totalSets} sets</span>
		</div>
		<div class="rings">
			{#each d.rings as r (r.group)}
				<MuscleRing group={r.group} sets={r.sets} target={r.target} pct={r.pct} color={hue(r.group)} />
			{/each}
		</div>
	</section>

	<a class="btn btn--primary btn--block start" href="/workout">▸ Start today’s lift</a>

	<section class="progress">
		<div class="proghead">
			<h2 class="section-title">Progress · 12 weeks</h2>
			<span class="note muted">Bodyweight moves count as reps, not pounds.</span>
		</div>
		<div class="grid">
			{#each d.series as s (s.group)}
				<article class="card pcard" style:--accent={hue(s.group)}>
					<h3 class="pname">{s.group}</h3>
					<Sparkbars values={s.volume} color={hue(s.group)} label="Volume" unit=" lb" />
					{#if s.hasBodyweight}
						<Sparkbars values={s.bwReps} color="var(--steel-2)" label="Bodyweight reps" />
					{/if}
				</article>
			{/each}
		</div>
	</section>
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
	.rings {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: var(--sp-5) var(--sp-2);
	}
	.start {
		margin-top: calc(-1 * var(--sp-1));
	}
	.proghead {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--sp-2);
		flex-wrap: wrap;
		margin: 0 var(--sp-1) var(--sp-3);
	}
	.note {
		font-size: var(--text-xs);
	}
	.grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--sp-3);
	}
	.pcard {
		border-left: 3px solid var(--accent);
		padding: var(--sp-3);
		display: flex;
		flex-direction: column;
		gap: var(--sp-3);
	}
	.pname {
		margin: 0;
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.06em;
		font-weight: 600;
		font-size: var(--text-base);
		color: var(--chalk);
	}
</style>
