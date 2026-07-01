<script lang="ts">
	import { authClient } from '$lib/auth-client';

	let { data } = $props();
	let loading = $state(false);
	let error = $state<string | null>(null);

	async function signIn() {
		loading = true;
		error = null;
		const { error: e } = await authClient.signIn.social({
			provider: 'discord',
			callbackURL: data.redirectTo
		});
		if (e) {
			error = e.message ?? 'Sign-in failed';
			loading = false;
		}
		// On success the browser is redirected to Discord, then back to callbackURL.
	}
</script>

<svelte:head>
	<title>Sign in — lift</title>
</svelte:head>

<main>
	<div class="eyebrow">Strength training</div>
	<h1 class="brand">🏋 LI<span class="f">F</span>T</h1>
	<p class="tag">Your workouts, ready to start.</p>

	<button class="discord" onclick={signIn} disabled={loading}>
		{#if loading}
			Connecting…
		{:else}
			<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor">
				<path
					d="M20.317 4.369A19.79 19.79 0 0 0 16.558 3c-.2.36-.43.844-.59 1.23a18.27 18.27 0 0 0-3.937 0A12.6 12.6 0 0 0 11.44 3a19.74 19.74 0 0 0-3.76 1.369C3.92 7.79 3.06 11.12 3.34 14.41a19.92 19.92 0 0 0 6.06 3.06c.49-.67.93-1.39 1.31-2.14-.72-.27-1.41-.6-2.06-1 .17-.13.34-.26.5-.4a14.2 14.2 0 0 0 12.1 0c.17.14.34.27.5.4-.65.4-1.34.73-2.06 1 .38.75.82 1.47 1.31 2.14a19.9 19.9 0 0 0 6.06-3.06c.33-3.81-.56-7.11-2.55-10.04ZM9.68 12.65c-.84 0-1.53-.77-1.53-1.71 0-.94.67-1.71 1.53-1.71.86 0 1.55.78 1.53 1.71 0 .94-.68 1.71-1.53 1.71Zm5.65 0c-.84 0-1.53-.77-1.53-1.71 0-.94.67-1.71 1.53-1.71.86 0 1.55.78 1.53 1.71 0 .94-.67 1.71-1.53 1.71Z"
				/>
			</svg>
			Continue with Discord
		{/if}
	</button>

	{#if error}
		<p class="err">{error}</p>
	{/if}

	<a class="connect-link" href="/connect">Using lift with Claude? →</a>
</main>

<style>
	:global(body) {
		background: var(--bg);
	}
	main {
		min-height: 100dvh;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 0.4rem;
		padding: var(--sp-5);
		text-align: center;
	}
	.brand {
		font-family: var(--font-display);
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.16em;
		font-size: 2.6rem;
		margin: 0.2rem 0 0;
		color: var(--chalk);
	}
	.brand .f {
		color: var(--molten);
	}
	.tag {
		color: var(--chalk-dim);
		margin: 0 0 var(--sp-5);
	}
	.discord {
		display: inline-flex;
		align-items: center;
		gap: 0.6rem;
		min-height: 56px;
		padding: 0 1.6rem;
		border: none;
		border-radius: var(--r-md);
		background: #5865f2; /* Discord brand blurple — third-party action, kept on-brand */
		color: #fff;
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.06em;
		font-size: 1.05rem;
		font-weight: 600;
		cursor: pointer;
	}
	.discord:active {
		background: #4752c4;
	}
	.discord:disabled {
		opacity: 0.7;
	}
	.err {
		color: var(--danger);
		font-size: var(--text-sm);
	}
	.connect-link {
		margin-top: var(--sp-5);
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.06em;
		font-size: var(--text-sm);
		font-weight: 600;
		color: var(--chalk-dim);
		text-decoration: none;
	}
	.connect-link:active {
		color: var(--molten);
	}
</style>
