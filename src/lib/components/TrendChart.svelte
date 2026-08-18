<script lang="ts">
	// Weekly-totals COLUMN chart for one starred exercise (home → Favorite Lifts). Columns, not a
	// line: training weeks are sparse, and a line plunging to zero paints a rest week as a
	// collapse — an absent column just reads "didn't lift". Values align to `weeks`
	// (week-start Mondays, oldest → newest). Per-slot hover/touch tooltip.
	let {
		weeks,
		values,
		color,
		unit
	}: { weeks: string[]; values: number[]; color: string; unit: string } = $props();

	const W = 560;
	const H = 132;
	const PAD = { top: 10, right: 10, bottom: 20, left: 10 };
	const IW = W - PAD.left - PAD.right;
	const IH = H - PAD.top - PAD.bottom;
	const BASE = PAD.top + IH;

	let max = $derived(Math.max(1, ...values));
	let slotW = $derived(IW / values.length);
	// Cap thickness; the slot's leftover stays air so adjacent weeks never touch.
	let barW = $derived(Math.min(24, slotW * 0.68));
	let slotX = $derived((i: number) => PAD.left + i * slotW);
	let centerX = $derived((i: number) => PAD.left + i * slotW + slotW / 2);

	// Column path: rounded data-end (4px), square at the baseline.
	function barPath(i: number, v: number): string {
		const x = centerX(i) - barW / 2;
		const h = Math.max(2.5, (v / max) * IH); // tiny weeks still register
		const y = BASE - h;
		const r = Math.min(4, barW / 2, h);
		return (
			`M${x.toFixed(1)},${BASE} L${x.toFixed(1)},${(y + r).toFixed(1)} ` +
			`Q${x.toFixed(1)},${y.toFixed(1)} ${(x + r).toFixed(1)},${y.toFixed(1)} ` +
			`L${(x + barW - r).toFixed(1)},${y.toFixed(1)} ` +
			`Q${(x + barW).toFixed(1)},${y.toFixed(1)} ${(x + barW).toFixed(1)},${(y + r).toFixed(1)} ` +
			`L${(x + barW).toFixed(1)},${BASE} Z`
		);
	}

	// Month tick at each month change, kept ≥3 columns apart so labels never collide.
	let monthTicks = $derived.by(() => {
		const ticks: { i: number; label: string }[] = [];
		let lastMonth = '';
		let lastAt = -10;
		weeks.forEach((w, i) => {
			const m = w.slice(0, 7);
			if (m !== lastMonth && i - lastAt >= 3) {
				const [y, mo] = w.split('-').map(Number);
				ticks.push({
					i,
					label: new Date(y, mo - 1, 1).toLocaleDateString(undefined, { month: 'short' })
				});
				lastAt = i;
			}
			lastMonth = m;
		});
		return ticks.slice(-8);
	});

	function fmt(n: number): string {
		return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n));
	}
	function fmtWeek(w: string): string {
		const [y, m, d] = w.split('-').map(Number);
		return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
	}

	let hover: number | null = $state(null);
	function onMove(e: PointerEvent) {
		const svg = e.currentTarget as SVGSVGElement;
		const rect = svg.getBoundingClientRect();
		const px = ((e.clientX - rect.left) / rect.width) * W;
		const i = Math.floor((px - PAD.left) / slotW);
		hover = Math.max(0, Math.min(values.length - 1, i));
	}

	let hasData = $derived(values.some((v) => v > 0));
	let lastIdx = $derived(values.length - 1);
</script>

<div class="chart">
	{#if hasData}
		<svg
			viewBox={`0 0 ${W} ${H}`}
			role="img"
			aria-label={`Weekly ${unit} over the last ${weeks.length} weeks; latest ${fmt(values[lastIdx])}`}
			onpointermove={onMove}
			onpointerdown={onMove}
			onpointerleave={() => (hover = null)}
		>
			<!-- recessive grid: 3 hairlines -->
			{#each [0.25, 0.5, 0.75] as f}
				<line
					x1={PAD.left}
					x2={W - PAD.right}
					y1={PAD.top + IH * f}
					y2={PAD.top + IH * f}
					class="grid"
				/>
			{/each}
			<line x1={PAD.left} x2={W - PAD.right} y1={BASE} y2={BASE} class="axis" />

			{#each values as v, i (i)}
				{#if v > 0}
					<path d={barPath(i, v)} fill={color} class="bar" class:dim={hover != null && hover !== i} />
				{/if}
			{/each}

			<!-- max marker + month ticks: ink tokens, never series color -->
			<text x={PAD.left} y={PAD.top + 4} class="ylab">{fmt(max)}</text>
			{#each monthTicks as t}
				<text x={centerX(t.i)} y={H - 6} class="xlab">{t.label}</text>
			{/each}

			{#if hover != null}
				<rect x={slotX(hover)} y={PAD.top} width={slotW} height={IH} class="hoverslot" />
			{/if}
		</svg>
		{#if hover != null}
			<div class="tip num" style:left={`${(centerX(hover) / W) * 100}%`}>
				<span class="tweek">wk {fmtWeek(weeks[hover])}</span>
				<span class="tval">{fmt(values[hover])} {unit}</span>
			</div>
		{/if}
	{:else}
		<p class="none">No sets logged in the last {weeks.length} weeks.</p>
	{/if}
</div>

<style>
	.chart {
		position: relative;
	}
	svg {
		display: block;
		width: 100%;
		height: auto;
		touch-action: pan-y;
	}
	.grid {
		stroke: var(--steel);
		stroke-width: 1;
		opacity: 0.55;
	}
	.axis {
		stroke: var(--steel);
		stroke-width: 1;
	}
	.bar.dim {
		opacity: 0.45;
	}
	.hoverslot {
		fill: var(--chalk);
		opacity: 0.05;
		pointer-events: none;
	}
	.ylab,
	.xlab {
		font-family: var(--font-mono);
		font-size: 11px;
		fill: var(--chalk-faint);
	}
	.xlab {
		text-anchor: middle;
	}
	.tip {
		position: absolute;
		top: -4px;
		transform: translateX(-50%);
		display: flex;
		gap: 0.5rem;
		align-items: baseline;
		background: var(--surface-2);
		border: var(--border);
		border-radius: var(--r-sm);
		padding: 0.15rem 0.5rem;
		font-size: var(--text-xs);
		white-space: nowrap;
		pointer-events: none;
	}
	.tweek {
		color: var(--chalk-dim);
	}
	.tval {
		color: var(--chalk);
		font-weight: 700;
	}
	.none {
		color: var(--chalk-faint);
		font-size: var(--text-sm);
		padding: var(--sp-3) 0;
		margin: 0;
	}
</style>
