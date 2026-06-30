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

<section class="card">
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

	<div class="head">
		<span class="num">Set</span>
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
	.card {
		background: #fff;
		border: 1px solid #e2e8f0;
		border-radius: 14px;
		overflow: hidden;
		box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.7rem 0.9rem;
		background: #f1f5f9;
		border-bottom: 1px solid #e2e8f0;
	}
	h2 {
		margin: 0;
		font-size: 1.05rem;
		font-weight: 700;
		color: #0f172a;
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
		color: #64748b;
		cursor: pointer;
		line-height: 1;
	}
	.dropdown {
		position: absolute;
		right: 0;
		top: 44px;
		z-index: 20;
		background: #fff;
		border: 1px solid #e2e8f0;
		border-radius: 10px;
		box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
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
		background: #fff;
		font-size: 0.95rem;
		cursor: pointer;
		color: #0f172a;
	}
	.dropdown button:disabled {
		color: #cbd5e1;
	}
	.dropdown button:not(:last-child) {
		border-bottom: 1px solid #f1f5f9;
	}
	.dropdown .danger {
		color: #dc2626;
	}
	.head {
		display: grid;
		grid-template-columns: 2.2rem 1fr 1fr 1fr 3.2rem;
		gap: 0.4rem;
		padding: 0.4rem 0.6rem;
		font-size: 0.72rem;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: #94a3b8;
		text-align: center;
	}
	.head .prev {
		text-align: center;
	}
	.addset {
		width: 100%;
		padding: 0.85rem;
		min-height: 50px;
		border: none;
		border-top: 1px solid #f1f5f9;
		background: #f8fafc;
		color: #2563eb;
		font-weight: 700;
		font-size: 0.95rem;
		cursor: pointer;
	}
	.addset:active {
		background: #eff6ff;
	}
</style>
