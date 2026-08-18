<script lang="ts">
	// GitHub-style workout frequency grid: one column per week (Mon-start, matching the
	// trend charts' buckets), one row per weekday. Sequential = one hue (molten), light→dark
	// by that day's LIFTING volume quartile; a bodyweight-only day still lights up at level 1.
	// Non-lifting activity days ("Hoops") render in the single activity hue; a day with both
	// splits the cell diagonally — lifting shade top-left, activity hue bottom-right.
	// Months are striped behind the cells in two near-identical greys (2026-08-17) so the
	// boundaries read without extra rules. (Still open for v2: per-class hues, running vs hoops.)
	let {
		weeks,
		days,
		today
	}: {
		weeks: string[]; // week-start dates, oldest → newest
		days: { date: string; sessions: number; volume: number; liftSessions: number; activities: string[] }[];
		today: string; // YYYY-MM-DD in app TZ — cells after this render as future
	} = $props();

	const CELL = 11;
	const GAP = 3;
	const STEP = CELL + GAP;
	const LEFT = 30; // weekday label gutter
	const TOP = 16; // month label row

	let byDate = $derived(new Map(days.map((d) => [d.date, d])));

	// Volume quartiles over active days → intensity thresholds.
	let thresholds = $derived.by(() => {
		const vols = days.filter((d) => d.volume > 0).map((d) => d.volume).sort((a, b) => a - b);
		if (!vols.length) return [0, 0, 0];
		const q = (f: number) => vols[Math.min(vols.length - 1, Math.floor(f * vols.length))];
		return [q(0.25), q(0.5), q(0.75)];
	});

	type Day = { sessions: number; volume: number; liftSessions: number; activities: string[] };
	function levelOf(d: Day | undefined): number {
		if (!d || d.liftSessions === 0) return 0;
		if (d.volume <= 0) return 1; // bodyweight-only day
		const [t1, t2, t3] = thresholds;
		return d.volume <= t1 ? 1 : d.volume <= t2 ? 2 : d.volume <= t3 ? 3 : 4;
	}

	function addDays(iso: string, n: number): string {
		const [y, m, d] = iso.split('-').map(Number);
		const t = new Date(Date.UTC(y, m - 1, d + n));
		return t.toISOString().slice(0, 10);
	}

	type Cell = { date: string; wi: number; di: number; level: number; act: boolean; future: boolean };
	let cells = $derived.by(() => {
		const out: Cell[] = [];
		weeks.forEach((w, wi) => {
			for (let di = 0; di < 7; di++) {
				const date = addDays(w, di);
				const d = byDate.get(date);
				out.push({
					date,
					wi,
					di,
					level: levelOf(d),
					act: (d?.activities.length ?? 0) > 0,
					future: date > today
				});
			}
		});
		return out;
	});

	// Month bands: consecutive week-columns sharing a month, striped in two near-identical
	// greys so month boundaries are visible without drawing a single extra line
	// (Liam, 2026-08-17: "toggle each month between two very close but just different shades
	// of gray, as the bg color, to indicate changes in the months").
	type Band = { wi: number; span: number; label: string; alt: boolean };
	let monthBands = $derived.by(() => {
		const bands: Band[] = [];
		weeks.forEach((w, wi) => {
			const key = w.slice(0, 7);
			const prev = bands[bands.length - 1];
			if (prev && prev.label === key) {
				prev.span++;
				return;
			}
			bands.push({ wi, span: 1, label: key, alt: bands.length % 2 === 1 });
		});
		return bands.map((b) => {
			const [y, mo] = b.label.split('-').map(Number);
			return {
				...b,
				label: new Date(y, mo - 1, 1).toLocaleDateString(undefined, { month: 'short' })
			};
		});
	});

	function fmtVolume(v: number): string {
		return v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v));
	}
	function tipOf(c: Cell): string {
		const d = byDate.get(c.date);
		const [y, m, day] = c.date.split('-').map(Number);
		const date = new Date(y, m - 1, day).toLocaleDateString(undefined, {
			weekday: 'short',
			month: 'short',
			day: 'numeric'
		});
		if (!d) return `${date} — rest`;
		const parts: string[] = [];
		if (d.liftSessions > 0) {
			const vol = d.volume > 0 ? `, ${fmtVolume(d.volume)} lb` : '';
			parts.push(`${d.liftSessions} workout${d.liftSessions > 1 ? 's' : ''}${vol}`);
		}
		if (d.activities.length) parts.push(d.activities.join(', '));
		return `${date} — ${parts.join(' + ')}`;
	}

	let width = $derived(LEFT + weeks.length * STEP - GAP);
	let height = $derived(TOP + 7 * STEP - GAP);
	const DAY_LABELS = [
		{ di: 0, label: 'Mon' },
		{ di: 2, label: 'Wed' },
		{ di: 4, label: 'Fri' }
	];
</script>

<div class="cal">
	<svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Workout frequency calendar">
		{#each monthBands as m (m.wi)}
			<rect
				x={LEFT + m.wi * STEP - GAP / 2}
				y="1"
				width={m.span * STEP}
				height={height - 2}
				rx="3"
				class={m.alt ? 'mband alt' : 'mband'}
			/>
			{#if m.span >= 2}
				<text x={LEFT + m.wi * STEP} y="10" class="lab">{m.label}</text>
			{/if}
		{/each}
		{#each DAY_LABELS as d}
			<text x="0" y={TOP + d.di * STEP + CELL - 2} class="lab">{d.label}</text>
		{/each}
		<defs>
			<!-- rounded-cell clip in local (translated) coordinates; shared by every split cell -->
			<clipPath id="freq-cell-clip">
				<rect width={CELL} height={CELL} rx="2.5" />
			</clipPath>
		</defs>
		{#each cells as c (c.date)}
			{#if !c.future}
				{#if c.act && c.level > 0}
					<!-- lifted AND played: diagonal split — lifting shade top-left, activity bottom-right -->
					<g
						transform={`translate(${LEFT + c.wi * STEP} ${TOP + c.di * STEP})`}
						clip-path="url(#freq-cell-clip)"
					>
						<rect width={CELL} height={CELL} class={`c l${c.level}`} />
						<path d={`M0 ${CELL} L${CELL} 0 L${CELL} ${CELL} Z`} class="c act" />
						<title>{tipOf(c)}</title>
					</g>
				{:else}
					<rect
						x={LEFT + c.wi * STEP}
						y={TOP + c.di * STEP}
						width={CELL}
						height={CELL}
						rx="2.5"
						class={c.level === 0 && c.act ? 'c act' : `c l${c.level}`}
					>
						<title>{tipOf(c)}</title>
					</rect>
				{/if}
			{/if}
		{/each}
	</svg>
	<div class="legend">
		<span class="sw act"></span>
		<span class="lab-t">Activity</span>
		<span class="lab-t sep">·</span>
		<span class="sw both"></span>
		<span class="lab-t">Both</span>
		<span class="lab-t sep">·</span>
		<span class="lab-t">Less</span>
		{#each [0, 1, 2, 3, 4] as l}
			<span class={`sw l${l}`}></span>
		{/each}
		<span class="lab-t">More</span>
	</div>
</div>

<style>
	.cal {
		display: flex;
		flex-direction: column;
		gap: var(--sp-2);
	}
	svg {
		display: block;
		width: 100%;
		height: auto;
	}
	.lab {
		font-family: var(--font-mono);
		font-size: 9.5px;
		fill: var(--chalk-faint);
	}
	/* two near-identical greys — the boundary should register, not announce itself */
	.mband {
		fill: var(--chalk);
		opacity: 0.018;
	}
	.mband.alt {
		opacity: 0.055;
	}
	.c.l0 {
		fill: var(--surface-2);
	}
	.c.l1 {
		fill: color-mix(in srgb, var(--molten) 28%, var(--surface-2));
	}
	.c.l2 {
		fill: color-mix(in srgb, var(--molten) 52%, var(--surface-2));
	}
	.c.l3 {
		fill: color-mix(in srgb, var(--molten) 76%, var(--surface-2));
	}
	.c.l4 {
		fill: var(--molten);
	}
	.c.act {
		fill: color-mix(in srgb, var(--activity) 62%, var(--surface-2));
	}
	.legend {
		display: flex;
		align-items: center;
		gap: 4px;
		justify-content: flex-end;
	}
	.sw {
		width: 11px;
		height: 11px;
		border-radius: 2.5px;
		display: inline-block;
	}
	.sw.l0 {
		background: var(--surface-2);
	}
	.sw.l1 {
		background: color-mix(in srgb, var(--molten) 28%, var(--surface-2));
	}
	.sw.l2 {
		background: color-mix(in srgb, var(--molten) 52%, var(--surface-2));
	}
	.sw.l3 {
		background: color-mix(in srgb, var(--molten) 76%, var(--surface-2));
	}
	.sw.l4 {
		background: var(--molten);
	}
	.sw.act {
		background: color-mix(in srgb, var(--activity) 62%, var(--surface-2));
	}
	.sw.both {
		background: linear-gradient(
			135deg,
			var(--molten) 50%,
			color-mix(in srgb, var(--activity) 62%, var(--surface-2)) 50%
		);
	}
	.sep {
		margin: 0 2px;
	}
	.lab-t {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		color: var(--chalk-faint);
	}
</style>
