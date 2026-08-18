<script lang="ts">
	// One muscle group's (or one activity's) 12-week track: weekly SETS against the weekly
	// target — the single proxy measure the whole home view speaks in.
	//
	// Why this shape (Liam, 2026-08-17: "a bar chart is not doing it for me … if i exceed my
	// target that should be overflow and visible. the target line should be visible too"):
	// a plain bar chart answers "how much" but not "did I hit it", because its baseline is the
	// max of the series — every week looks fine next to a bad week. Here the scale is anchored
	// to the TARGET, not to the data: the dashed line never moves, columns that reach it are
	// solid, columns that don't are washed out, and everything above it is drawn in a brighter
	// overflow tint. Consistency reads as a row of columns touching one line.
	//
	// `target = null` → activity track (Hoops): same columns, no line, no miss/hit shading,
	// because attendance isn't prescribed.
	let {
		weeks,
		values,
		target = null,
		color
	}: {
		weeks: string[]; // week-start Mondays, oldest → newest; last = current (partial) week
		values: number[]; // aligned to weeks
		target?: number | null;
		color: string;
		unit?: string;
	} = $props();

	const W = 520;
	const H = 58;
	const PAD = { top: 7, right: 4, bottom: 5, left: 4 };
	const IW = W - PAD.left - PAD.right;
	const IH = H - PAD.top - PAD.bottom;
	const BASE = PAD.top + IH;

	// Scale is anchored to the target so the line sits at a constant height (~77% of the plot)
	// no matter the week's numbers; only a big overflow week compresses it further.
	let max = $derived(Math.max(1, target ? target * 1.3 : 0, ...values));
	let targetY = $derived(target ? BASE - (target / max) * IH : null);
	let slotW = $derived(IW / Math.max(1, values.length));
	let barW = $derived(Math.min(26, slotW * 0.72));
	let centerX = $derived((i: number) => PAD.left + i * slotW + slotW / 2);
	let yOf = $derived((v: number) => BASE - (v / max) * IH);

	// Column with a rounded top edge and a square base (a plain rx would pinch the junction
	// between the at-target segment and the overflow segment stacked on top of it).
	function col(i: number, yTop: number, yBottom: number, round: boolean): string {
		const x = centerX(i) - barW / 2;
		const h = Math.max(1.5, yBottom - yTop);
		const y = yBottom - h;
		const r = round ? Math.min(3, barW / 2, h) : 0;
		return (
			`M${x.toFixed(1)},${yBottom.toFixed(1)} L${x.toFixed(1)},${(y + r).toFixed(1)} ` +
			`Q${x.toFixed(1)},${y.toFixed(1)} ${(x + r).toFixed(1)},${y.toFixed(1)} ` +
			`L${(x + barW - r).toFixed(1)},${y.toFixed(1)} ` +
			`Q${(x + barW).toFixed(1)},${y.toFixed(1)} ${(x + barW).toFixed(1)},${(y + r).toFixed(1)} ` +
			`L${(x + barW).toFixed(1)},${yBottom.toFixed(1)} Z`
		);
	}

	type Seg = { i: number; hit: boolean; body: string | null; over: string | null };
	let segs: Seg[] = $derived(
		values.map((v, i) => {
			if (v <= 0) return { i, hit: false, body: null, over: null };
			const hit = target != null && v >= target;
			const capY = target != null ? Math.max(yOf(v), targetY!) : yOf(v);
			return {
				i,
				hit,
				body: col(i, capY, BASE, !hit),
				// the part above the target line, drawn brighter so exceeding is visible as
				// overflow rather than as "a taller bar somewhere on an arbitrary scale"
				over: hit && yOf(v) < targetY! - 0.5 ? col(i, yOf(v), targetY!, true) : null
			};
		})
	);

	function fmtWeek(w: string): string {
		const [y, m, d] = w.split('-').map(Number);
		return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
	}
	let lastIdx = $derived(values.length - 1);
	let summary = $derived(
		target != null
			? `Weekly sets over ${values.length} weeks against a target of ${target}; latest ${values[lastIdx] ?? 0}`
			: `Weekly sessions over ${values.length} weeks; latest ${values[lastIdx] ?? 0}`
	);
</script>

<svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={summary} style:--hue={color}>
	<!-- current (unfinished) week gets a standing band so a mid-week dip never reads as a miss -->
	<rect
		x={PAD.left + lastIdx * slotW}
		y={PAD.top - 3}
		width={slotW}
		height={IH + 3}
		rx="3"
		class="nowband"
	/>

	{#each segs as s (s.i)}
		{#if s.body}
			<path d={s.body} class="body" class:hit={s.hit} class:untargeted={target == null}>
				<title>{`wk ${fmtWeek(weeks[s.i])} — ${values[s.i]}${target != null ? ` / ${target} sets` : ''}`}</title>
			</path>
		{/if}
		{#if s.over}
			<path d={s.over} class="over">
				<title>{`wk ${fmtWeek(weeks[s.i])} — ${values[s.i]} / ${target} sets`}</title>
			</path>
		{/if}
	{/each}

	<!-- target line last: it stays legible across every column it crosses -->
	{#if targetY != null}
		<line x1={PAD.left} x2={W - PAD.right} y1={targetY} y2={targetY} class="target" />
	{/if}
	<line x1={PAD.left} x2={W - PAD.right} y1={BASE} y2={BASE} class="axis" />
</svg>

<style>
	svg {
		display: block;
		width: 100%;
		height: auto;
		overflow: visible;
	}
	/* below target: same hue, washed out — a miss should look like a miss, not like a color */
	.body {
		fill: var(--hue);
		opacity: 0.42;
	}
	.body.hit,
	.body.untargeted {
		opacity: 0.92;
	}
	.over {
		fill: color-mix(in srgb, var(--hue) 45%, var(--chalk));
	}
	.target {
		stroke: var(--chalk-dim);
		stroke-width: 1;
		stroke-dasharray: 3 3;
		opacity: 0.85;
	}
	.axis {
		stroke: var(--steel-2);
		stroke-width: 1;
	}
	.nowband {
		fill: var(--chalk);
		opacity: 0.045;
	}
</style>
