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
		<svg viewBox="0 0 80 80">
			<circle cx="40" cy="40" r={R} fill="none" stroke="#e2e8f0" stroke-width="8" />
			<circle
				cx="40"
				cy="40"
				r={R}
				fill="none"
				stroke={color}
				stroke-width="8"
				stroke-linecap="round"
				stroke-dasharray={`${dash} ${C}`}
				transform="rotate(-90 40 40)"
			/>
		</svg>
		<div class="center">
			<span class="sets">{sets}</span>
			<span class="target">/{target}</span>
		</div>
	</div>
	<span class="label" class:done>{group}{#if done}&nbsp;✓{/if}</span>
</div>

<style>
	.ring {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.3rem;
	}
	.dial {
		position: relative;
		width: 80px;
		height: 80px;
	}
	svg {
		width: 80px;
		height: 80px;
		transition: stroke-dasharray 0.4s ease;
	}
	.center {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: baseline;
		justify-content: center;
		gap: 1px;
	}
	.sets {
		font-size: 1.25rem;
		font-weight: 800;
		color: #0f172a;
		font-variant-numeric: tabular-nums;
	}
	.target {
		font-size: 0.8rem;
		color: #94a3b8;
		font-variant-numeric: tabular-nums;
	}
	.label {
		font-size: 0.78rem;
		font-weight: 600;
		color: #475569;
	}
	.label.done {
		color: #16a34a;
	}
</style>
