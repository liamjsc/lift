<script lang="ts">
	import { formatPrev, displayWeight, type PrevSet, type SetRow } from '$lib/workoutClient';

	let {
		set,
		setNumber,
		prev,
		oncommit,
		oncomplete,
		ondelete
	}: {
		set: SetRow;
		setNumber: number;
		prev: PrevSet | undefined;
		oncommit: (patch: { weight?: string | null; reps?: number | null }) => void;
		oncomplete: () => void;
		ondelete: () => void;
	} = $props();

	// Local editable mirrors; reconcile if the server/optimistic value changes underneath.
	let weight = $state(displayWeight(set.weight));
	let reps = $state(set.reps == null ? '' : String(set.reps));
	$effect(() => {
		weight = displayWeight(set.weight);
	});
	$effect(() => {
		reps = set.reps == null ? '' : String(set.reps);
	});

	let done = $derived(set.completedAt != null);

	function commitWeight() {
		const v = weight.trim() === '' ? null : weight.trim();
		if (v !== (set.weight == null ? null : displayWeight(set.weight))) oncommit({ weight: v });
	}
	function commitReps() {
		const v = reps.trim() === '' ? null : Number(reps);
		if (v !== set.reps) oncommit({ reps: v });
	}

	// --- swipe-to-delete (pointer-based) ---
	const REVEAL = 76; // px the row rests open at
	const TRIGGER = 150; // px past which release deletes
	let dx = $state(0);
	let dragging = false;
	let startX = 0;
	let startY = 0;
	let horizontal = false;

	function onPointerDown(e: PointerEvent) {
		if ((e.target as HTMLElement).closest('input,button')) return;
		dragging = true;
		horizontal = false;
		startX = e.clientX;
		startY = e.clientY;
	}
	function onPointerMove(e: PointerEvent) {
		if (!dragging) return;
		const mx = e.clientX - startX;
		const my = e.clientY - startY;
		if (!horizontal) {
			if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
			horizontal = Math.abs(mx) > Math.abs(my);
			if (!horizontal) {
				dragging = false;
				return;
			}
			(e.target as HTMLElement).setPointerCapture?.(e.pointerId);
		}
		dx = Math.min(0, mx); // only allow swiping left
	}
	function onPointerUp() {
		if (!dragging) return;
		dragging = false;
		if (-dx > TRIGGER) {
			ondelete();
			return;
		}
		dx = -dx > REVEAL / 2 ? -REVEAL : 0;
	}
</script>

<div class="wrap" class:open={dx <= -REVEAL}>
	<button class="delbg" onclick={ondelete} aria-label="delete set">Delete</button>
	<div
		class="row"
		class:done
		role="group"
		aria-label={`set ${setNumber}`}
		style:transform={`translateX(${dx}px)`}
		style:transition={dragging ? 'none' : 'transform 0.18s ease'}
		onpointerdown={onPointerDown}
		onpointermove={onPointerMove}
		onpointerup={onPointerUp}
		onpointercancel={onPointerUp}
	>
		<span class="num">{setNumber}</span>
		<span class="prev">{formatPrev(prev)}</span>
		<input
			class="field"
			type="text"
			inputmode="decimal"
			enterkeyhint="next"
			placeholder="—"
			bind:value={weight}
			onfocus={(e) => e.currentTarget.select()}
			onchange={commitWeight}
			onblur={commitWeight}
			aria-label="weight"
		/>
		<input
			class="field"
			type="text"
			inputmode="numeric"
			enterkeyhint="done"
			placeholder="—"
			bind:value={reps}
			onfocus={(e) => e.currentTarget.select()}
			onchange={commitReps}
			onblur={commitReps}
			aria-label="reps"
		/>
		<button class="check" class:on={done} onclick={oncomplete} aria-label="complete set">
			{done ? '✓' : ''}
		</button>
	</div>
</div>

<style>
	.wrap {
		position: relative;
		overflow: hidden;
	}
	.delbg {
		position: absolute;
		inset: 0 0 0 auto;
		width: 100%;
		display: flex;
		align-items: center;
		justify-content: flex-end;
		padding-right: 1.25rem;
		background: var(--danger);
		color: var(--molten-ink);
		border: none;
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.08em;
		font-weight: 700;
		font-size: var(--text-sm);
		cursor: pointer;
	}
	.row {
		position: relative;
		display: grid;
		grid-template-columns: 2.2rem 1fr 1fr 1fr 3.2rem;
		align-items: center;
		gap: 0.4rem;
		padding: 0.3rem 0.6rem;
		min-height: 52px;
		background: var(--surface);
		touch-action: pan-y;
	}
	.row.done {
		background: color-mix(in srgb, var(--success) 12%, var(--surface));
	}
	.num {
		text-align: center;
		font-weight: 700;
		color: var(--chalk-dim);
	}
	.prev {
		text-align: center;
		color: var(--chalk-faint);
		font-family: var(--font-mono);
		font-size: 0.8rem;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.field {
		min-height: 48px;
		width: 100%;
		text-align: center;
		font-family: var(--font-mono);
		font-weight: 700;
		font-size: 1.05rem;
		border: var(--border);
		border-radius: var(--r-sm);
		background: var(--surface-2);
		color: var(--chalk);
	}
	.field::placeholder {
		color: var(--chalk-faint);
	}
	.field:focus {
		outline: 2px solid var(--molten);
		outline-offset: -1px;
		background: var(--bg);
	}
	.check {
		min-height: 48px;
		min-width: 48px;
		border: 2px solid var(--steel-2);
		border-radius: var(--r-sm);
		background: transparent;
		color: var(--molten-ink);
		font-size: 1.3rem;
		font-weight: 800;
		line-height: 1;
		cursor: pointer;
	}
	.check.on {
		background: var(--success);
		border-color: var(--success);
	}
	.check:active {
		transform: scale(0.94);
	}
</style>
