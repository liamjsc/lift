<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import type { QuickLog } from '$lib/server/quickLog';

	// Type what you ate and Claude turns it into meals. Each log waits here as a chip until it's done,
	// then the page reloads and its meals appear in the day. The page polls while any log is waiting
	// and stops when none is. An estimate takes seconds, but without an API key the log waits for
	// Liam's PC, which may be off, so a chip shows how long it has waited.
	let { date, logs }: { date: string; logs: QuickLog[] } = $props();

	const POLL_MS = 3000;

	let text = $state('');
	let sending = $state(false);
	let problem = $state<string | null>(null);
	let retrying = $state<string | null>(null);
	let now = $state(Date.now());

	const open = $derived(logs.filter((log) => log.status !== 'done'));
	const waiting = $derived(logs.some((log) => log.status === 'pending' || log.status === 'processing'));

	$effect(() => {
		if (!waiting) return;
		const timer = setInterval(poll, POLL_MS);
		return () => clearInterval(timer);
	});

	async function poll() {
		now = Date.now();
		const res = await fetch(`/api/quick-logs?date=${date}`);
		if (!res.ok) return;
		const fresh: QuickLog[] = (await res.json()).logs;
		const status = new Map(logs.map((log) => [log.id, log.status]));
		if (fresh.some((log) => status.get(log.id) !== log.status)) await invalidateAll();
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const words = text.trim();
		if (!words || sending) return;
		sending = true;
		problem = null;
		try {
			const res = await fetch('/api/quick-logs', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ kind: 'nutrition', text: words, date })
			});
			if (!res.ok) {
				const body = await res.json().catch(() => null);
				problem = body?.problems?.join(' ') ?? `lift answered ${res.status}. Try again.`;
				return;
			}
			text = '';
			now = Date.now();
			await invalidateAll();
		} catch {
			problem = 'lift is unreachable. Check your connection and try again.';
		} finally {
			sending = false;
		}
	}

	async function retry(id: string) {
		retrying = id;
		try {
			await fetch(`/api/quick-logs/${id}/retry`, { method: 'POST' });
			now = Date.now();
			await invalidateAll();
		} finally {
			retrying = null;
		}
	}

	function waited(createdAt: string): string {
		const minutes = Math.floor((now - Date.parse(createdAt)) / 60_000);
		if (minutes < 1) return '<1 min';
		if (minutes < 60) return `${minutes} min`;
		return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
	}
</script>

<section class="quick" aria-label="Quick log">
	<form class="entry" onsubmit={submit}>
		<input
			class="field"
			bind:value={text}
			maxlength={2000}
			placeholder="What did you eat?"
			aria-label="What did you eat?"
			autocomplete="off"
			enterkeyhint="send"
		/>
		<button class="btn btn--primary" type="submit" disabled={sending || !text.trim()}>
			{sending ? 'Logging…' : 'Log'}
		</button>
	</form>
	{#if problem}<p class="problem" role="alert">{problem}</p>{/if}

	{#if open.length}
		<ul class="chips" aria-live="polite">
			{#each open as log (log.id)}
				<li class="chip" class:failed={log.status === 'failed'}>
					<span class="dot" aria-hidden="true"></span>
					<div class="body">
						<p class="words">{log.text}</p>
						{#if log.status === 'failed'}
							<p class="state">Couldn't turn this into meals: {log.error}</p>
						{:else}
							<p class="state">Processing… <span class="num">{waited(log.createdAt)}</span></p>
						{/if}
					</div>
					{#if log.status === 'failed'}
						<button class="btn retry" type="button" onclick={() => retry(log.id)} disabled={retrying === log.id}>
							Retry
						</button>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.quick {
		display: flex;
		flex-direction: column;
		gap: var(--sp-2);
	}
	.entry {
		display: flex;
		gap: var(--sp-2);
	}
	.field {
		flex: 1;
		min-width: 0;
		min-height: var(--tap);
		padding: 0 var(--sp-3);
		font-size: 1rem; /* 16px keeps iOS from zooming on focus */
		color: var(--chalk);
		background: var(--surface-2);
		border: var(--border);
		border-radius: var(--r-md);
	}
	.field::placeholder {
		color: var(--chalk-faint);
	}
	.field:focus {
		outline: 2px solid var(--molten);
		outline-offset: 0;
		border-color: transparent;
	}
	.entry .btn:disabled {
		opacity: 0.45;
		cursor: default;
	}
	.problem {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--danger);
	}

	.chips {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: var(--sp-2);
	}
	/* Dashed, because a chip is a meal that doesn't exist yet. */
	.chip {
		display: grid;
		grid-template-columns: auto 1fr auto;
		align-items: center;
		gap: var(--sp-3);
		padding: var(--sp-3) var(--sp-4);
		background: var(--surface);
		border: 1px dashed var(--steel-2);
		border-radius: var(--r-lg);
	}
	.dot {
		width: 8px;
		height: 8px;
		border-radius: var(--r-pill);
		background: var(--molten);
	}
	@media (prefers-reduced-motion: no-preference) {
		.chip:not(.failed) .dot {
			animation: pulse 1.6s var(--ease) infinite;
		}
	}
	@keyframes pulse {
		50% {
			opacity: 0.3;
		}
	}
	.body {
		min-width: 0;
	}
	.words {
		margin: 0;
		color: var(--chalk);
		overflow-wrap: anywhere;
	}
	.state {
		margin: var(--sp-1) 0 0;
		font-size: var(--text-sm);
		color: var(--chalk-dim);
	}
	.failed .dot {
		background: var(--danger);
	}
	.failed .state {
		color: var(--danger);
	}
	.retry {
		font-size: var(--text-sm);
	}
</style>
