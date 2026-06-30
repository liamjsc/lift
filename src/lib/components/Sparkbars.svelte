<script lang="ts">
	let {
		values,
		color,
		label,
		unit = ''
	}: { values: number[]; color: string; label: string; unit?: string } = $props();

	let max = $derived(Math.max(1, ...values));
	let latest = $derived(values.length ? values[values.length - 1] : 0);
	function fmt(n: number): string {
		return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n));
	}
</script>

<div class="spark">
	<div class="head">
		<span class="lbl">{label}</span>
		<span class="val">{fmt(latest)}{unit}</span>
	</div>
	<div class="bars" role="img" aria-label={`${label}: ${fmt(latest)}${unit} latest`}>
		{#each values as v}
			<div class="bar" class:zero={v === 0}>
				<div class="fill" style:height={`${Math.round((v / max) * 100)}%`} style:background={color}></div>
			</div>
		{/each}
	</div>
</div>

<style>
	.spark {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
	}
	.head {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
	}
	.lbl {
		font-size: 0.72rem;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: #94a3b8;
		font-weight: 700;
	}
	.val {
		font-size: 0.85rem;
		font-weight: 700;
		color: #0f172a;
		font-variant-numeric: tabular-nums;
	}
	.bars {
		display: flex;
		align-items: flex-end;
		gap: 2px;
		height: 36px;
	}
	.bar {
		flex: 1;
		height: 100%;
		display: flex;
		align-items: flex-end;
		background: #f1f5f9;
		border-radius: 2px;
		overflow: hidden;
	}
	.fill {
		width: 100%;
		min-height: 0;
		border-radius: 2px;
	}
	.bar.zero {
		background: #f8fafc;
	}
</style>
