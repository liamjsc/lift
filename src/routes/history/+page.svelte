<script lang="ts">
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

<header class="top">
	<a class="back" href="/" aria-label="back to home">‹</a>
	<h1>History</h1>
	<a class="homelink" href="/workout">Workout</a>
	<span class="count">{data.sessions.length}</span>
</header>

<main>
	{#if data.sessions.length === 0}
		<p class="empty">No completed workouts yet.</p>
	{:else}
		<ul class="list">
			{#each data.sessions as s (s.id)}
				<li>
					<a class="row" href={`/history/${s.id}`}>
						<div class="main">
							<span class="date">{fmtDate(s.date)}</span>
							{#if s.title}<span class="title">{s.title}</span>{/if}
						</div>
						<div class="stats">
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
		background: #f1f5f9;
	}
	.top {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.75rem 1rem;
		position: sticky;
		top: 0;
		background: #f1f5f9;
		z-index: 5;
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
		flex: 1;
		margin: 0;
		font-size: 1.4rem;
		color: #0f172a;
	}
	.homelink {
		padding: 0.3rem 0.6rem;
		min-height: 36px;
		display: inline-flex;
		align-items: center;
		border-radius: 8px;
		color: #2563eb;
		font-weight: 600;
		font-size: 0.85rem;
		text-decoration: none;
	}
	.count {
		color: #94a3b8;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
		min-width: 1.2rem;
		text-align: right;
	}
	main {
		max-width: 32rem;
		margin: 0 auto;
		padding: 0 0.75rem calc(1.5rem + env(safe-area-inset-bottom));
	}
	.list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.row {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.85rem 1rem;
		min-height: 64px;
		background: #fff;
		border: 1px solid #e2e8f0;
		border-radius: 12px;
		text-decoration: none;
		color: inherit;
	}
	.row:active {
		background: #f8fafc;
	}
	.main {
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
		min-width: 0;
	}
	.date {
		font-weight: 700;
		color: #0f172a;
	}
	.title {
		font-size: 0.85rem;
		color: #64748b;
	}
	.stats {
		margin-left: auto;
		display: flex;
		gap: 0.6rem;
		font-size: 0.8rem;
		color: #94a3b8;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.stats .vol {
		color: #2563eb;
		font-weight: 600;
	}
	.chev {
		color: #cbd5e1;
		font-size: 1.3rem;
	}
	.empty {
		text-align: center;
		color: #94a3b8;
		padding: 3rem 1rem;
	}
</style>
