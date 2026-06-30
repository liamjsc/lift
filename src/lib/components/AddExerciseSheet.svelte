<script lang="ts">
	import { api, type ExerciseSearchResult } from '$lib/workoutClient';

	let { onpick, onclose }: { onpick: (id: string) => void; onclose: () => void } = $props();

	let q = $state('');
	let results = $state<ExerciseSearchResult[]>([]);
	let loading = $state(false);
	let token = 0;

	async function run(query: string) {
		const mine = ++token;
		loading = true;
		try {
			const r = await api.search(query);
			if (mine === token) results = r;
		} catch {
			if (mine === token) results = [];
		} finally {
			if (mine === token) loading = false;
		}
	}

	let timer: ReturnType<typeof setTimeout>;
	function onInput() {
		clearTimeout(timer);
		timer = setTimeout(() => run(q), 180);
	}

	$effect(() => {
		run(''); // initial list
	});
</script>

<div class="backdrop" onclick={onclose} role="presentation"></div>
<div class="sheet" role="dialog" aria-label="Add exercise">
	<div class="grab"></div>
	<div class="searchbar">
		<input
			class="search"
			type="text"
			placeholder="Search exercises…"
			bind:value={q}
			oninput={onInput}
			autocomplete="off"
			autocapitalize="none"
			autocorrect="off"
		/>
		<button class="cancel" onclick={onclose}>Cancel</button>
	</div>
	<ul class="list">
		{#if loading && results.length === 0}
			<li class="empty">Searching…</li>
		{:else if results.length === 0}
			<li class="empty">No matches</li>
		{:else}
			{#each results as r (r.id)}
				<li>
					<button class="item" onclick={() => onpick(r.id)}>
						<span class="name">{r.name}</span>
						<span class="meta">{r.equipment ?? r.loadType}</span>
					</button>
				</li>
			{/each}
		{/if}
	</ul>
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
		height: 80vh;
		display: flex;
		flex-direction: column;
		background: var(--surface);
		border-top: var(--border);
		border-radius: 18px 18px 0 0;
		box-shadow: 0 -8px 30px rgba(0, 0, 0, 0.5);
	}
	.grab {
		width: 40px;
		height: 4px;
		border-radius: 2px;
		background: var(--steel-2);
		margin: 0.6rem auto 0.3rem;
	}
	.searchbar {
		display: flex;
		gap: 0.5rem;
		padding: 0.5rem 0.9rem;
		border-bottom: var(--border);
	}
	.search {
		flex: 1;
		min-height: 48px;
		padding: 0 0.9rem;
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
		outline: 2px solid var(--molten);
		background: var(--bg);
	}
	.cancel {
		min-height: 48px;
		padding: 0 0.9rem;
		border: none;
		background: transparent;
		color: var(--molten);
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.06em;
		font-weight: 600;
		font-size: var(--text-sm);
		cursor: pointer;
	}
	.list {
		list-style: none;
		margin: 0;
		padding: 0 0 env(safe-area-inset-bottom);
		overflow-y: auto;
		flex: 1;
	}
	.item {
		width: 100%;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.15rem;
		padding: 0.75rem 1rem;
		min-height: 56px;
		border: none;
		border-bottom: var(--border);
		background: transparent;
		text-align: left;
		cursor: pointer;
	}
	.item:active {
		background: var(--surface-2);
	}
	.name {
		font-family: var(--font-display);
		font-size: 1rem;
		font-weight: 600;
		letter-spacing: 0.02em;
		color: var(--chalk);
	}
	.meta {
		font-size: var(--text-sm);
		color: var(--chalk-dim);
		text-transform: capitalize;
	}
	.empty {
		padding: 2rem;
		text-align: center;
		color: var(--chalk-dim);
	}
</style>
