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

<main>
	<div class="pagehead">
		<h1 class="page-title">{s.title ?? fmtDate(s.date)}</h1>
		{#if s.title}<span class="sub">{fmtDate(s.date)}</span>{/if}
	</div>
	{#if s.activityType}
		<p class="actline">
			<span class="actpill">{s.activityType}</span>
			{#if s.durationMin}<span class="num">{s.durationMin} min</span>{/if}
		</p>
	{/if}
	{#if s.muscleGroups?.length}
		<p class="actline">
			{#each s.muscleGroups as g (g)}
				<span class="grppill" style:--g={`var(--muscle-${g.toLowerCase()})`}>{g}</span>
			{/each}
			<span class="intpill">{s.intensity ?? 'medium'}</span>
		</p>
		<p class="ffnote">Logged without set-by-set detail — muscle groups and effort only.</p>
	{/if}
	{#if s.volume > 0}
		<p class="vol">Total volume: <strong class="num">{fmtVolume(s.volume)} lb</strong></p>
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
		background: var(--bg);
	}
	.pagehead {
		display: flex;
		flex-direction: column;
		padding: var(--sp-2) var(--sp-1) var(--sp-1);
	}
	.sub {
		font-size: var(--text-sm);
		color: var(--chalk-dim);
	}
	main {
		max-width: var(--maxw);
		margin: 0 auto;
		padding: var(--sp-3) var(--sp-3) calc(var(--sp-5) + env(safe-area-inset-bottom));
		display: flex;
		flex-direction: column;
		gap: var(--sp-3);
	}
	.vol {
		margin: 0;
		color: var(--chalk-dim);
		font-size: var(--text-sm);
	}
	.actline {
		margin: 0;
		display: flex;
		align-items: center;
		gap: var(--sp-2);
		color: var(--chalk-dim);
		font-size: var(--text-sm);
	}
	.actpill {
		font-family: var(--font-display);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		font-size: var(--text-xs);
		color: var(--activity);
		border: 1px solid color-mix(in srgb, var(--activity) 45%, transparent);
		border-radius: 999px;
		padding: 0.15rem 0.6rem;
	}
	.grppill {
		border: 1px solid var(--g);
		color: var(--g);
		border-radius: var(--r-pill);
		padding: 0.15rem 0.6rem;
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.05em;
		font-size: var(--text-xs);
		font-weight: 700;
	}
	.intpill {
		color: var(--chalk-dim);
		text-transform: capitalize;
		font-size: var(--text-sm);
	}
	.ffnote {
		color: var(--chalk-dim);
		font-size: var(--text-sm);
		margin: 0;
	}
	.vol strong {
		color: var(--chalk);
	}
	.notes {
		margin: 0;
		padding: 0.6rem 0.8rem;
		background: color-mix(in srgb, var(--molten) 10%, var(--surface));
		border: var(--border);
		border-radius: var(--r-sm);
		font-size: var(--text-sm);
		color: var(--chalk);
	}
	.card {
		background: var(--surface);
		border: var(--border);
		border-radius: var(--r-md);
		overflow: hidden;
	}
	.exhead {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.7rem 0.9rem;
		background: var(--surface-2);
		border-bottom: var(--border);
		text-decoration: none;
		color: inherit;
	}
	.exhead:active {
		background: var(--steel);
	}
	h2 {
		margin: 0;
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.04em;
		font-size: 1rem;
		font-weight: 600;
		color: var(--chalk);
	}
	.chev {
		color: var(--chalk-faint);
		font-size: 1.2rem;
	}
	table {
		width: 100%;
		border-collapse: collapse;
	}
	th {
		text-align: center;
		font-family: var(--font-display);
		font-size: var(--text-xs);
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: var(--chalk-faint);
		padding: 0.4rem;
		font-weight: 600;
	}
	td {
		text-align: center;
		padding: 0.5rem 0.4rem;
		font-family: var(--font-mono);
		font-variant-numeric: tabular-nums;
		color: var(--chalk);
		border-top: var(--border);
	}
	td.num {
		color: var(--chalk-dim);
		font-weight: 700;
	}
	.noset {
		padding: 0.8rem;
		text-align: center;
		color: var(--chalk-faint);
		font-size: var(--text-sm);
		margin: 0;
	}
</style>
