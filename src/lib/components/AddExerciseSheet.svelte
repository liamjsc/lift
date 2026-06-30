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
		background: rgba(15, 23, 42, 0.4);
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
		background: #fff;
		border-radius: 18px 18px 0 0;
		box-shadow: 0 -8px 30px rgba(0, 0, 0, 0.25);
	}
	.grab {
		width: 40px;
		height: 4px;
		border-radius: 2px;
		background: #cbd5e1;
		margin: 0.6rem auto 0.3rem;
	}
	.searchbar {
		display: flex;
		gap: 0.5rem;
		padding: 0.5rem 0.9rem;
		border-bottom: 1px solid #eef2f6;
	}
	.search {
		flex: 1;
		min-height: 48px;
		padding: 0 0.9rem;
		font-size: 1rem;
		border: 1px solid #e2e8f0;
		border-radius: 10px;
		background: #f8fafc;
	}
	.search:focus {
		outline: 2px solid #2563eb;
		background: #fff;
	}
	.cancel {
		min-height: 48px;
		padding: 0 0.9rem;
		border: none;
		background: transparent;
		color: #2563eb;
		font-weight: 600;
		font-size: 0.95rem;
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
		border-bottom: 1px solid #f1f5f9;
		background: #fff;
		text-align: left;
		cursor: pointer;
	}
	.item:active {
		background: #eff6ff;
	}
	.name {
		font-size: 1rem;
		font-weight: 600;
		color: #0f172a;
	}
	.meta {
		font-size: 0.8rem;
		color: #94a3b8;
		text-transform: capitalize;
	}
	.empty {
		padding: 2rem;
		text-align: center;
		color: #94a3b8;
	}
</style>
