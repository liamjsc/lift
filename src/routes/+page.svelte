<script lang="ts">
	import { page } from '$app/stores';
	import MuscleRing from '$lib/components/MuscleRing.svelte';
	import Sparkbars from '$lib/components/Sparkbars.svelte';

	let { data } = $props();
	const d = $derived(data.dashboard);

	// Muscle hue per group lives in the design tokens; reference it by CSS variable.
	const hue = (group: string) => `var(--muscle-${group.toLowerCase()})`;

	let firstName = $derived((data.name || '').split(/\s+/)[0]);

	// Onboarding: the copy-paste prompt a new user hands their fitness agent to import old workouts.
	let origin = $derived($page.url.origin);
	let importPrompt = $derived(
		`Import my past workouts into lift, my strength-training app at ${origin}.

1. Read ${origin}/llms.txt — it explains how to pair (one-time device login) and the exact import format.
2. Collect my workout history from wherever it lives: this conversation/project, a Strong or Hevy CSV export, Apple Health, a spreadsheet, or notes I paste.
3. Convert each past workout to lift's import schema (weights in pounds; bodyweight moves omit "weight"):
   {"workouts":[{"date":"YYYY-MM-DD","title":"optional","exercises":[{"name":"Bench press","sets":[{"weight":135,"reps":8},{"weight":135,"reps":8}]}]}]}
4. Resolve every exercise name against the catalog (GET ${origin}/api/exercises?q=...); fix any that don't match before sending.
5. POST the batch to ${origin}/api/import (up to 500 workouts per call). Show me a summary before uploading.`
	);
	let copied = $state(false);
	async function copyPrompt() {
		try {
			await navigator.clipboard.writeText(importPrompt);
			copied = true;
			setTimeout(() => (copied = false), 2000);
		} catch {
			copied = false;
		}
	}

	function fmtWhen(iso: string): string {
		const d = new Date(iso);
		const h = Math.floor((Date.now() - d.getTime()) / 3.6e6);
		if (h < 1) return 'just now';
		if (h < 24) return `${h}h ago`;
		const days = Math.floor(h / 24);
		if (days < 7) return `${days}d ago`;
		return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
	}

	function weekLabel(monday: string): string {
		const [y, m, dd] = monday.split('-').map(Number);
		const start = new Date(y, m - 1, dd);
		const end = new Date(y, m - 1, dd + 6);
		const f = (dt: Date) => dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
		return `${f(start)} – ${f(end)}`;
	}
</script>

<svelte:head>
	<title>lift</title>
</svelte:head>

<main>
	{#if !data.hasHistory}
		<section class="card onboard">
			<div class="eyebrow">Get started</div>
			<h2 class="ob-title">Bring your history with you</h2>
			<p class="ob-body">
				Already track your lifts somewhere? Have your fitness agent — or any Claude session —
				import them. Paste this:
			</p>
			<pre class="prompt">{importPrompt}</pre>
			<div class="ob-actions">
				<button class="btn btn--primary" onclick={copyPrompt}>
					{copied ? 'Copied ✓' : 'Copy prompt'}
				</button>
				<a class="ob-link" href="{origin}/llms.txt" target="_blank" rel="noopener">API guide →</a>
			</div>
			<p class="ob-note muted">
				Works from wherever your logs live — a Strong/Hevy export, a spreadsheet, Apple Health, or
				notes you paste. Your agent handles the login and reformatting; you just review and confirm.
			</p>
		</section>
	{/if}

	<section class="week card">
		<div class="weekhead">
			<div>
				<div class="eyebrow">This week</div>
				<h1 class="page-title">{firstName || 'Your training'}</h1>
			</div>
			<span class="range num">{weekLabel(d.weekStart)} · {d.totalSets} sets</span>
		</div>
		<div class="rings">
			{#each d.rings as r (r.group)}
				<MuscleRing group={r.group} sets={r.sets} target={r.target} pct={r.pct} color={hue(r.group)} />
			{/each}
		</div>
	</section>

	<a class="btn btn--primary btn--block start" href="/workout">▸ Start today’s lift</a>

	{#if data.feed && data.feed.length}
		<section class="coach">
			<h2 class="section-title">Coach</h2>
			<div class="notes">
				{#each data.feed as item (item.id)}
					<article class="note">
						<div class="notehead">
							<span class="who">Coach</span>
							<span class="when num">{fmtWhen(item.createdAt)}</span>
						</div>
						{#if item.body}<p class="notebody">{item.body}</p>{/if}
					</article>
				{/each}
			</div>
		</section>
	{/if}

	<section class="progress">
		<div class="proghead">
			<h2 class="section-title">Progress · 12 weeks</h2>
			<span class="note muted">Bodyweight moves count as reps, not pounds.</span>
		</div>
		<div class="grid">
			{#each d.series as s (s.group)}
				<article class="card pcard" style:--accent={hue(s.group)}>
					<h3 class="pname">{s.group}</h3>
					<Sparkbars values={s.volume} color={hue(s.group)} label="Volume" unit=" lb" />
					{#if s.hasBodyweight}
						<Sparkbars values={s.bwReps} color="var(--steel-2)" label="Bodyweight reps" />
					{/if}
				</article>
			{/each}
		</div>
	</section>
</main>

<style>
	main {
		max-width: var(--maxw);
		margin: 0 auto;
		padding: var(--sp-4) var(--sp-3) calc(var(--sp-6) + env(safe-area-inset-bottom));
		display: flex;
		flex-direction: column;
		gap: var(--sp-4);
	}
	.onboard {
		border: 1px solid color-mix(in srgb, var(--molten) 40%, var(--steel));
	}
	.ob-title {
		margin: 0.15rem 0 0.4rem;
		font-family: var(--font-display);
		font-weight: 600;
		font-size: var(--text-xl);
		color: var(--chalk);
	}
	.ob-body {
		margin: 0 0 var(--sp-3);
		font-size: var(--text-sm);
		color: var(--chalk-dim);
	}
	.prompt {
		margin: 0;
		padding: var(--sp-3);
		background: var(--surface-2);
		border: var(--border);
		border-radius: var(--r-sm);
		font-family: var(--font-mono);
		font-size: 0.72rem;
		line-height: 1.5;
		color: var(--chalk);
		white-space: pre-wrap;
		word-break: break-word;
		max-height: 14rem;
		overflow-y: auto;
	}
	.ob-actions {
		display: flex;
		align-items: center;
		gap: var(--sp-3);
		margin-top: var(--sp-3);
	}
	.ob-link {
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.06em;
		font-size: var(--text-sm);
		font-weight: 600;
		color: var(--molten);
		text-decoration: none;
	}
	.ob-note {
		margin: var(--sp-3) 0 0;
		font-size: var(--text-xs);
	}
	.weekhead {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--sp-2);
		flex-wrap: wrap;
		margin-bottom: var(--sp-4);
	}
	.range {
		font-size: var(--text-sm);
		color: var(--chalk-dim);
		font-weight: 600;
		align-self: flex-end;
	}
	.rings {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: var(--sp-5) var(--sp-2);
	}
	.start {
		margin-top: calc(-1 * var(--sp-1));
	}
	.coach .section-title {
		margin: 0 var(--sp-1) var(--sp-3);
	}
	.notes {
		display: flex;
		flex-direction: column;
		gap: var(--sp-2);
	}
	.note {
		background: var(--surface);
		border: var(--border);
		border-left: 3px solid var(--molten);
		border-radius: var(--r-md);
		padding: var(--sp-3);
	}
	.notehead {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		margin-bottom: 0.35rem;
	}
	.who {
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.1em;
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--molten);
	}
	.when {
		font-size: var(--text-xs);
		color: var(--chalk-dim);
	}
	.notebody {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--chalk);
		white-space: pre-wrap;
	}
	.proghead {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--sp-2);
		flex-wrap: wrap;
		margin: 0 var(--sp-1) var(--sp-3);
	}
	.note {
		font-size: var(--text-xs);
	}
	.grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--sp-3);
	}
	.pcard {
		border-left: 3px solid var(--accent);
		padding: var(--sp-3);
		display: flex;
		flex-direction: column;
		gap: var(--sp-3);
	}
	.pname {
		margin: 0;
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.06em;
		font-weight: 600;
		font-size: var(--text-base);
		color: var(--chalk);
	}
</style>
