<script lang="ts">
	import { authClient } from '$lib/auth-client';

	let { data } = $props();
	let phase = $state<'idle' | 'working' | 'approved' | 'denied' | 'error'>('idle');
	let msg = $state('');

	// Verbose on purpose: pairing failures have been hard to diagnose from the terse
	// message alone, and this page is only ever seen mid-pairing.
	function emsg(error: unknown, fallback: string): string {
		if (!error || typeof error !== 'object') return fallback;
		const e = error as Record<string, unknown>;
		const desc = (e.error_description as string) || (e.message as string) || fallback;
		const parts = [desc];
		if (e.error) parts.push(`code: ${e.error}`);
		if (e.status) parts.push(`http: ${e.status}`);
		return parts.join(' · ');
	}

	// Better Auth requires the signed-in session to "claim" the code (GET /device) before
	// it can be approved or denied.
	async function decide(approve: boolean) {
		const userCode = data.request?.userCode;
		if (!userCode) return;
		phase = 'working';
		const claimed = await authClient.device({ query: { user_code: userCode } });
		if (claimed.error) {
			phase = 'error';
			msg = emsg(claimed.error, 'That code is invalid or has expired.');
			return;
		}
		const { error } = approve
			? await authClient.device.approve({ userCode })
			: await authClient.device.deny({ userCode });
		if (error) {
			phase = 'error';
			msg = emsg(error, 'Could not finish (the code may have expired).');
		} else {
			phase = approve ? 'approved' : 'denied';
		}
	}
</script>

<svelte:head>
	<title>Pair a device · lift</title>
</svelte:head>

<main>
	<div class="eyebrow">Pair a device</div>

	{#if phase === 'approved'}
		<h1 class="page-title">Approved</h1>
		<p class="lead">
			{data.request?.clientName} is now connected to <strong>{data.who}</strong>. You can close this tab.
		</p>
	{:else if phase === 'denied'}
		<h1 class="page-title">Denied</h1>
		<p class="lead">No access was granted. You can close this tab.</p>
	{:else if data.request}
		<h1 class="page-title">{data.request.clientName}</h1>
		<p class="lead">wants full access to the lift account of <strong>{data.who}</strong>.</p>

		<section class="card">
			<div class="label">It will be able to</div>
			<ul>
				{#each data.scopes as s (s.scope)}
					<li>{s.description}</li>
				{/each}
			</ul>
			<div class="label code-label">Pairing code</div>
			<div class="code num">{data.request.userCode}</div>
		</section>

		<p class="muted hint">
			Only approve if you just started pairing from your own terminal and it shows this code.
		</p>
		{#if phase === 'error'}<p class="err">{msg}</p>{/if}

		<div class="actions">
			<button class="btn btn--block" onclick={() => decide(false)} disabled={phase === 'working'}>
				Deny
			</button>
			<button class="btn btn--primary btn--block" onclick={() => decide(true)} disabled={phase === 'working'}>
				{phase === 'working' ? 'Working…' : 'Approve'}
			</button>
		</div>
	{:else}
		<h1 class="page-title">Enter your pairing code</h1>
		{#if data.userCode}
			<p class="err">
				That code is invalid, has expired, or wasn't started by lift's CLI. Run the pairing again.
			</p>
		{/if}
		<form method="GET" class="enter">
			<input
				class="code num"
				name="user_code"
				placeholder="XXXXXXXX"
				autocapitalize="characters"
				autocomplete="off"
				spellcheck="false"
				required
			/>
			<button class="btn btn--primary btn--block" type="submit">Continue</button>
		</form>
	{/if}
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
	h1,
	.lead,
	.hint,
	.err {
		margin: 0;
	}
	.lead {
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
	.code-label {
		margin-top: var(--sp-4);
	}
	.code {
		margin-top: var(--sp-2);
		font-size: var(--text-xl);
		letter-spacing: 0.2em;
		color: var(--chalk);
	}
	.hint {
		font-size: var(--text-sm);
		line-height: 1.4;
	}
	.err {
		color: var(--danger);
		font-size: var(--text-sm);
	}
	.actions {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--sp-3);
	}
	.enter {
		display: grid;
		gap: var(--sp-3);
	}
	input.code {
		min-height: var(--tap);
		padding: 0 var(--sp-4);
		text-align: center;
		text-transform: uppercase;
		border: var(--border);
		border-radius: var(--r-md);
		background: var(--surface-2);
	}
</style>
