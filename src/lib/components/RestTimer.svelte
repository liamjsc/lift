<script lang="ts">
	// Compact rest-timer bar pinned to the bottom thumb-zone. Auto-started by the parent on
	// set completion; counts down from a per-instance duration with Skip and ±15s controls.
	// Fires an audible beep + vibration when it reaches zero (top complaint when timers are
	// silent in the background).

	let {
		seconds = $bindable(0),
		onskip
	}: {
		seconds: number;
		onskip: () => void;
	} = $props();

	let mm = $derived(Math.floor(Math.max(seconds, 0) / 60));
	let ss = $derived(Math.max(seconds, 0) % 60);
	let label = $derived(`${mm}:${String(ss).padStart(2, '0')}`);

	let interval: ReturnType<typeof setInterval> | null = null;

	function tick() {
		seconds -= 1;
		if (seconds <= 0) {
			done();
		}
	}

	function done() {
		stop();
		notify();
		onskip();
	}

	function stop() {
		if (interval) {
			clearInterval(interval);
			interval = null;
		}
	}

	function notify() {
		try {
			navigator.vibrate?.([200, 100, 200]);
		} catch {
			/* not supported */
		}
		try {
			const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
			const ctx = new Ctx();
			const osc = ctx.createOscillator();
			const gain = ctx.createGain();
			osc.frequency.value = 880;
			gain.gain.value = 0.08;
			osc.connect(gain).connect(ctx.destination);
			osc.start();
			osc.stop(ctx.currentTime + 0.25);
			setTimeout(() => ctx.close(), 400);
		} catch {
			/* audio blocked */
		}
	}

	$effect(() => {
		// (Re)start the interval whenever the component mounts. Parent remounts via {#key}.
		stop();
		interval = setInterval(tick, 1000);
		return stop;
	});
</script>

<div class="bar" role="timer" aria-live="off">
	<button class="adj" onclick={() => (seconds = Math.max(0, seconds - 15))} aria-label="minus 15 seconds">
		−15
	</button>
	<div class="count" class:warn={seconds <= 10}>
		<span class="rest">Rest</span>
		<span class="time">{label}</span>
	</div>
	<button class="adj" onclick={() => (seconds += 15)} aria-label="plus 15 seconds">+15</button>
	<button class="skip" onclick={() => done()}>Skip</button>
</div>

<style>
	.bar {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		z-index: 40;
		display: flex;
		align-items: stretch;
		gap: 0.5rem;
		padding: 0.5rem max(0.75rem, env(safe-area-inset-left))
			calc(0.5rem + env(safe-area-inset-bottom)) max(0.75rem, env(safe-area-inset-right));
		background: var(--iron-900);
		color: var(--chalk);
		border-top: var(--border);
		box-shadow: 0 -4px 16px rgba(0, 0, 0, 0.35);
	}
	.count {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		line-height: 1.05;
	}
	.rest {
		font-family: var(--font-display);
		font-size: 0.7rem;
		text-transform: uppercase;
		letter-spacing: 0.12em;
		color: var(--chalk-dim);
	}
	.time {
		font-family: var(--font-mono);
		font-variant-numeric: tabular-nums;
		font-size: 1.6rem;
		font-weight: 800;
	}
	.count.warn .time {
		color: var(--molten);
	}
	button {
		min-height: 52px;
		min-width: 56px;
		border: none;
		border-radius: var(--r-sm);
		font-family: var(--font-mono);
		font-size: 1rem;
		font-weight: 700;
		cursor: pointer;
	}
	.adj {
		background: var(--surface-2);
		color: var(--chalk);
	}
	.skip {
		background: color-mix(in srgb, var(--molten) 18%, transparent);
		color: var(--molten);
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.06em;
		padding: 0 1.1rem;
	}
	.adj:active,
	.skip:active {
		filter: brightness(1.3);
	}
</style>
