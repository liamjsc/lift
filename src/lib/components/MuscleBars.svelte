<script lang="ts">
	// Compact weekly view: one thin horizontal bar per Big-6 group, filled toward its target.
	// At a glance: full bars = worked, empty bars = neglected. Much smaller than the rings.
	//
	// Two-tone fill: the solid part is COUNTED sets (logged set-by-set), the faded striped part
	// is ESTIMATED sets from freeform sessions (muscle group + intensity, no sets recorded). The
	// estimate is always visibly distinct from the real count — it never silently inflates it.
	let {
		rings
	}: {
		rings: {
			group: string;
			sets: number;
			estSets: number;
			target: number;
			pct: number;
			setsPct: number;
		}[];
	} = $props();
	const hue = (g: string) => `var(--muscle-${g.toLowerCase()})`;
</script>

<div class="bars">
	{#each rings as r (r.group)}
		{@const done = r.sets >= r.target}
		<div class="row" class:done>
			<span class="glabel">{r.group}</span>
			<div class="track">
				<div
					class="fill est"
					style:width={`${Math.round(r.pct * 100)}%`}
					style:background={hue(r.group)}
				></div>
				<div
					class="fill"
					style:width={`${Math.round(r.setsPct * 100)}%`}
					style:background={hue(r.group)}
				></div>
			</div>
			<span class="count num"
				>{r.sets}{#if r.estSets > 0}<span class="est-n" title={`+${r.estSets} estimated from freeform sessions`}
						>+{r.estSets}</span
					>{/if}<span class="tgt">/{r.target}</span></span
			>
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
		position: relative;
		height: 9px;
		background: var(--surface-2);
		border-radius: var(--r-pill);
		overflow: hidden;
	}
	.fill {
		position: absolute;
		inset-block: 0;
		left: 0;
		height: 100%;
		border-radius: var(--r-pill);
		transition: width 0.45s var(--ease);
	}
	/* Estimated portion: same hue, faded and hatched so it reads as "about this much". */
	.fill.est {
		opacity: 0.42;
		mask-image: repeating-linear-gradient(
			115deg,
			#000 0 4px,
			transparent 4px 8px
		);
	}
	.count {
		font-size: var(--text-sm);
		font-weight: 800;
		color: var(--chalk);
		text-align: right;
		white-space: nowrap;
	}
	.count .est-n {
		color: var(--chalk-dim);
		font-weight: 600;
		font-size: var(--text-xs);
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
