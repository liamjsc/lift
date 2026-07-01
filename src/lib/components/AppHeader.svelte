<script lang="ts">
	import { page } from '$app/stores';
	import { goto } from '$app/navigation';
	import { authClient } from '$lib/auth-client';

	// The app's top nav — a fixture rendered once by the root layout on every authed page.
	// The active tab is derived from the route, so pages never pass it in.
	let active = $derived(
		$page.url.pathname === '/'
			? 'home'
			: $page.url.pathname.startsWith('/workout')
				? 'workout'
				: $page.url.pathname.startsWith('/history')
					? 'history'
					: ''
	);

	async function signOut() {
		await authClient.signOut();
		goto('/login');
	}
</script>

<header class="app-header">
	<a class="brand" href="/">🏋 LI<span class="f">F</span>T</a>
	<nav>
		<a href="/" class:is-active={active === 'home'}>Home</a>
		<a href="/workout" class:is-active={active === 'workout'}>Workout</a>
		<a href="/history" class:is-active={active === 'history'}>History</a>
	</nav>
	<button class="icon-btn" onclick={signOut} aria-label="Sign out" title="Sign out">⏻</button>
</header>

<style>
	.app-header {
		display: flex;
		align-items: center;
		gap: var(--sp-3);
		padding: var(--sp-3) var(--sp-4);
		background: color-mix(in srgb, var(--bg) 88%, transparent);
		backdrop-filter: blur(8px);
		border-bottom: var(--border);
		position: sticky;
		top: 0;
		z-index: 10;
	}
	.brand {
		font-family: var(--font-display);
		font-weight: 700;
		letter-spacing: 0.14em;
		text-transform: uppercase;
		font-size: var(--text-lg);
		color: var(--chalk);
		text-decoration: none;
	}
	.brand .f {
		color: var(--molten);
	}
	nav {
		display: flex;
		gap: var(--sp-1);
		margin-left: auto;
	}
	nav a {
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.08em;
		font-size: var(--text-sm);
		font-weight: 500;
		color: var(--chalk-dim);
		text-decoration: none;
		padding: 0 var(--sp-3);
		min-height: var(--tap);
		display: inline-flex;
		align-items: center;
		border-radius: var(--r-sm);
	}
	nav a.is-active {
		color: var(--chalk);
		box-shadow: inset 0 -2px 0 var(--molten);
		border-radius: 0;
	}
	.icon-btn {
		margin-left: var(--sp-1);
		min-width: var(--tap);
		min-height: var(--tap);
		border: none;
		background: transparent;
		color: var(--chalk-dim);
		font-size: 1.2rem;
		cursor: pointer;
		border-radius: var(--r-sm);
	}
	.icon-btn:active {
		color: var(--chalk);
	}
</style>
