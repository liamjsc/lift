<script lang="ts">
	let { data } = $props();
	const sessions = $derived(data.sessions);

	function fmtDate(d: string): string {
		const [y, m, day] = d.slice(0, 10).split('-').map(Number);
		return new Date(y, m - 1, day).toLocaleDateString(undefined, {
			weekday: 'short',
			month: 'short',
			day: 'numeric',
			year: 'numeric'
		});
	}
	function fmtVolume(v: number): string {
		return v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v));
	}
</script>

<svelte:head>
	<title>Session log — lift</title>
</svelte:head>

<main>
	<div class="pagehead">
		<h1 class="page-title">Session log</h1>
		<span class="count num">{sessions.length} sessions</span>
	</div>

	<p class="lead muted">
		Charts live on the <a href="/">home screen</a> — 12-week targets, favorite lifts, frequency.
	</p>

	{#if sessions.length === 0}
		<p class="empty">
			No completed workouts yet — finish one and it lands here, or import your past workouts from
			the <a href="/">home screen</a>.
		</p>
	{:else}
		<ul class="list">
			{#each sessions as s (s.id)}
				<li>
					<a class="row" href={`/history/${s.id}`}>
						<div class="rmain">
							<span class="date">{fmtDate(s.date)}</span>
							{#if s.title}<span class="title">{s.title}</span>{/if}
						</div>
						<div class="stats num">
							{#if s.activityType}
								<span class="act">{s.activityType}</span>
								{#if s.durationMin}<span>{s.durationMin} min</span>{/if}
							{:else if s.muscleGroups?.length}
								<span class="grp">{s.muscleGroups.join(' + ')}</span>
								<span class="int">{s.intensity ?? 'medium'}</span>
							{:else}
								<span>{s.exerciseCount} ex</span>
								<span>{s.setCount} sets</span>
								{#if s.volume > 0}<span class="vol">{fmtVolume(s.volume)} lb</span>{/if}
							{/if}
						</div>
						<span class="chev">›</span>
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
	main {
		max-width: var(--maxw);
		margin: 0 auto;
		padding: var(--sp-2) var(--sp-3) calc(var(--sp-5) + env(safe-area-inset-bottom));
		display: flex;
		flex-direction: column;
		gap: var(--sp-3);
	}
	.pagehead {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--sp-2);
		padding: var(--sp-2) var(--sp-1) 0;
	}
	.count {
		color: var(--chalk-dim);
		font-size: var(--text-sm);
		font-weight: 600;
	}
	.lead {
		margin: 0;
		padding: 0 var(--sp-1);
		font-size: var(--text-sm);
	}
	.lead a {
		color: var(--chalk);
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
		gap: var(--sp-3);
		padding: 0.85rem 1rem;
		min-height: 64px;
		background: var(--surface);
		border: var(--border);
		border-radius: var(--r-md);
		text-decoration: none;
		color: inherit;
	}
	.row:active {
		background: var(--surface-2);
	}
	.rmain {
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
		min-width: 0;
	}
	.date {
		font-family: var(--font-display);
		font-weight: 600;
		letter-spacing: 0.02em;
		color: var(--chalk);
	}
	.title {
		font-size: var(--text-sm);
		color: var(--chalk-dim);
	}
	.stats {
		margin-left: auto;
		display: flex;
		gap: 0.7rem;
		font-size: var(--text-xs);
		color: var(--chalk-dim);
		white-space: nowrap;
	}
	.stats .vol {
		color: var(--chalk);
		font-weight: 700;
	}
	.stats .act {
		color: var(--activity);
		font-weight: 700;
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.05em;
	}
	/* Freeform lifting session: groups worked + effort, in place of the ex/sets/volume rollup. */
	.stats .grp {
		color: var(--chalk);
		font-weight: 700;
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.05em;
	}
	.stats .int {
		color: var(--chalk-dim);
		text-transform: capitalize;
	}
	.chev {
		color: var(--chalk-faint);
		font-size: 1.3rem;
	}
	.empty {
		text-align: center;
		color: var(--chalk-dim);
		padding: 3rem 1rem;
	}
</style>
