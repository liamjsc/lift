<script lang="ts">
	// Compact weekly view: one thin horizontal bar per Big-6 group, filled toward its target.
	// At a glance: full bars = worked, empty bars = neglected. Much smaller than the rings.
	//
	// `sets` already includes the flat 3-per-group a freeform session contributes — one plain
	// fill, one number. (A two-tone hatched "estimated" segment shipped 2026-08-15 and Liam cut
	// it the same day: "remove the dashed design. Simple.")
	let { rings }: { rings: { group: string; sets: number; target: number; pct: number }[] } =
		$props();
	const hue = (g: string) => `var(--muscle-${g.toLowerCase()})`;
</script>

<div class="bars">
	{#each rings as r (r.group)}
		{@const done = r.sets >= r.target}
		<div class="row" class:done>
			<span class="glabel">{r.group}</span>
			<div class="track">
				<div class="fill" style:width={`${Math.round(r.pct * 100)}%`} style:background={hue(r.group)}></div>
			</div>
			<span class="count num">{r.sets}<span class="tgt">/{r.target}</span></span>
		</div>
	{/each}
</div>

<style>
	.bars {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
	}
	.row {
		display: grid;
		grid-template-columns: 5.5rem 1fr 2.6rem;
		align-items: center;
		gap: var(--sp-3);
	}
	.glabel {
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.05em;
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--chalk-dim);
		white-space: nowrap;
	}
	.row.done .glabel {
		color: var(--success);
	}
	.track {
		height: 9px;
		background: var(--surface-2);
		border-radius: var(--r-pill);
		overflow: hidden;
	}
	.fill {
		height: 100%;
		border-radius: var(--r-pill);
		transition: width 0.45s var(--ease);
	}
	.count {
		font-size: var(--text-sm);
		font-weight: 800;
		color: var(--chalk);
		text-align: right;
		white-space: nowrap;
	}
	.count .tgt {
		color: var(--chalk-dim);
		font-weight: 600;
		font-size: var(--text-xs);
	}
	.row.done .count {
		color: var(--success);
	}
</style>
