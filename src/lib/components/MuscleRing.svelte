<script lang="ts">
	let {
		group,
		sets,
		target,
		pct,
		color
	}: { group: string; sets: number; target: number; pct: number; color: string } = $props();

	const R = 32;
	const C = 2 * Math.PI * R;
	let dash = $derived(C * pct);
	let done = $derived(sets >= target);
</script>

<div class="ring">
	<div class="dial">
		<svg viewBox="0 0 84 84">
			<circle cx="42" cy="42" r={R} fill="none" stroke="var(--steel)" stroke-width="8" />
			<circle
				cx="42"
				cy="42"
				r={R}
				fill="none"
				stroke={color}
				stroke-width="8"
				stroke-linecap="round"
				stroke-dasharray={`${dash} ${C}`}
				transform="rotate(-90 42 42)"
			/>
		</svg>
		<div class="center">
			<span class="frac">
				<span class="sets num">{sets}</span><span class="target num">/{target}</span>
			</span>
		</div>
	</div>
	<span class="rlabel" class:done>{group}{#if done}&nbsp;✓{/if}</span>
</div>

<style>
	.ring {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--sp-2);
	}
	.dial {
		position: relative;
		width: 84px;
		height: 84px;
	}
	svg {
		width: 84px;
		height: 84px;
		transition: stroke-dasharray 0.45s var(--ease);
	}
	/* Center the whole "sets/target" group as one unit via grid place-items, then baseline-align
	   the big number + denominator inside it. (Centering the flex container directly and nudging
	   the denominator with margins left it drooping to the bottom of the dial.) */
	.center {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
	}
	.frac {
		display: flex;
		align-items: baseline;
		gap: 1px;
		line-height: 1;
	}
	.sets {
		font-weight: 800;
		font-size: 1.55rem;
		color: var(--chalk);
	}
	.target {
		font-weight: 600;
		font-size: 0.8rem;
		color: var(--chalk-dim);
	}
	.rlabel {
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.09em;
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--chalk-dim);
	}
	.rlabel.done {
		color: var(--success);
	}
</style>
