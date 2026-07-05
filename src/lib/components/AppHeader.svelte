<script lang="ts">
	import { page } from '$app/stores';
	import { goto } from '$app/navigation';
	import { authClient } from '$lib/auth-client';

	// The app's top nav — a fixture rendered once by the root layout on every authed page.
	let { user = null }: { user?: { name: string; image: string | null } | null } = $props();

	let active = $derived(
		$page.url.pathname === '/'
			? 'home'
			: $page.url.pathname.startsWith('/workout')
				? 'workout'
				: $page.url.pathname.startsWith('/progress') || $page.url.pathname.startsWith('/history')
					? 'progress'
					: $page.url.pathname.startsWith('/profile')
						? 'profile'
						: ''
	);
	let monogram = $derived((user?.name?.trim()?.[0] ?? '?').toUpperCase());

	let menuOpen = $state(false);
	async function signOut() {
		menuOpen = false;
		await authClient.signOut();
		goto('/login');
	}
</script>

<header class="app-header">
	<a class="brand" href="/">🏋 LI<span class="f">F</span>T</a>
	<nav>
		<a href="/" class:is-active={active === 'home'}>Home</a>
		<a href="/workout" class:is-active={active === 'workout'}>Workout</a>
		<a href="/progress" class:is-active={active === 'progress'}>Progress</a>
	</nav>
	<div class="account">
		<button
			class="avatar"
			class:on={menuOpen}
			onclick={() => (menuOpen = !menuOpen)}
			aria-label="Account"
			aria-haspopup="menu"
			aria-expanded={menuOpen}
		>
			{#if user?.image}
				<img src={user.image} alt="" referrerpolicy="no-referrer" />
			{:else}
				<span class="mono">{monogram}</span>
			{/if}
		</button>
		{#if menuOpen}
			<button class="backdrop" onclick={() => (menuOpen = false)} aria-label="Close menu"></button>
			<div class="menu" role="menu">
				{#if user?.name}<div class="mname">{user.name}</div>{/if}
				<a class="mitem" href="/profile" role="menuitem" onclick={() => (menuOpen = false)}>Profile</a>
				<button class="mitem" role="menuitem" onclick={signOut}>Sign out</button>
			</div>
		{/if}
	</div>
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
	.account {
		position: relative;
		margin-left: var(--sp-1);
	}
	.avatar {
		width: 38px;
		height: 38px;
		border-radius: var(--r-pill);
		border: 1px solid var(--steel);
		background: var(--surface-2);
		padding: 0;
		overflow: hidden;
		cursor: pointer;
		display: grid;
		place-items: center;
	}
	.avatar.on {
		border-color: var(--molten);
	}
	.avatar img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.mono {
		font-family: var(--font-display);
		font-weight: 700;
		font-size: 1rem;
		color: var(--chalk);
	}
	.backdrop {
		position: fixed;
		inset: 0;
		z-index: 20;
		background: transparent;
		border: none;
		cursor: default;
	}
	.menu {
		position: absolute;
		right: 0;
		top: calc(100% + 8px);
		z-index: 21;
		min-width: 180px;
		background: var(--surface);
		border: var(--border);
		border-radius: var(--r-md);
		box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
		overflow: hidden;
		display: flex;
		flex-direction: column;
	}
	.mname {
		padding: 0.7rem 1rem 0.5rem;
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.04em;
		font-size: var(--text-sm);
		font-weight: 600;
		color: var(--chalk);
		border-bottom: var(--border);
	}
	.mitem {
		text-align: left;
		padding: 0.8rem 1rem;
		min-height: 48px;
		border: none;
		background: transparent;
		color: var(--chalk);
		font-family: var(--font-body);
		font-size: var(--text-base);
		cursor: pointer;
		text-decoration: none;
		display: flex;
		align-items: center;
	}
	.mitem:active {
		background: var(--surface-2);
	}
</style>
