<script lang="ts">
	// Single-series line chart of weekly totals for one starred exercise (Progress page).
	// One series → no legend; the card title names it. Values in `values` align to `weeks`
	// (week-start Mondays, oldest → newest). Crosshair + tooltip on hover/touch.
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

	let max = $derived(Math.max(1, ...values));
	let xAt = $derived((i: number) => PAD.left + (values.length <= 1 ? 0 : (i / (values.length - 1)) * IW));
	let yAt = $derived((v: number) => PAD.top + IH - (v / max) * IH);

	let linePath = $derived(
		values.map((v, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`).join('')
	);
	let areaPath = $derived(
		`${linePath}L${xAt(values.length - 1).toFixed(1)},${PAD.top + IH}L${xAt(0).toFixed(1)},${PAD.top + IH}Z`
	);
	let lastIdx = $derived(values.length - 1);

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
		const i = Math.round(((px - PAD.left) / IW) * (values.length - 1));
		hover = Math.max(0, Math.min(values.length - 1, i));
	}

	let hasData = $derived(values.some((v) => v > 0));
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
			<line x1={PAD.left} x2={W - PAD.right} y1={PAD.top + IH} y2={PAD.top + IH} class="axis" />

			<path d={areaPath} fill={color} opacity="0.09" />
			<path d={linePath} fill="none" stroke={color} stroke-width="2" stroke-linejoin="round" />

			<!-- max marker + month ticks: ink tokens, never series color -->
			<text x={PAD.left} y={PAD.top + 4} class="ylab">{fmt(max)}</text>
			{#each monthTicks as t}
				<text x={xAt(t.i)} y={H - 6} class="xlab">{t.label}</text>
			{/each}

			{#if hover != null}
				<line x1={xAt(hover)} x2={xAt(hover)} y1={PAD.top} y2={PAD.top + IH} class="crosshair" />
				<circle cx={xAt(hover)} cy={yAt(values[hover])} r="4.5" fill={color} class="ring" />
			{:else}
				<circle cx={xAt(lastIdx)} cy={yAt(values[lastIdx])} r="4" fill={color} class="ring" />
			{/if}
		</svg>
		{#if hover != null}
			<div class="tip num" style:left={`${(xAt(hover) / W) * 100}%`}>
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
	.crosshair {
		stroke: var(--steel-2);
		stroke-width: 1;
	}
	.ring {
		stroke: var(--surface);
		stroke-width: 2;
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
