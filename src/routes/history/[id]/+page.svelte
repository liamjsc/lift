<script lang="ts">
	let { data } = $props();
	const s = $derived(data.session);

	function fmtDate(d: string): string {
		const [y, m, day] = d.slice(0, 10).split('-').map(Number);
		return new Date(y, m - 1, day).toLocaleDateString(undefined, {
			weekday: 'long',
			month: 'long',
			day: 'numeric',
			year: 'numeric'
		});
	}
	function w(v: string | null): string {
		if (v == null) return '—';
		const n = Number(v);
		return Number.isNaN(n) ? v : String(n);
	}
	function fmtVolume(v: number): string {
		return v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v));
	}
</script>

<svelte:head>
	<title>{fmtDate(s.date)} — lift</title>
</svelte:head>

<header class="top">
	<a class="back" href="/history" aria-label="back to history">‹</a>
	<div class="head">
		<h1>{s.title ?? fmtDate(s.date)}</h1>
		{#if s.title}<span class="sub">{fmtDate(s.date)}</span>{/if}
	</div>
</header>

<main>
	{#if s.volume > 0}
		<p class="vol">Total volume: <strong>{fmtVolume(s.volume)} lb</strong></p>
	{/if}
	{#if s.notes}<p class="notes">{s.notes}</p>{/if}

	{#each s.exercises as ex (ex.exerciseId)}
		<section class="card">
			<a class="exhead" href={`/history/exercise/${ex.exerciseId}`}>
				<h2>{ex.name}</h2>
				<span class="chev">›</span>
			</a>
			{#if ex.sets.length === 0}
				<p class="noset">No sets logged.</p>
			{:else}
				<table>
					<thead>
						<tr><th>Set</th><th>Weight</th><th>Reps</th></tr>
					</thead>
					<tbody>
						{#each ex.sets as set, i}
							<tr>
								<td class="num">{i + 1}</td>
								<td>{w(set.weight)}</td>
								<td>{set.reps ?? '—'}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			{/if}
		</section>
	{/each}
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
	.head {
		display: flex;
		flex-direction: column;
	}
	h1 {
		margin: 0;
		font-size: 1.3rem;
		color: #0f172a;
	}
	.sub {
		font-size: 0.8rem;
		color: #94a3b8;
	}
	main {
		max-width: 32rem;
		margin: 0 auto;
		padding: 0 0.75rem calc(1.5rem + env(safe-area-inset-bottom));
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}
	.vol {
		margin: 0;
		color: #64748b;
		font-size: 0.9rem;
	}
	.vol strong {
		color: #2563eb;
	}
	.notes {
		margin: 0;
		padding: 0.6rem 0.8rem;
		background: #fffbeb;
		border-radius: 8px;
		font-size: 0.9rem;
		color: #92400e;
	}
	.card {
		background: #fff;
		border: 1px solid #e2e8f0;
		border-radius: 12px;
		overflow: hidden;
	}
	.exhead {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.7rem 0.9rem;
		background: #f1f5f9;
		border-bottom: 1px solid #e2e8f0;
		text-decoration: none;
		color: inherit;
	}
	.exhead:active {
		background: #e2e8f0;
	}
	h2 {
		margin: 0;
		font-size: 1rem;
		font-weight: 700;
		color: #0f172a;
	}
	.chev {
		color: #cbd5e1;
		font-size: 1.2rem;
	}
	table {
		width: 100%;
		border-collapse: collapse;
	}
	th {
		text-align: center;
		font-size: 0.7rem;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: #94a3b8;
		padding: 0.4rem;
		font-weight: 600;
	}
	td {
		text-align: center;
		padding: 0.5rem 0.4rem;
		font-variant-numeric: tabular-nums;
		color: #0f172a;
		border-top: 1px solid #f1f5f9;
	}
	td.num {
		color: #94a3b8;
		font-weight: 600;
	}
	.noset {
		padding: 0.8rem;
		text-align: center;
		color: #cbd5e1;
		font-size: 0.85rem;
		margin: 0;
	}
</style>
