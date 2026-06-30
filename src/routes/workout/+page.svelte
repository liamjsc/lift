<script lang="ts">
	import { api, type ExerciseCard as Card, type SetRow } from '$lib/workoutClient';
	import ExerciseCardView from '$lib/components/ExerciseCard.svelte';
	import RestTimer from '$lib/components/RestTimer.svelte';
	import AddExerciseSheet from '$lib/components/AddExerciseSheet.svelte';

	let { data } = $props();

	// Local, mutable copy of the server payload — the screen edits this optimistically and
	// reconciles ids/values from the API responses.
	let exercises = $state<Card[]>(structuredClone(data.workout.exercises));
	let dateLabel = $derived(formatDate(data.workout.date));

	let sheetOpen = $state(false);
	let flash = $state<string | null>(null);

	// Rest timer
	const REST_DEFAULT = 120;
	let restSeconds = $state(0);
	let restActive = $state(false);
	let restKey = $state(0); // bump to remount the timer (fresh countdown)

	function formatDate(d: string): string {
		const [y, m, day] = d.split('-').map(Number);
		return new Date(y, m - 1, day).toLocaleDateString(undefined, {
			weekday: 'short',
			month: 'short',
			day: 'numeric'
		});
	}

	function fail(e: unknown) {
		flash = e instanceof Error ? e.message : 'Something went wrong';
		setTimeout(() => (flash = null), 3500);
	}

	function startRest() {
		restSeconds = REST_DEFAULT;
		restActive = true;
		restKey += 1;
	}

	function findSet(setId: string): SetRow | undefined {
		for (const c of exercises) {
			const s = c.sets.find((x) => x.id === setId);
			if (s) return s;
		}
		return undefined;
	}

	function commitSet(setId: string, patch: { weight?: string | null; reps?: number | null }) {
		const s = findSet(setId);
		if (!s) return;
		if ('weight' in patch) s.weight = patch.weight ?? null;
		if ('reps' in patch) s.reps = patch.reps ?? null;
		api.updateSet(setId, patch).catch(fail);
	}

	function completeSet(set: SetRow) {
		const nowDone = set.completedAt == null;
		set.completedAt = nowDone ? new Date().toISOString() : null;
		api
			.updateSet(set.id, { completed: nowDone })
			.then((srv) => (set.completedAt = srv.completedAt))
			.catch(fail);
		if (nowDone) startRest();
	}

	function deleteSet(card: Card, setId: string) {
		card.sets = card.sets.filter((s) => s.id !== setId);
		api.deleteSet(setId).catch(fail);
	}

	async function addSet(card: Card) {
		try {
			const set = await api.addSet(card.sessionExerciseId);
			card.sets.push(set);
		} catch (e) {
			fail(e);
		}
	}

	function removeExercise(card: Card) {
		exercises = exercises.filter((c) => c.sessionExerciseId !== card.sessionExerciseId);
		api.removeExercise(card.sessionExerciseId).catch(fail);
	}

	function move(card: Card, dir: -1 | 1) {
		const i = exercises.findIndex((c) => c.sessionExerciseId === card.sessionExerciseId);
		const j = i + dir;
		if (i < 0 || j < 0 || j >= exercises.length) return;
		const next = [...exercises];
		[next[i], next[j]] = [next[j], next[i]];
		exercises = next;
		api.reorderExercises(next.map((c) => c.sessionExerciseId)).catch(fail);
	}

	async function pickExercise(exerciseId: string) {
		sheetOpen = false;
		try {
			const card = await api.addExercise(exerciseId);
			exercises.push(card);
		} catch (e) {
			fail(e);
		}
	}
</script>

<svelte:head>
	<title>Workout — lift</title>
</svelte:head>

<header class="top">
	<div>
		<span class="eyebrow">Today's workout</span>
		<h1>{dateLabel}</h1>
	</div>
</header>

<main class:resting={restActive}>
	{#if exercises.length === 0}
		<div class="empty">
			<p>No exercises yet.</p>
			<button class="primary" onclick={() => (sheetOpen = true)}>+ Add your first exercise</button>
		</div>
	{:else}
		<div class="cards">
			{#each exercises as card, i (card.sessionExerciseId)}
				<ExerciseCardView
					{card}
					isFirst={i === 0}
					isLast={i === exercises.length - 1}
					oncommitset={commitSet}
					oncompleteset={completeSet}
					ondeleteset={(setId) => deleteSet(card, setId)}
					onaddset={() => addSet(card)}
					onremove={() => removeExercise(card)}
					onmoveup={() => move(card, -1)}
					onmovedown={() => move(card, 1)}
				/>
			{/each}
		</div>
		<button class="addex" onclick={() => (sheetOpen = true)}>+ Add Exercise</button>
	{/if}
</main>

{#if flash}
	<div class="flash" role="alert">{flash}</div>
{/if}

{#if restActive}
	{#key restKey}
		<RestTimer bind:seconds={restSeconds} onskip={() => (restActive = false)} />
	{/key}
{/if}

{#if sheetOpen}
	<AddExerciseSheet onpick={pickExercise} onclose={() => (sheetOpen = false)} />
{/if}

<style>
	:global(body) {
		background: #f1f5f9;
	}
	.top {
		padding: 1rem 1rem 0.25rem;
	}
	.eyebrow {
		font-size: 0.72rem;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: #94a3b8;
		font-weight: 700;
	}
	h1 {
		margin: 0.1rem 0 0;
		font-size: 1.5rem;
		color: #0f172a;
	}
	main {
		max-width: 32rem;
		margin: 0 auto;
		padding: 0.75rem 0.75rem calc(1.5rem + env(safe-area-inset-bottom));
	}
	main.resting {
		padding-bottom: 6.5rem; /* clear the fixed rest-timer bar */
	}
	.cards {
		display: flex;
		flex-direction: column;
		gap: 0.85rem;
	}
	.addex {
		width: 100%;
		margin-top: 1rem;
		padding: 1rem;
		min-height: 56px;
		border: 1.5px dashed #cbd5e1;
		border-radius: 12px;
		background: transparent;
		color: #2563eb;
		font-weight: 700;
		font-size: 1rem;
		cursor: pointer;
	}
	.addex:active {
		background: #eff6ff;
	}
	.empty {
		text-align: center;
		padding: 3rem 1rem;
		color: #64748b;
	}
	.primary {
		margin-top: 1rem;
		padding: 1rem 1.5rem;
		min-height: 56px;
		border: none;
		border-radius: 12px;
		background: #2563eb;
		color: #fff;
		font-weight: 700;
		font-size: 1rem;
		cursor: pointer;
	}
	.flash {
		position: fixed;
		left: 50%;
		bottom: calc(5.5rem + env(safe-area-inset-bottom));
		transform: translateX(-50%);
		z-index: 60;
		max-width: 90vw;
		padding: 0.7rem 1.1rem;
		background: #1e293b;
		color: #fee2e2;
		border-radius: 10px;
		font-size: 0.9rem;
		box-shadow: 0 6px 20px rgba(0, 0, 0, 0.3);
	}
</style>
