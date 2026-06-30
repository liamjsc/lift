<script lang="ts">
	import AppHeader from '$lib/components/AppHeader.svelte';

	let { data } = $props();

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
	<title>History — lift</title>
</svelte:head>

<AppHeader active="history" />

<main>
	<div class="pagehead">
		<h1 class="page-title">History</h1>
		<span class="count num">{data.sessions.length} sessions</span>
	</div>
	{#if data.sessions.length === 0}
		<p class="empty">
			No completed workouts yet — finish one and it lands here, or import your past workouts from
			the <a href="/">home screen</a>.
		</p>
	{:else}
		<ul class="list">
			{#each data.sessions as s (s.id)}
				<li>
					<a class="row" href={`/history/${s.id}`}>
						<div class="rmain">
							<span class="date">{fmtDate(s.date)}</span>
							{#if s.title}<span class="title">{s.title}</span>{/if}
						</div>
						<div class="stats num">
							<span>{s.exerciseCount} ex</span>
							<span>{s.setCount} sets</span>
							{#if s.volume > 0}<span class="vol">{fmtVolume(s.volume)} lb</span>{/if}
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
	}
	.pagehead {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--sp-2);
		padding: var(--sp-2) var(--sp-1) var(--sp-4);
	}
	.count {
		color: var(--chalk-dim);
		font-size: var(--text-sm);
		font-weight: 600;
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
