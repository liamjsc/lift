<script lang="ts">
	let { data } = $props();
	let monogram = $derived((data.name?.trim()?.[0] ?? '?').toUpperCase());
</script>

<svelte:head>
	<title>Profile — lift</title>
</svelte:head>

<main>
	<div class="phead">
		{#if data.image}
			<img class="pav" src={data.image} alt="" referrerpolicy="no-referrer" />
		{:else}
			<div class="pav mono">{monogram}</div>
		{/if}
		<h1 class="page-title">{data.name}</h1>
	</div>

	<section class="card">
		<div class="eyebrow">Active regimen</div>
		{#if data.regimen}
			<h2 class="rname">{data.regimen.name}</h2>
			<ul class="days">
				{#each data.regimen.templates as t (t.id)}
					<li>
						<span class="dname">{t.name}</span>
						<span class="dmeta num">{t.exercises.length} exercise{t.exercises.length === 1 ? '' : 's'}</span>
					</li>
				{/each}
				{#if data.regimen.templates.length === 0}
					<li class="muted">No workouts in this regimen yet.</li>
				{/if}
			</ul>
		{:else}
			<p class="muted none">No active regimen yet — ask your Claude to set up your training.</p>
		{/if}
	</section>
</main>

<style>
	main {
		max-width: var(--maxw);
		margin: 0 auto;
		padding: var(--sp-5) var(--sp-3) calc(var(--sp-6) + env(safe-area-inset-bottom));
		display: flex;
		flex-direction: column;
		gap: var(--sp-4);
	}
	.phead {
		display: flex;
		align-items: center;
		gap: var(--sp-3);
		padding: 0 var(--sp-1);
	}
	.pav {
		width: 56px;
		height: 56px;
		border-radius: var(--r-pill);
		border: 1px solid var(--steel);
		background: var(--surface-2);
		object-fit: cover;
		display: grid;
		place-items: center;
		flex: none;
	}
	.pav.mono {
		font-family: var(--font-display);
		font-weight: 700;
		font-size: 1.5rem;
		color: var(--chalk);
	}
	.rname {
		margin: 0.15rem 0 var(--sp-3);
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.03em;
		font-weight: 600;
		font-size: var(--text-lg);
		color: var(--chalk);
	}
	.days {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: var(--sp-2);
	}
	.days li {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--sp-2);
		padding: 0.6rem 0.8rem;
		background: var(--surface-2);
		border-radius: var(--r-sm);
	}
	.dname {
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.03em;
		font-weight: 600;
		font-size: var(--text-sm);
		color: var(--chalk);
	}
	.dmeta {
		font-size: var(--text-xs);
		color: var(--chalk-dim);
	}
	.none {
		margin: var(--sp-1) 0 0;
	}
</style>
