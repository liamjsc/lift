<script lang="ts">
	let { data } = $props();
</script>

<svelte:head>
	<title>Authorize {data.clientName} · lift</title>
</svelte:head>

<main>
	<div class="eyebrow">Authorize access</div>
	<h1 class="page-title">
		{data.clientName}
		<span class="host">{data.redirectHost}</span>
	</h1>
	<p class="lead">
		wants to use the lift account of <strong>{data.who}</strong>. Approving sends you back to
		<strong>{data.redirectHost}</strong>.
	</p>

	<section class="card">
		<div class="label">It will be able to</div>
		<ul>
			{#each data.scopes as s (s.scope)}
				<li>{s.description}</li>
			{/each}
		</ul>
	</section>

	<p class="muted hint">
		Only approve if you just started connecting this app yourself. If you don't recognize
		{data.redirectHost}, deny.
	</p>

	<div class="actions">
		<form method="POST" action="?/deny">
			<input type="hidden" name="consent_code" value={data.consentCode} />
			<button class="btn btn--block" type="submit">Deny</button>
		</form>
		<form method="POST" action="?/approve">
			<input type="hidden" name="consent_code" value={data.consentCode} />
			<button class="btn btn--primary btn--block" type="submit">Approve</button>
		</form>
	</div>
</main>

<style>
	main {
		max-width: var(--maxw);
		margin: 0 auto;
		min-height: 100dvh;
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: var(--sp-4);
		padding: var(--sp-5) var(--sp-4) calc(var(--sp-5) + env(safe-area-inset-bottom));
	}
	h1 {
		margin: 0;
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--sp-2) var(--sp-3);
		overflow-wrap: anywhere;
	}
	.host {
		font-family: var(--font-mono);
		font-size: var(--text-base);
		font-weight: 400;
		color: var(--chalk-dim);
		padding: 0.1rem var(--sp-2);
		border: var(--border);
		border-radius: var(--r-sm);
	}
	.lead {
		margin: 0;
		color: var(--chalk-dim);
		line-height: 1.45;
	}
	.lead strong {
		color: var(--chalk);
	}
	.card {
		padding: var(--sp-4);
	}
	ul {
		margin: var(--sp-2) 0 0;
		padding-left: 1.1rem;
		display: grid;
		gap: var(--sp-2);
		line-height: 1.4;
	}
	.hint {
		margin: 0;
		font-size: var(--text-sm);
		line-height: 1.4;
	}
	.actions {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--sp-3);
	}
	form {
		margin: 0;
	}
</style>
