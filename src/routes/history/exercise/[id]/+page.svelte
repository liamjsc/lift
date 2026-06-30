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
	<h1>{ex.name}</h1>
</header>

<main>
	{#if ex.bestEst1RM != null}
		<div class="best">
			<div class="stat">
				<span class="label">Est. 1RM</span>
				<span class="value">{ex.bestEst1RM} lb</span>
			</div>
			{#if ex.bestSet}
				<div class="stat">
					<span class="label">Best set</span>
					<span class="value">{setStr(ex.bestSet)}</span>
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
						<span class="sets">
							{#each s.sets as set, i}<span class="set">{setStr(set)}</span>{#if i < s.sets.length - 1}<span class="dot">·</span>{/if}{/each}
						</span>
						{#if s.topEst1RM != null}<span class="e1">{s.topEst1RM}</span>{/if}
					</a>
				</li>
			{/each}
		</ul>
	{/if}
</main>

<style>
	:global(body) {
		background: #f1f5f9;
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
		color: #2563eb;
		text-decoration: none;
		margin-left: -0.4rem;
	}
	h1 {
		margin: 0;
		font-size: 1.3rem;
		color: #0f172a;
	}
	main {
		max-width: 32rem;
		margin: 0 auto;
		padding: 0 0.75rem calc(1.5rem + env(safe-area-inset-bottom));
	}
	.best {
		display: flex;
		gap: 0.75rem;
		margin-bottom: 0.4rem;
	}
	.stat {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		padding: 0.9rem 1rem;
		background: #fff;
		border: 1px solid #e2e8f0;
		border-radius: 12px;
	}
	.label {
		font-size: 0.7rem;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: #94a3b8;
		font-weight: 700;
	}
	.value {
		font-size: 1.5rem;
		font-weight: 800;
		color: #0f172a;
		font-variant-numeric: tabular-nums;
	}
	.hint {
		margin: 0 0 0.85rem;
		font-size: 0.75rem;
		color: #94a3b8;
	}
	.list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
	}
	.row {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		padding: 0.7rem 0.9rem;
		min-height: 52px;
		background: #fff;
		border: 1px solid #e2e8f0;
		border-radius: 10px;
		text-decoration: none;
		color: inherit;
	}
	.row:active {
		background: #f8fafc;
	}
	.date {
		font-weight: 600;
		color: #475569;
		font-size: 0.85rem;
		white-space: nowrap;
	}
	.sets {
		flex: 1;
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
		align-items: baseline;
		font-variant-numeric: tabular-nums;
		color: #0f172a;
		font-size: 0.9rem;
	}
	.dot {
		color: #cbd5e1;
	}
	.e1 {
		color: #2563eb;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.empty {
		text-align: center;
		color: #94a3b8;
		padding: 3rem 1rem;
	}
</style>
