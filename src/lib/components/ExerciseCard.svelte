<script lang="ts">
	import type { ExerciseCard, SetRow as SetRowT } from '$lib/workoutClient';
	import SetRow from './SetRow.svelte';

	let {
		card,
		isFirst,
		isLast,
		oncommitset,
		oncompleteset,
		ondeleteset,
		onaddset,
		onremove,
		onmoveup,
		onmovedown
	}: {
		card: ExerciseCard;
		isFirst: boolean;
		isLast: boolean;
		oncommitset: (setId: string, patch: { weight?: string | null; reps?: number | null }) => void;
		oncompleteset: (set: SetRowT) => void;
		ondeleteset: (setId: string) => void;
		onaddset: () => void;
		onremove: () => void;
		onmoveup: () => void;
		onmovedown: () => void;
	} = $props();

	let menuOpen = $state(false);
</script>

<section class="excard">
	<header>
		<h2>{card.name}</h2>
		<div class="menu">
			<button class="kebab" onclick={() => (menuOpen = !menuOpen)} aria-label="exercise options">
				⋯
			</button>
			{#if menuOpen}
				<div class="dropdown" role="menu">
					<button onclick={() => { onmoveup(); menuOpen = false; }} disabled={isFirst}>
						Move up
					</button>
					<button onclick={() => { onmovedown(); menuOpen = false; }} disabled={isLast}>
						Move down
					</button>
					<button class="danger" onclick={() => { onremove(); menuOpen = false; }}>
						Remove exercise
					</button>
				</div>
			{/if}
		</div>
	</header>

	<div class="colhead">
		<span>Set</span>
		<span class="prev">Previous</span>
		<span>Weight</span>
		<span>Reps</span>
		<span class="ck">✓</span>
	</div>

	{#each card.sets as set, i (set.id)}
		<SetRow
			{set}
			setNumber={i + 1}
			prev={card.previous[i]}
			oncommit={(patch) => oncommitset(set.id, patch)}
			oncomplete={() => oncompleteset(set)}
			ondelete={() => ondeleteset(set.id)}
		/>
	{/each}

	<button class="addset" onclick={onaddset}>+ Add Set</button>
</section>

<style>
	.excard {
		background: var(--surface);
		border: var(--border);
		border-radius: var(--r-lg);
		overflow: hidden;
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.6rem 0.9rem;
		background: var(--surface-2);
		border-bottom: var(--border);
	}
	h2 {
		margin: 0;
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.04em;
		font-size: 1.05rem;
		font-weight: 600;
		color: var(--chalk);
	}
	.menu {
		position: relative;
	}
	.kebab {
		min-height: 40px;
		min-width: 40px;
		border: none;
		background: transparent;
		font-size: 1.4rem;
		color: var(--chalk-dim);
		cursor: pointer;
		line-height: 1;
	}
	.dropdown {
		position: absolute;
		right: 0;
		top: 44px;
		z-index: 20;
		background: var(--surface);
		border: var(--border);
		border-radius: var(--r-sm);
		box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
		display: flex;
		flex-direction: column;
		min-width: 180px;
		overflow: hidden;
	}
	.dropdown button {
		text-align: left;
		padding: 0.8rem 1rem;
		min-height: 48px;
		border: none;
		background: var(--surface);
		font-size: var(--text-base);
		cursor: pointer;
		color: var(--chalk);
	}
	.dropdown button:disabled {
		color: var(--chalk-faint);
	}
	.dropdown button:not(:last-child) {
		border-bottom: var(--border);
	}
	.dropdown .danger {
		color: var(--danger);
	}
	.colhead {
		display: grid;
		grid-template-columns: 2.2rem 1fr 1fr 1fr 3.2rem;
		gap: 0.4rem;
		padding: 0.5rem 0.6rem 0.2rem;
		font-family: var(--font-display);
		font-size: var(--text-xs);
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: var(--chalk-faint);
		text-align: center;
	}
	.colhead .prev {
		text-align: center;
	}
	.addset {
		width: 100%;
		padding: 0.85rem;
		min-height: 50px;
		border: none;
		border-top: var(--border);
		background: transparent;
		color: var(--molten);
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.08em;
		font-weight: 600;
		font-size: var(--text-sm);
		cursor: pointer;
	}
	.addset:active {
		background: var(--surface-2);
	}
</style>
