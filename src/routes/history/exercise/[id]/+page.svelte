<script lang="ts">
	let { data } = $props();
	const ex = $derived(data.exercise);

	function fmtDate(d: string): string {
		const [y, m, day] = d.slice(0, 10).split('-').map(Number);
		return new Date(y, m - 1, day).toLocaleDateString(undefined, {
			month: 'short',
			day: 'numeric',
			year: 'numeric'
		});
	}
	function w(v: string | null): string {
		if (v == null) return '—';
		const n = Number(v);
		return Number.isNaN(n) ? v : String(n);
	}
	function setStr(set: { weight: string | null; reps: number | null }): string {
		if (set.weight != null && set.reps != null) return `${w(set.weight)}×${set.reps}`;
		if (set.weight != null) return w(set.weight);
		if (set.reps != null) return `${set.reps}`;
		return '—';
	}
</script>

<svelte:head>
	<title>{ex.name} — lift</title>
</svelte:head>

<header class="top">
	<a class="back" href="/history" aria-label="back to history">‹</a>
	<h1 class="page-title">{ex.name}</h1>
</header>

<main>
	{#if ex.bestEst1RM != null}
		<div class="best">
			<div class="stat">
				<span class="label">Est. 1RM</span>
				<span class="value num">{ex.bestEst1RM} lb</span>
			</div>
			{#if ex.bestSet}
				<div class="stat">
					<span class="label">Best set</span>
					<span class="value num">{setStr(ex.bestSet)}</span>
				</div>
			{/if}
		</div>
		<p class="hint">Estimated 1RM via Brzycki (capped at 12 reps).</p>
	{/if}

	{#if ex.sessions.length === 0}
		<p class="empty">No history for this exercise yet.</p>
	{:else}
		<ul class="list">
			{#each ex.sessions as s (s.sessionId)}
				<li>
					<a class="row" href={`/history/${s.sessionId}`}>
						<span class="date">{fmtDate(s.date)}</span>
						<span class="sets num">
							{#each s.sets as set, i}<span class="set">{setStr(set)}</span>{#if i < s.sets.length - 1}<span class="dot">·</span>{/if}{/each}
						</span>
						{#if s.topEst1RM != null}<span class="e1 num">{s.topEst1RM}</span>{/if}
					</a>
				</li>
			{/each}
		</ul>
	{/if}
</main>

<style>
	:global(body) {
		background: var(--bg);
	}
	.top {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		padding: 0.75rem 1rem;
	}
	.back {
		min-width: 40px;
		min-height: 40px;
		display: grid;
		place-items: center;
		font-size: 1.6rem;
		color: var(--molten);
		text-decoration: none;
		margin-left: -0.4rem;
	}
	main {
		max-width: var(--maxw);
		margin: 0 auto;
		padding: 0 var(--sp-3) calc(var(--sp-5) + env(safe-area-inset-bottom));
	}
	.best {
		display: flex;
		gap: var(--sp-3);
		margin-bottom: 0.4rem;
	}
	.stat {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		padding: 0.9rem 1rem;
		background: var(--surface);
		border: var(--border);
		border-radius: var(--r-md);
	}
	.label {
		font-family: var(--font-display);
		font-size: var(--text-xs);
		text-transform: uppercase;
		letter-spacing: 0.1em;
		color: var(--chalk-dim);
		font-weight: 600;
	}
	.value {
		font-size: 1.5rem;
		font-weight: 800;
		color: var(--chalk);
	}
	.hint {
		margin: 0 0 0.85rem;
		font-size: var(--text-xs);
		color: var(--chalk-faint);
	}
	.list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: var(--sp-2);
	}
	.row {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		padding: 0.7rem 0.9rem;
		min-height: 52px;
		background: var(--surface);
		border: var(--border);
		border-radius: var(--r-sm);
		text-decoration: none;
		color: inherit;
	}
	.row:active {
		background: var(--surface-2);
	}
	.date {
		font-family: var(--font-display);
		font-weight: 600;
		color: var(--chalk-dim);
		font-size: var(--text-sm);
		white-space: nowrap;
	}
	.sets {
		flex: 1;
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
		align-items: baseline;
		color: var(--chalk);
		font-size: 0.9rem;
	}
	.dot {
		color: var(--chalk-faint);
	}
	.e1 {
		color: var(--molten);
		font-weight: 700;
		white-space: nowrap;
	}
	.empty {
		text-align: center;
		color: var(--chalk-dim);
		padding: 3rem 1rem;
	}
</style>
