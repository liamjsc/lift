<script lang="ts">
	import { enhance } from '$app/forms';
	import TrendChart from '$lib/components/TrendChart.svelte';
	import FrequencyCalendar from '$lib/components/FrequencyCalendar.svelte';

	let { data, form } = $props();
	const p = $derived(data.progress);
	let showTrack = $state(false);
	let starring = $state(false);

	function fmtDate(d: string): string {
		const [y, m, day] = d.slice(0, 10).split('-').map(Number);
		return new Date(y, m - 1, day).toLocaleDateString(undefined, {
			weekday: 'short',
			month: 'short',
			day: 'numeric',
			year: 'numeric'
		});
	}
	function fmtVolume(v: number): string {
		return v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v));
	}
	function hueOf(group: string | null): string {
		return group ? `var(--muscle-${group.toLowerCase()})` : 'var(--molten)';
	}
	function unitOf(metric: 'volume' | 'reps'): string {
		return metric === 'volume' ? 'lb' : 'reps';
	}
</script>

<svelte:head>
	<title>Progress — lift</title>
</svelte:head>

<main>
	<div class="pagehead">
		<h1 class="page-title">Progress</h1>
		<span class="count num">{p.sessions.length} sessions</span>
	</div>

	<!-- Starred exercise trends: weekly totals, volume for loaded lifts / reps for bodyweight.
	     Star/unstar lives right here (the per-exercise ☆ Track toggle also stays on each
	     exercise-history page). Activities are posted by the user's agent, not this page. -->
	<section class="charts">
		<div class="trendhead">
			<h2 class="section-title">Trends</h2>
			<button class="trackbtn" onclick={() => (showTrack = !showTrack)}>
				{showTrack ? '× Close' : '☆ Track a lift'}
			</button>
		</div>
		{#if showTrack}
			<form
				class="card trackform"
				method="POST"
				action="?/star"
				use:enhance={() => {
					starring = true;
					return async ({ result, update }) => {
						starring = false;
						if (result.type === 'success') showTrack = false;
						await update();
					};
				}}
			>
				<label>
					<span>Exercise</span>
					<input name="name" list="performed-exercises" placeholder="Bench press" required />
				</label>
				<datalist id="performed-exercises">
					{#each data.exercises as e (e.id)}<option value={e.name}></option>{/each}
				</datalist>
				<button class="btn btn--primary" type="submit" disabled={starring}>
					{starring ? 'Starring…' : '★ Star it'}
				</button>
				{#if form?.problems}
					<p class="err">{form.problems.join(' · ')}</p>
				{/if}
			</form>
		{/if}
		{#if p.starred.length === 0}
			<div class="card hint">
				<p>
					No starred lifts yet — tap <strong>☆ Track a lift</strong> above and its weekly totals
					chart here.
				</p>
			</div>
		{:else}
			{#each p.starred as ex (ex.exerciseId)}
				<div class="card trend" style:--hue={hueOf(ex.group)}>
					<div class="thead">
						<div class="tleft">
							<form
								method="POST"
								action="?/unstar"
								use:enhance={() => {
									return async ({ update }) => {
										await update();
									};
								}}
							>
								<input type="hidden" name="exerciseId" value={ex.exerciseId} />
								<button class="unstar" type="submit" aria-label={`Untrack ${ex.name}`} title="Untrack">
									★
								</button>
							</form>
							<a class="tname" href={`/history/exercise/${ex.exerciseId}`}>{ex.name} ›</a>
						</div>
						<span class="tlatest num">
							{fmtVolume(ex.latest)}
							<span class="tunit">{unitOf(ex.metric)}/wk</span>
						</span>
					</div>
					<TrendChart weeks={p.weeks} values={ex.values} color={hueOf(ex.group)} unit={unitOf(ex.metric)} />
				</div>
			{/each}
		{/if}
	</section>

	<!-- Workout frequency -->
	<section>
		<h2 class="section-title">Frequency</h2>
		<div class="card">
			<FrequencyCalendar weeks={p.weeks} days={p.days} today={data.today} />
		</div>
	</section>

	<!-- The session log (the old History list, unchanged) -->
	<section>
		<h2 class="section-title">Session log</h2>
		{#if p.sessions.length === 0}
			<p class="empty">
				No completed workouts yet — finish one and it lands here, or import your past workouts from
				the <a href="/">home screen</a>.
			</p>
		{:else}
			<ul class="list">
				{#each p.sessions as s (s.id)}
					<li>
						<a class="row" href={`/history/${s.id}`}>
							<div class="rmain">
								<span class="date">{fmtDate(s.date)}</span>
								{#if s.title}<span class="title">{s.title}</span>{/if}
							</div>
							<div class="stats num">
								{#if s.activityType}
									<span class="act">{s.activityType}</span>
									{#if s.durationMin}<span>{s.durationMin} min</span>{/if}
								{:else if s.muscleGroups?.length}
									<span class="grp">{s.muscleGroups.join(' + ')}</span>
									<span class="int">{s.intensity ?? 'medium'}</span>
								{:else}
									<span>{s.exerciseCount} ex</span>
									<span>{s.setCount} sets</span>
									{#if s.volume > 0}<span class="vol">{fmtVolume(s.volume)} lb</span>{/if}
								{/if}
							</div>
							<span class="chev">›</span>
						</a>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
</main>

<style>
	:global(body) {
		background: var(--bg);
	}
	main {
		max-width: var(--maxw);
		margin: 0 auto;
		padding: var(--sp-2) var(--sp-3) calc(var(--sp-5) + env(safe-area-inset-bottom));
		display: flex;
		flex-direction: column;
		gap: var(--sp-4);
	}
	.pagehead {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--sp-2);
		padding: var(--sp-2) var(--sp-1) 0;
	}
	.count {
		color: var(--chalk-dim);
		font-size: var(--text-sm);
		font-weight: 600;
	}
	.trendhead {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--sp-2);
	}
	.trendhead .section-title {
		margin: 0;
	}
	.trackbtn {
		font-family: var(--font-display);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		font-size: var(--text-sm);
		color: var(--chalk-dim);
		background: none;
		border: 1px solid var(--steel);
		border-radius: var(--r-sm);
		padding: 0.35rem 0.7rem;
		min-height: var(--tap);
	}
	.trackbtn:active {
		background: var(--surface-2);
	}
	.trackform {
		display: flex;
		flex-direction: column;
		gap: var(--sp-3);
	}
	.trackform label {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
	}
	.trackform label span {
		font-family: var(--font-display);
		font-size: var(--text-xs);
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: var(--chalk-dim);
		font-weight: 600;
	}
	.trackform input {
		background: var(--surface-2);
		border: var(--border);
		border-radius: var(--r-sm);
		color: var(--chalk);
		padding: 0.55rem 0.7rem;
		font-size: var(--text-md, 1rem);
		min-height: var(--tap);
		width: 100%;
	}
	.tleft {
		display: flex;
		align-items: center;
		gap: 0.15rem;
		min-width: 0;
	}
	.unstar {
		background: none;
		border: none;
		color: var(--chalk-dim);
		font-size: 1.05rem;
		line-height: 1;
		padding: 0 0.4rem 0 0;
		min-height: var(--tap);
		min-width: var(--tap);
	}
	.unstar:active {
		color: var(--chalk-faint);
	}
	.err {
		margin: 0;
		color: var(--danger);
		font-size: var(--text-sm);
	}
	.section-title {
		margin: 0 0 var(--sp-2);
		padding: 0 var(--sp-1);
	}
	.charts {
		display: flex;
		flex-direction: column;
		gap: var(--sp-3);
	}
	.card {
		background: var(--surface);
		border: var(--border);
		border-radius: var(--r-lg);
		padding: var(--sp-4);
	}
	.trend {
		border-left: 3px solid var(--hue);
	}
	.thead {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: var(--sp-2);
		margin-bottom: var(--sp-2);
	}
	.tname {
		font-family: var(--font-display);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--chalk);
		text-decoration: none;
		min-height: var(--tap);
		display: inline-flex;
		align-items: center;
	}
	.tname:active {
		color: var(--chalk-dim);
	}
	.tlatest {
		font-size: var(--text-lg);
		font-weight: 800;
		color: var(--chalk);
		white-space: nowrap;
	}
	.tunit {
		font-size: var(--text-xs);
		color: var(--chalk-dim);
		font-weight: 600;
	}
	.hint p {
		margin: 0;
		color: var(--chalk-dim);
		font-size: var(--text-sm);
	}
	.list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: var(--sp-2);
	}
	.row {
		display: flex;
		align-items: center;
		gap: var(--sp-3);
		padding: 0.85rem 1rem;
		min-height: 64px;
		background: var(--surface);
		border: var(--border);
		border-radius: var(--r-md);
		text-decoration: none;
		color: inherit;
	}
	.row:active {
		background: var(--surface-2);
	}
	.rmain {
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
		min-width: 0;
	}
	.date {
		font-family: var(--font-display);
		font-weight: 600;
		letter-spacing: 0.02em;
		color: var(--chalk);
	}
	.title {
		font-size: var(--text-sm);
		color: var(--chalk-dim);
	}
	.stats {
		margin-left: auto;
		display: flex;
		gap: 0.7rem;
		font-size: var(--text-xs);
		color: var(--chalk-dim);
		white-space: nowrap;
	}
	.stats .vol {
		color: var(--chalk);
		font-weight: 700;
	}
	.stats .act {
		color: var(--activity);
		font-weight: 700;
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.05em;
	}
	/* Freeform lifting session: groups worked + effort, in place of the ex/sets/volume rollup. */
	.stats .grp {
		color: var(--chalk);
		font-weight: 700;
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.05em;
	}
	.stats .int {
		color: var(--chalk-dim);
		text-transform: capitalize;
	}
	.chev {
		color: var(--chalk-faint);
		font-size: 1.3rem;
	}
	.empty {
		text-align: center;
		color: var(--chalk-dim);
		padding: 3rem 1rem;
	}
</style>
