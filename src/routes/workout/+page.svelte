<script lang="ts">
	import { goto } from '$app/navigation';
	import { api, type ExerciseCard as Card, type SetRow } from '$lib/workoutClient';
	import { planFillDown } from '$lib/fillDown';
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

	// Runs of consecutive exercises sharing a supersetGroup, so a pair (or chain) can render
	// inside one shared wrapper card. Singles pass through ungrouped; `i` keeps the position
	// in `exercises` for isFirst/isLast/move.
	let grouped = $derived.by(() => {
		const out: { key: string; items: { card: Card; i: number }[] }[] = [];
		exercises.forEach((card, i) => {
			const prev = out[out.length - 1];
			if (
				card.supersetGroup &&
				prev &&
				prev.items[prev.items.length - 1].card.supersetGroup === card.supersetGroup
			) {
				prev.items.push({ card, i });
			} else {
				out.push({ key: card.sessionExerciseId, items: [{ card, i }] });
			}
		});
		return out;
	});
	let flash = $state<string | null>(null);

	// Rest timer. Hidden for now — flip to true to re-enable (auto-start on set completion +
	// the bottom countdown bar). All the timer code below is kept intact behind this flag.
	const REST_TIMER_ENABLED = false;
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

	function applyPatch(set: SetRow, patch: { weight?: string | null; reps?: number | null }) {
		if ('weight' in patch) set.weight = patch.weight ?? null;
		if ('reps' in patch) set.reps = patch.reps ?? null;
	}

	function commitSet(setId: string, patch: { weight?: string | null; reps?: number | null }) {
		const card = exercises.find((c) => c.sets.some((x) => x.id === setId));
		if (!card) return;
		const idx = card.sets.findIndex((x) => x.id === setId);
		applyPatch(card.sets[idx], patch);
		api.updateSet(setId, patch).catch(fail);
		// Fill-down: carry the edited weight/reps to the later sets that aren't logged yet, so you
		// only type a change once (e.g. drop set 2 to 7 reps → sets 3 & 4 follow). Completed sets
		// are left untouched.
		for (const u of planFillDown(card.sets, idx, patch)) {
			const target = card.sets.find((x) => x.id === u.id);
			if (!target) continue;
			applyPatch(target, u.patch);
			api.updateSet(u.id, u.patch).catch(fail);
		}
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
			if (REST_TIMER_ENABLED) startRest();
		}
	}

	function startWorkout() {
		status = 'active';
		api.startWorkout().catch(fail);
	}

	async function finishWorkout() {
		let sessionId: string | null = null;
		try {
			({ sessionId } = await api.finishWorkout());
		} catch (e) {
			fail(e);
			return;
		}
		// Session is now completed; the screen resets, then we show its summary.
		status = null;
		title = null;
		exercises = [];
		restActive = false;
		if (sessionId) await goto(`/workout/summary/${sessionId}`);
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

	// Adds from the picker run one at a time in tap order: the first may create today's session,
	// and each takes the next position.
	let adding: Promise<unknown> = Promise.resolve();
	function pickExercise(exerciseId: string): Promise<boolean> {
		const run = adding.then(async () => {
			try {
				exercises.push(await api.addExercise(exerciseId));
				return true;
			} catch (e) {
				fail(e);
				return false;
			}
		});
		adding = run;
		return run;
	}

	// "New workout": today's empty session, then the picker. Offered only when nothing is queued or
	// in progress, so the server hands back an existing session only if one appeared since load.
	let starting = $state(false);
	async function newWorkout() {
		starting = true;
		try {
			const s = await api.newWorkout();
			if (s.status !== 'active') return location.reload();
			status = 'active';
			title = s.title;
			sheetOpen = true;
		} catch (e) {
			fail(e);
		} finally {
			starting = false;
		}
	}

	let editingTitle = $state(false);
	let titleDraft = $state('');
	function editTitle() {
		titleDraft = title ?? '';
		editingTitle = true;
	}
	async function saveTitle() {
		if (!editingTitle) return;
		editingTitle = false;
		const prev = title;
		title = titleDraft.trim() || null;
		if (title === prev) return;
		try {
			title = await api.setTitle(titleDraft);
		} catch (e) {
			title = prev;
			fail(e);
		}
	}
	function onTitleKey(e: KeyboardEvent) {
		if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
		if (e.key === 'Escape') editingTitle = false;
	}

	// Load a Workout Template from the active regimen into the upcoming session, then refresh.
	let loadingTemplate = $state<string | null>(null);
	async function loadTemplate(id: string) {
		loadingTemplate = id;
		try {
			const r = await fetch(`/api/templates/${id}/load`, { method: 'POST' });
			if (!r.ok) throw new Error('could not load workout');
			location.reload();
		} catch (e) {
			fail(e);
			loadingTemplate = null;
		}
	}

	let eyebrow = $derived(status === 'planned' ? 'Upcoming workout' : "Today's workout");
	let heading = $derived(
		title ?? (status === 'planned' ? 'Planned workout' : status === 'active' ? 'Workout' : dateLabel)
	);
	// Bottom thumb-zone shows the rest timer while counting, else the primary lifecycle action.
	// An in-progress workout with nothing in it has nothing to finish.
	let showActionBar = $derived(
		!restActive && (status === 'planned' || (status === 'active' && exercises.length > 0))
	);
</script>

<svelte:head>
	<title>Workout — lift</title>
</svelte:head>

<header class="pagehead">
	<span class="eyebrow">{eyebrow}</span>
	{#if editingTitle}
		<input
			class="page-title title-input"
			aria-label="Workout name"
			placeholder="Workout"
			maxlength="80"
			bind:value={titleDraft}
			onblur={saveTitle}
			onkeydown={onTitleKey}
			{@attach (el) => el.focus()}
		/>
	{:else if status === 'active'}
		<h1 class="page-title">
			<button class="title-btn" title="Rename workout" onclick={editTitle}
				>{heading}<span class="edit" aria-hidden="true">✎</span></button
			>
		</h1>
	{:else}
		<h1 class="page-title">{heading}</h1>
	{/if}
	{#if status === 'planned'}
		<span class="badge num"
			>Ready to start · {exercises.length} exercise{exercises.length === 1 ? '' : 's'}</span
		>
	{/if}
</header>

<main class:resting={restActive} class:hasbar={showActionBar}>
	{#if status === null}
		{#if data.regimen && data.regimen.templates.length}
			<section class="picklist">
				<div class="eyebrow">{data.regimen.name}</div>
				<h2 class="section-title">Pick today’s workout</h2>
				<div class="tmpls">
					{#each data.regimen.templates as t (t.id)}
						<button class="tmpl" onclick={() => loadTemplate(t.id)} disabled={loadingTemplate !== null}>
							<span class="tmain">
								<span class="tname">{t.name}</span>
								<span class="tmeta num">{t.exercises.length} exercise{t.exercises.length === 1 ? '' : 's'}</span>
							</span>
							<span class="tload">{loadingTemplate === t.id ? 'Loading…' : 'Load ▸'}</span>
						</button>
					{/each}
				</div>
			</section>
		{/if}
		<div class="empty">
			<p class="sub">
				{data.regimen && data.regimen.templates.length
					? 'Or build your own from your exercises:'
					: 'No workout queued. Build one from your exercises, or ask your agent to set up a regimen.'}
			</p>
			<button class="primary" onclick={newWorkout} disabled={starting}
				>{starting ? 'Starting…' : 'New workout'}</button
			>
		</div>
	{:else}
		{#snippet exCard(card: Card, i: number)}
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
		{/snippet}
		<div class="cards">
			{#each grouped as group (group.key)}
				{#if group.items.length > 1}
					<div class="superset-wrap">
						{#each group.items as it, j (it.card.sessionExerciseId)}
							{@render exCard(it.card, it.i)}
							{#if j < group.items.length - 1}
								<div class="superset-link"><span>⛓ Superset · no rest between</span></div>
							{/if}
						{/each}
					</div>
				{:else}
					{@render exCard(group.items[0].card, group.items[0].i)}
				{/if}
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
		background: var(--bg);
	}
	.pagehead {
		max-width: var(--maxw);
		margin: 0 auto;
		padding: var(--sp-3) var(--sp-4) var(--sp-1);
	}
	.eyebrow {
		display: block;
	}
	.page-title {
		margin: 0.15rem 0 0;
	}
	.title-btn {
		display: inline-flex;
		align-items: baseline;
		gap: var(--sp-2);
		min-height: var(--tap);
		padding: 0;
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		letter-spacing: inherit;
		text-align: left;
		cursor: text;
	}
	.edit {
		font-size: var(--text-base);
		color: var(--chalk-faint);
	}
	.title-input {
		display: block;
		width: 100%;
		min-height: var(--tap);
		padding: 0 var(--sp-3);
		border: var(--border);
		border-radius: var(--r-sm);
		background: var(--surface-2);
		color: var(--chalk);
	}
	.title-input::placeholder {
		color: var(--chalk-faint);
	}
	.badge {
		display: inline-block;
		margin-top: var(--sp-2);
		padding: 0.2rem 0.6rem;
		border-radius: var(--r-pill);
		background: color-mix(in srgb, var(--molten) 16%, transparent);
		color: var(--molten);
		font-size: var(--text-xs);
		font-weight: 700;
	}
	main {
		max-width: var(--maxw);
		margin: 0 auto;
		padding: var(--sp-3) var(--sp-3) calc(var(--sp-5) + env(safe-area-inset-bottom));
	}
	main.resting,
	main.hasbar {
		padding-bottom: 6.5rem; /* clear the fixed rest-timer / action bar */
	}
	.cards {
		display: flex;
		flex-direction: column;
		gap: var(--sp-3);
	}
	/* Shared shell around a superset pair/chain: a quiet surface between --bg and the cards'
	   --surface, so the pair reads as one unit. The pill + line link stays inside it.
	   Outer radius = card radius + padding keeps the corners concentric. */
	.superset-wrap {
		display: flex;
		flex-direction: column;
		gap: var(--sp-3);
		padding: var(--sp-2);
		background: color-mix(in srgb, var(--surface) 45%, var(--bg));
		border: 1px solid color-mix(in srgb, var(--molten) 12%, var(--steel));
		border-radius: calc(var(--r-lg) + var(--sp-2));
	}
	.superset-wrap .superset-link span {
		/* mask the vertical line against the wrap's surface, not the page bg */
		background: color-mix(in srgb, var(--surface) 45%, var(--bg));
	}
	/* Visual link between two exercises in a superset — sits tight in the gap between the pair. */
	.superset-link {
		display: flex;
		align-items: center;
		justify-content: center;
		margin: calc(-1 * var(--sp-3) + 0.15rem) 0;
		position: relative;
	}
	.superset-link::before {
		content: '';
		position: absolute;
		left: 50%;
		top: -0.5rem;
		bottom: -0.5rem;
		width: 2px;
		transform: translateX(-50%);
		background: color-mix(in srgb, var(--molten) 40%, transparent);
	}
	.superset-link span {
		position: relative;
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.1em;
		font-size: 0.66rem;
		font-weight: 600;
		color: var(--molten);
		background: var(--bg);
		border: 1px solid color-mix(in srgb, var(--molten) 40%, var(--steel));
		border-radius: var(--r-pill);
		padding: 0.2rem 0.7rem;
	}
	.addex {
		width: 100%;
		margin-top: var(--sp-4);
		padding: var(--sp-4);
		min-height: 56px;
		border: 1.5px dashed var(--steel-2);
		border-radius: var(--r-md);
		background: transparent;
		color: var(--chalk-dim);
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.08em;
		font-weight: 600;
		font-size: var(--text-base);
		cursor: pointer;
	}
	.addex:active {
		background: var(--surface);
		color: var(--chalk);
	}
	.empty {
		text-align: center;
		padding: 3rem 1rem;
		color: var(--chalk-dim);
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--sp-2);
	}
	.empty .sub {
		font-size: var(--text-sm);
		color: var(--chalk-faint);
		margin-top: -0.25rem;
	}
	.picklist {
		margin-bottom: var(--sp-4);
	}
	.picklist .section-title {
		margin: 0.15rem 0 var(--sp-3);
	}
	.tmpls {
		display: flex;
		flex-direction: column;
		gap: var(--sp-2);
	}
	.tmpl {
		display: flex;
		align-items: center;
		gap: var(--sp-3);
		width: 100%;
		text-align: left;
		padding: 0.9rem 1rem;
		min-height: 64px;
		background: var(--surface);
		border: var(--border);
		border-radius: var(--r-md);
		cursor: pointer;
		color: inherit;
	}
	.tmpl:active {
		background: var(--surface-2);
	}
	.tmpl:disabled {
		opacity: 0.6;
	}
	.tmain {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		min-width: 0;
	}
	.tname {
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.03em;
		font-weight: 600;
		font-size: var(--text-base);
		color: var(--chalk);
	}
	.tmeta {
		font-size: var(--text-xs);
		color: var(--chalk-dim);
	}
	.tload {
		margin-left: auto;
		flex: none;
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.08em;
		font-size: var(--text-sm);
		font-weight: 700;
		color: var(--molten);
	}
	.actionbar {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		z-index: 40;
		padding: 0.6rem max(0.75rem, env(safe-area-inset-left))
			calc(0.6rem + env(safe-area-inset-bottom)) max(0.75rem, env(safe-area-inset-right));
		background: color-mix(in srgb, var(--bg) 90%, transparent);
		backdrop-filter: blur(8px);
		border-top: var(--border);
	}
	.actionbar button {
		width: 100%;
		max-width: var(--maxw);
		margin: 0 auto;
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 56px;
		border-radius: var(--r-md);
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.1em;
		font-size: var(--text-base);
		font-weight: 700;
		cursor: pointer;
	}
	.start {
		border: none;
		background: var(--molten);
		color: var(--molten-ink);
	}
	.start:active {
		background: var(--molten-press);
	}
	.finish {
		border: var(--border);
		background: var(--surface);
		color: var(--chalk);
	}
	.finish:active {
		background: var(--surface-2);
	}
	.primary {
		margin-top: var(--sp-4);
		padding: var(--sp-4) var(--sp-5);
		min-height: 56px;
		border: none;
		border-radius: var(--r-md);
		background: var(--molten);
		color: var(--molten-ink);
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.08em;
		font-weight: 700;
		font-size: var(--text-base);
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
		background: var(--surface-2);
		color: var(--chalk);
		border: var(--border);
		border-radius: var(--r-sm);
		font-size: var(--text-sm);
		box-shadow: 0 6px 20px rgba(0, 0, 0, 0.4);
	}
</style>
