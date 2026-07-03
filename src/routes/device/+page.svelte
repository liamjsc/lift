<script lang="ts">
	import { authClient } from '$lib/auth-client';

	let { data } = $props();
	let code = $state(data.userCode);
	let phase = $state<'idle' | 'working' | 'approved' | 'denied' | 'error'>('idle');
	let msg = $state('');

	function normalize(c: string) {
		return c.trim().toUpperCase();
	}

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
	async function claim(uc: string): Promise<boolean> {
		const { error } = await authClient.device({ query: { user_code: uc } });
		if (error) {
			phase = 'error';
			msg = emsg(error, 'That code is invalid or has expired.');
			return false;
		}
		return true;
	}

	async function approve() {
		if (!code.trim()) return;
		phase = 'working';
		const uc = normalize(code);
		if (!(await claim(uc))) return;
		const { error } = await authClient.device.approve({ userCode: uc });
		if (error) {
			phase = 'error';
			msg = emsg(error, 'Could not approve this code (it may have expired).');
		} else {
			phase = 'approved';
		}
	}
	async function deny() {
		if (!code.trim()) return;
		phase = 'working';
		const uc = normalize(code);
		if (!(await claim(uc))) return;
		await authClient.device.deny({ userCode: uc });
		phase = 'denied';
	}
</script>

<svelte:head>
	<title>Authorize a device — lift</title>
</svelte:head>

<main>
	<h1>🔗 Pair a device</h1>

	{#if phase === 'approved'}
		<div class="result ok">
			<p class="big">✓ Approved</p>
			<p>The device is now connected to <strong>{data.who}</strong>. You can close this tab.</p>
		</div>
	{:else if phase === 'denied'}
		<div class="result">
			<p class="big">Denied</p>
			<p>No access was granted. You can close this tab.</p>
		</div>
	{:else}
		<p class="lead">
			A device wants to connect to <strong>{data.who}</strong> and create workouts for you.
		</p>

		<label class="codewrap">
			<span>{data.userCode ? 'Pairing code' : 'Enter the code your device shows'}</span>
			<input
				class="code"
				bind:value={code}
				placeholder="XXXXXXXX"
				readonly={!!data.userCode && phase !== 'error'}
				autocapitalize="characters"
				autocomplete="off"
				spellcheck="false"
			/>
		</label>

		<p class="hint">Only approve if you just started this yourself (from your agent or CLI).</p>

		{#if phase === 'error'}<p class="err">{msg}</p>{/if}

		<div class="actions">
			<button class="approve" onclick={approve} disabled={phase === 'working' || !code.trim()}>
				{phase === 'working' ? 'Working…' : 'Approve'}
			</button>
			<button class="deny" onclick={deny} disabled={phase === 'working' || !code.trim()}>Deny</button>
		</div>
	{/if}
</main>

<style>
	:global(body) {
		background: #0f172a;
	}
	main {
		min-height: 100dvh;
		max-width: 26rem;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: 0.85rem;
		padding: 1.5rem;
		color: #e2e8f0;
		text-align: center;
	}
	h1 {
		margin: 0;
		font-size: 1.8rem;
	}
	.lead {
		color: #94a3b8;
		margin: 0;
		line-height: 1.4;
	}
	.lead strong,
	.result strong {
		color: #e2e8f0;
	}
	.codewrap {
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		text-align: left;
	}
	.codewrap span {
		font-size: 0.75rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: #64748b;
		font-weight: 700;
	}
	.code {
		min-height: 56px;
		padding: 0 1rem;
		font-size: 1.6rem;
		font-weight: 800;
		letter-spacing: 0.25em;
		text-align: center;
		font-variant-numeric: tabular-nums;
		border: 1px solid #334155;
		border-radius: 12px;
		background: #1e293b;
		color: #fff;
	}
	.actions {
		display: flex;
		gap: 0.6rem;
		margin-top: 0.4rem;
	}
	button {
		flex: 1;
		min-height: 56px;
		border: none;
		border-radius: 12px;
		font-size: 1.05rem;
		font-weight: 700;
		cursor: pointer;
	}
	.approve {
		background: #16a34a;
		color: #fff;
	}
	.approve:disabled {
		opacity: 0.6;
	}
	.deny {
		background: transparent;
		border: 1px solid #475569;
		color: #cbd5e1;
	}
	.hint {
		color: #64748b;
		font-size: 0.82rem;
		margin: 0;
	}
	.code[readonly] {
		cursor: default;
	}
	.err {
		color: #fca5a5;
		font-size: 0.9rem;
		margin: 0;
	}
	.result .big {
		font-size: 1.6rem;
		font-weight: 800;
		margin: 0 0 0.3rem;
	}
	.result.ok .big {
		color: #4ade80;
	}
	.result p {
		color: #94a3b8;
		margin: 0.2rem 0;
	}
</style>
