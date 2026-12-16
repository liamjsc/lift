<script lang="ts">
	import { SvelteSet } from 'svelte/reactivity';
	import { api } from '$lib/workoutClient';
	import { queryExercises, type CatalogExercise, type Force } from '$lib/exerciseQuery';
	import {
		BIG6,
		GROUP_MUSCLES,
		MUSCLE_LABEL,
		isMuscle,
		type Muscle,
		type MuscleGroup
	} from '$lib/muscles';

	/** `onpick` adds the exercise and resolves false if that failed, so the row can un-check. */
	let { onpick, onclose }: { onpick: (id: string) => Promise<boolean>; onclose: () => void } =
		$props();

	const MOST_USED = 12;

	let catalog = $state<CatalogExercise[] | null>(null);
	let loadFailed = $state(false);
	let q = $state('');
	let group = $state<MuscleGroup | null>(null);
	/** Specific muscles within `group`; none picked means the whole group. */
	let muscles = $state<Muscle[]>([]);
	let force = $state<Force | null>(null);
	const added = new SvelteSet<string>();

	$effect(() => {
		api.catalog().then(
			(c) => (catalog = c),
			() => (loadFailed = true)
		);
	});

	let filtered = $derived(q.trim() !== '' || group !== null || force !== null);
	let ranked = $derived(
		catalog
			? queryExercises(catalog, {
					q,
					muscles: muscles.length ? muscles : group ? GROUP_MUSCLES[group] : null,
					force,
					sort: 'used'
				})
			: []
	);
	let sections = $derived.by(() => {
		if (filtered) return [{ title: '', rows: ranked }];
		const mostUsed = ranked.filter((e) => e.usedCount > 0).slice(0, MOST_USED);
		const shown = new Set(mostUsed.map((e) => e.id));
		const favorites = ranked.filter((e) => e.starred && !shown.has(e.id));
		const all = [...ranked].sort((a, b) => a.name.localeCompare(b.name));
		return [
			{ title: 'Most used', rows: mostUsed },
			{ title: 'Favorites', rows: favorites },
			{ title: 'All', rows: all }
		].filter((s) => s.rows.length);
	});

	function pickGroup(g: MuscleGroup) {
		group = group === g ? null : g;
		muscles = [];
	}
	function toggleMuscle(m: Muscle) {
		muscles = muscles.includes(m) ? muscles.filter((x) => x !== m) : [...muscles, m];
	}
	function toggleForce(f: Force) {
		force = force === f ? null : f;
	}

	async function add(e: CatalogExercise) {
		if (added.has(e.id)) return;
		added.add(e.id);
		if (!(await onpick(e.id))) added.delete(e.id);
	}

	function muscleLabel(m: string | null): string {
		if (!m) return '';
		return isMuscle(m) ? MUSCLE_LABEL[m] : m[0].toUpperCase() + m.slice(1);
	}
	/** "Mid back (rhomboids)" → ["Mid back", "rhomboids"], so the gloss can sit quieter. */
	function labelParts(m: Muscle): [string, string | null] {
		const [main, gloss] = MUSCLE_LABEL[m].split(' (');
		return [main, gloss ? gloss.replace(/\)$/, '') : null];
	}
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && onclose()} />

<div class="backdrop" onclick={onclose} role="presentation"></div>
<div class="sheet" role="dialog" aria-label="Add exercises">
	<div class="grab"></div>
	<div class="filters">
		<input
			class="search"
			type="search"
			placeholder="Search exercises or muscles…"
			bind:value={q}
			autocomplete="off"
			autocapitalize="none"
			autocorrect="off"
		/>
		<div class="chips groups" role="group" aria-label="Filter">
			{#each BIG6 as g (g)}
				<button
					class="chip"
					style="--hue: var(--muscle-{g.toLowerCase()})"
					aria-pressed={group === g}
					onclick={() => pickGroup(g)}>{g}</button
				>
			{/each}
			<button class="chip force" aria-pressed={force === 'push'} onclick={() => toggleForce('push')}
				>Push</button
			>
			<button class="chip force" aria-pressed={force === 'pull'} onclick={() => toggleForce('pull')}
				>Pull</button
			>
		</div>
		{#if group && GROUP_MUSCLES[group].length > 1}
			<div
				class="chips muscles"
				role="group"
				aria-label="{group} muscles"
				style="--hue: var(--muscle-{group.toLowerCase()})"
			>
				{#each GROUP_MUSCLES[group] as m (m)}
					{@const [main, gloss] = labelParts(m)}
					<button class="chip" aria-pressed={muscles.includes(m)} onclick={() => toggleMuscle(m)}>
						{main}{#if gloss}<span class="gloss">{gloss}</span>{/if}
					</button>
				{/each}
			</div>
		{/if}
	</div>

	<ul class="list">
		{#if loadFailed}
			<li class="empty">Couldn’t load exercises. Close and try again.</li>
		{:else if catalog === null}
			<li class="empty">Loading exercises…</li>
		{:else if ranked.length === 0}
			<li class="empty">No matches</li>
		{:else}
			{#each sections as section (section.title)}
				{#if section.title}
					<li class="section label">{section.title}</li>
				{/if}
				{#each section.rows as e (e.id)}
					{@const isAdded = added.has(e.id)}
					<li>
						<button class="item" class:added={isAdded} aria-disabled={isAdded} onclick={() => add(e)}>
							<span class="main">
								<span class="name">{e.name}</span>
								<span class="meta">{muscleLabel(e.primaryMuscle)}</span>
							</span>
							{#if isAdded}
								<span class="check" aria-label="added">✓</span>
							{:else if e.usedCount > 0}
								<span class="count num" aria-label="{e.usedCount} sessions this year"
									>×{e.usedCount}</span
								>
							{/if}
						</button>
					</li>
				{/each}
			{/each}
		{/if}
	</ul>

	<div class="donebar">
		<button class="done" class:primary={added.size > 0} onclick={onclose}>
			{#if added.size}Done · <span class="num">{added.size}</span>{:else}Close{/if}
		</button>
	</div>
</div>

<style>
	.backdrop {
		position: fixed;
		inset: 0;
		z-index: 50;
		background: rgba(0, 0, 0, 0.55);
	}
	.sheet {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		z-index: 51;
		height: 88vh;
		height: 88dvh;
		max-width: var(--maxw);
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		background: var(--surface);
		border-top: var(--border);
		border-radius: var(--r-lg) var(--r-lg) 0 0;
	}
	.grab {
		width: 40px;
		height: 4px;
		border-radius: 2px;
		background: var(--steel-2);
		margin: var(--sp-2) auto var(--sp-1);
		flex: none;
	}
	.filters {
		flex: none;
		display: flex;
		flex-direction: column;
		gap: var(--sp-2);
		padding: var(--sp-2) var(--sp-3) var(--sp-3);
		border-bottom: var(--border);
	}
	.search {
		min-height: var(--tap);
		padding: 0 var(--sp-4);
		font-family: var(--font-body);
		font-size: 1rem;
		border: var(--border);
		border-radius: var(--r-sm);
		background: var(--surface-2);
		color: var(--chalk);
	}
	.search::placeholder {
		color: var(--chalk-faint);
	}
	.search:focus {
		outline: 2px solid var(--chalk-dim);
		outline-offset: -1px;
		background: var(--bg);
	}
	.chips {
		--hue: var(--chalk-dim);
		display: grid;
		gap: var(--sp-1);
	}
	.groups {
		grid-template-columns: repeat(4, 1fr);
	}
	.muscles {
		display: flex;
		overflow-x: auto;
		scrollbar-width: none;
		margin: 0 calc(-1 * var(--sp-3));
		padding: 0 var(--sp-3);
	}
	.muscles .chip {
		flex: none;
		padding: 0 var(--sp-3);
	}
	.chip {
		min-height: var(--tap);
		padding: 0 var(--sp-1);
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.35em;
		border: var(--border);
		border-radius: var(--r-pill);
		background: var(--surface-2);
		color: var(--chalk-dim);
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.05em;
		font-size: var(--text-sm);
		font-weight: 600;
		white-space: nowrap;
		cursor: pointer;
	}
	.groups .chip:not(.force)::before {
		content: '';
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--hue);
		flex: none;
	}
	.chip.force {
		border-style: dashed;
	}
	.chip[aria-pressed='true'] {
		color: var(--chalk);
		border: 1px solid var(--hue);
		background: color-mix(in srgb, var(--hue) 22%, var(--surface-2));
	}
	.gloss {
		text-transform: none;
		letter-spacing: 0;
		font-family: var(--font-body);
		font-weight: 400;
		color: var(--chalk-faint);
	}
	.chip[aria-pressed='true'] .gloss {
		color: var(--chalk-dim);
	}
	.list {
		list-style: none;
		margin: 0;
		padding: 0;
		overflow-y: auto;
		flex: 1;
		overscroll-behavior: contain;
	}
	.section {
		padding: var(--sp-3) var(--sp-4) var(--sp-1);
		background: var(--surface);
		position: sticky;
		top: 0;
		z-index: 1;
	}
	.item {
		width: 100%;
		display: flex;
		align-items: center;
		gap: var(--sp-3);
		padding: var(--sp-2) var(--sp-4);
		min-height: 56px;
		border: none;
		border-bottom: var(--border);
		background: transparent;
		text-align: left;
		cursor: pointer;
		color: inherit;
	}
	.item:active {
		background: var(--surface-2);
	}
	.item.added {
		background: color-mix(in srgb, var(--success) 10%, transparent);
		cursor: default;
	}
	.main {
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
		min-width: 0;
		flex: 1;
	}
	.name {
		font-family: var(--font-display);
		font-size: 1rem;
		font-weight: 600;
		letter-spacing: 0.02em;
		color: var(--chalk);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.meta {
		font-size: var(--text-sm);
		color: var(--chalk-dim);
	}
	.count {
		flex: none;
		font-size: var(--text-sm);
		color: var(--chalk-dim);
	}
	.check {
		flex: none;
		font-size: var(--text-lg);
		font-weight: 700;
		color: var(--success);
	}
	.empty {
		padding: var(--sp-6);
		text-align: center;
		color: var(--chalk-dim);
	}
	.donebar {
		flex: none;
		padding: var(--sp-2) var(--sp-3) calc(var(--sp-2) + env(safe-area-inset-bottom));
		border-top: var(--border);
	}
	.done {
		width: 100%;
		min-height: 52px;
		border: var(--border);
		border-radius: var(--r-md);
		background: var(--surface-2);
		color: var(--chalk);
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.1em;
		font-size: var(--text-base);
		font-weight: 700;
		cursor: pointer;
	}
	.done.primary {
		border-color: transparent;
		background: var(--molten);
		color: var(--molten-ink);
	}
	.done.primary:active {
		background: var(--molten-press);
	}
</style>
