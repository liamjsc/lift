<script lang="ts">
	import { goto } from '$app/navigation';
	import { authClient } from '$lib/auth-client';
	import { api, type ExerciseCard as Card, type SetRow } from '$lib/workoutClient';
	import ExerciseCardView from '$lib/components/ExerciseCard.svelte';
	import RestTimer from '$lib/components/RestTimer.svelte';
	import AddExerciseSheet from '$lib/components/AddExerciseSheet.svelte';

	type Status = 'planned' | 'active' | 'completed' | null;

	let { data } = $props();

	// Local, mutable copy of the server payload — the screen edits this optimistically and
	// reconciles ids/values from the API responses.
	let exercises = $state<Card[]>(structuredClone(data.workout.exercises));
	let status = $state<Status>(data.workout.status);
	let title = $state<string | null>(data.workout.title);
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
		// Completing a set on the upcoming (planned) workout implicitly starts it (server mirrors this).
		if (nowDone) {
			if (status === 'planned') status = 'active';
			startRest();
		}
	}

	function startWorkout() {
		status = 'active';
		api.startWorkout().catch(fail);
	}

	function finishWorkout() {
		const done = exercises.length;
		api
			.finishWorkout()
			.then(() => {
				flash = `Workout complete — ${done} exercise${done === 1 ? '' : 's'} logged 💪`;
				setTimeout(() => (flash = null), 4000);
			})
			.catch(fail);
		// Session is now completed; the screen resets to the empty/next state.
		status = null;
		title = null;
		exercises = [];
		restActive = false;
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
			if (status === null) status = 'active'; // first manual add starts a session
		} catch (e) {
			fail(e);
		}
	}

	let eyebrow = $derived(status === 'planned' ? 'Upcoming workout' : "Today's workout");
	let heading = $derived(
		status === 'planned' ? (title ?? 'Planned workout') : (title ?? dateLabel)
	);
	// Bottom thumb-zone shows the rest timer while counting, else the primary lifecycle action.
	let showActionBar = $derived(!restActive && (status === 'planned' || status === 'active'));

	async function signOut() {
		await authClient.signOut();
		goto('/login');
	}
</script>

<svelte:head>
	<title>Workout — lift</title>
</svelte:head>

<header class="top">
	<div>
		<span class="eyebrow">{eyebrow}</span>
		<h1>{heading}</h1>
		{#if status === 'planned'}
			<span class="badge">Ready to start · {exercises.length} exercise{exercises.length === 1 ? '' : 's'}</span>
		{/if}
	</div>
	<div class="navbtns">
		<a class="histlink" href="/">Home</a>
		<a class="histlink" href="/history">History</a>
		<button class="signout" onclick={signOut} aria-label="sign out" title="Sign out">⏻</button>
	</div>
</header>

<main class:resting={restActive} class:hasbar={showActionBar}>
	{#if exercises.length === 0}
		<div class="empty">
			<p>No workout queued.</p>
			<p class="sub">Add an exercise to start, or ask your agent to plan one.</p>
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

{#if showActionBar}
	<div class="actionbar">
		{#if status === 'planned'}
			<button class="start" onclick={startWorkout}>Start workout</button>
		{:else}
			<button class="finish" onclick={finishWorkout}>Finish workout</button>
		{/if}
	</div>
{/if}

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
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 1rem 1rem 0.25rem;
	}
	.navbtns {
		flex: none;
		display: flex;
		align-items: center;
		gap: 0.25rem;
	}
	.histlink {
		min-height: 44px;
		display: inline-flex;
		align-items: center;
		padding: 0 0.75rem;
		border-radius: 10px;
		color: #2563eb;
		font-weight: 600;
		font-size: 0.9rem;
		text-decoration: none;
	}
	.histlink:active {
		background: #eff6ff;
	}
	.signout {
		flex: none;
		min-width: 44px;
		min-height: 44px;
		border: none;
		border-radius: 10px;
		background: transparent;
		color: #94a3b8;
		font-size: 1.3rem;
		cursor: pointer;
	}
	.signout:active {
		background: #e2e8f0;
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
	.badge {
		display: inline-block;
		margin-top: 0.4rem;
		padding: 0.2rem 0.6rem;
		border-radius: 999px;
		background: #ede9fe;
		color: #6d28d9;
		font-size: 0.72rem;
		font-weight: 700;
	}
	main {
		max-width: 32rem;
		margin: 0 auto;
		padding: 0.75rem 0.75rem calc(1.5rem + env(safe-area-inset-bottom));
	}
	main.resting,
	main.hasbar {
		padding-bottom: 6.5rem; /* clear the fixed rest-timer / action bar */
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
	.empty .sub {
		font-size: 0.9rem;
		color: #94a3b8;
		margin-top: -0.25rem;
	}
	.actionbar {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		z-index: 40;
		padding: 0.6rem max(0.75rem, env(safe-area-inset-left))
			calc(0.6rem + env(safe-area-inset-bottom)) max(0.75rem, env(safe-area-inset-right));
		background: #ffffffee;
		backdrop-filter: blur(8px);
		border-top: 1px solid #e2e8f0;
	}
	.actionbar button {
		width: 100%;
		max-width: 32rem;
		margin: 0 auto;
		display: block;
		min-height: 56px;
		border-radius: 12px;
		font-size: 1.05rem;
		font-weight: 800;
		cursor: pointer;
	}
	.start {
		border: none;
		background: #16a34a;
		color: #fff;
	}
	.start:active {
		background: #15803d;
	}
	.finish {
		border: 1.5px solid #cbd5e1;
		background: #fff;
		color: #0f172a;
	}
	.finish:active {
		background: #f1f5f9;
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
