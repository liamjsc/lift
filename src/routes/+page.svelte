<script lang="ts">
	import { goto } from '$app/navigation';
	import { authClient } from '$lib/auth-client';
	import MuscleRing from '$lib/components/MuscleRing.svelte';
	import Sparkbars from '$lib/components/Sparkbars.svelte';

	let { data } = $props();
	const d = $derived(data.dashboard);

	const COLOR: Record<string, string> = {
		Chest: '#ef4444',
		Back: '#3b82f6',
		Shoulders: '#f59e0b',
		Arms: '#8b5cf6',
		Legs: '#10b981',
		Core: '#ec4899'
	};

	let firstName = $derived((data.name || '').split(/\s+/)[0]);

	function weekLabel(monday: string): string {
		const [y, m, dd] = monday.split('-').map(Number);
		const start = new Date(y, m - 1, dd);
		const end = new Date(y, m - 1, dd + 6);
		const f = (dt: Date) => dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
		return `${f(start)} – ${f(end)}`;
	}

	async function signOut() {
		await authClient.signOut();
		goto('/login');
	}
</script>

<svelte:head>
	<title>lift</title>
</svelte:head>

<header class="top">
	<div class="brand">🏋️ lift</div>
	<nav>
		<a class="active" href="/" aria-current="page">Home</a>
		<a href="/workout">Workout</a>
		<a href="/history">History</a>
	</nav>
	<button class="signout" onclick={signOut} aria-label="sign out" title="Sign out">⏻</button>
</header>

<main>
	<section class="week">
		<div class="weekhead">
			<h1>This week{firstName ? `, ${firstName}` : ''}</h1>
			<span class="range">{weekLabel(d.weekStart)} · {d.totalSets} sets</span>
		</div>
		<div class="rings">
			{#each d.rings as r (r.group)}
				<MuscleRing
					group={r.group}
					sets={r.sets}
					target={r.target}
					pct={r.pct}
					color={COLOR[r.group]}
				/>
			{/each}
		</div>
		<a class="cta" href="/workout">Start / continue today’s workout →</a>
	</section>

	<section class="progress">
		<div class="proghead">
			<h2>Progress · last 12 weeks</h2>
			<span class="note">bodyweight moves count as reps, not lb</span>
		</div>
		<div class="grid">
			{#each d.series as s (s.group)}
				<article class="card" style:--accent={COLOR[s.group]}>
					<h3>{s.group}</h3>
					<Sparkbars values={s.volume} color={COLOR[s.group]} label="Volume" unit=" lb" />
					{#if s.hasBodyweight}
						<Sparkbars values={s.bwReps} color="#94a3b8" label="Bodyweight reps" />
					{/if}
				</article>
			{/each}
		</div>
	</section>
</main>

<style>
	:global(body) {
		background: #f1f5f9;
	}
	.top {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.75rem 1rem;
		background: #fff;
		border-bottom: 1px solid #e2e8f0;
		position: sticky;
		top: 0;
		z-index: 10;
	}
	.brand {
		font-weight: 800;
		color: #0f172a;
	}
	nav {
		display: flex;
		gap: 0.25rem;
		margin-left: auto;
	}
	nav a {
		padding: 0.4rem 0.7rem;
		min-height: 40px;
		display: inline-flex;
		align-items: center;
		border-radius: 8px;
		text-decoration: none;
		color: #64748b;
		font-weight: 600;
		font-size: 0.9rem;
	}
	nav a.active {
		color: #2563eb;
		background: #eff6ff;
	}
	.signout {
		min-width: 40px;
		min-height: 40px;
		border: none;
		background: transparent;
		color: #94a3b8;
		font-size: 1.2rem;
		cursor: pointer;
		border-radius: 8px;
	}
	main {
		max-width: 32rem;
		margin: 0 auto;
		padding: 1rem 0.75rem calc(2rem + env(safe-area-inset-bottom));
		display: flex;
		flex-direction: column;
		gap: 1.25rem;
	}
	.week {
		background: #fff;
		border: 1px solid #e2e8f0;
		border-radius: 16px;
		padding: 1rem;
	}
	.weekhead {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.5rem;
		flex-wrap: wrap;
		margin-bottom: 0.9rem;
	}
	h1 {
		margin: 0;
		font-size: 1.3rem;
		color: #0f172a;
	}
	.range {
		font-size: 0.82rem;
		color: #94a3b8;
		font-variant-numeric: tabular-nums;
	}
	.rings {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 0.9rem 0.5rem;
	}
	.cta {
		display: block;
		margin-top: 1rem;
		text-align: center;
		padding: 0.85rem;
		min-height: 50px;
		border-radius: 12px;
		background: #2563eb;
		color: #fff;
		font-weight: 700;
		text-decoration: none;
	}
	.cta:active {
		background: #1d4ed8;
	}
	.proghead {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.5rem;
		flex-wrap: wrap;
		margin: 0 0.25rem 0.25rem;
	}
	h2 {
		margin: 0;
		font-size: 1rem;
		color: #0f172a;
	}
	.note {
		font-size: 0.72rem;
		color: #94a3b8;
	}
	.grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.6rem;
	}
	.card {
		background: #fff;
		border: 1px solid #e2e8f0;
		border-left: 3px solid var(--accent);
		border-radius: 12px;
		padding: 0.7rem 0.8rem;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	h3 {
		margin: 0;
		font-size: 0.95rem;
		color: #0f172a;
	}
</style>
