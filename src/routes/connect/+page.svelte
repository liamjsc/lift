<script lang="ts">
	import { page } from '$app/stores';

	let mcpUrl = $derived(`${$page.url.origin}/mcp`);
	let copied = $state(false);
	async function copyUrl() {
		try {
			await navigator.clipboard.writeText(mcpUrl);
			copied = true;
			setTimeout(() => (copied = false), 2000);
		} catch {
			copied = false;
		}
	}
</script>

<svelte:head>
	<title>Use lift with Claude</title>
</svelte:head>

<main>
	<header class="hero">
		<div class="brand">🏋 LI<span class="f">F</span>T</div>
		<div class="eyebrow">Use lift with Claude</div>
		<h1 class="page-title">Add lift to your Claude</h1>
		<p class="lede">
			lift is driven by your Claude. Connect it once, then just talk to Claude — it imports your
			training, builds your plan, and keeps it progressing. You do the workouts; it does the rest.
		</p>
	</header>

	<ol class="steps">
		<li class="step">
			<span class="n num">1</span>
			<div class="body">
				<h2 class="stitle">Add the lift connector</h2>
				<p>In Claude (claude.ai), open <b>Settings → Connectors → Add custom connector</b>. Paste this:</p>
				<div class="urlrow">
					<code class="url num">{mcpUrl}</code>
					<button class="btn btn--primary copy" onclick={copyUrl}>{copied ? 'Copied ✓' : 'Copy'}</button>
				</div>
				<p class="hint">Name it “lift” and add it. That’s the only setup.</p>
			</div>
		</li>

		<li class="step">
			<span class="n num">2</span>
			<div class="body">
				<h2 class="stitle">Sign in once</h2>
				<p>
					The first time Claude uses lift, it’ll ask you to connect. <b>Sign in with Discord</b> — that
					creates your lift account — and click <b>Approve</b>. One time only; the only lift screen you’ll see.
				</p>
			</div>
		</li>

		<li class="step">
			<span class="n num">3</span>
			<div class="body">
				<h2 class="stitle">Tell Claude to set you up</h2>
				<p>Back in your chat, say:</p>
				<p class="say">“Set up my workouts in lift.”</p>
				<p>
					Claude will ask where your training lives — an app export (Strong, Hevy…), a spreadsheet, or
					just describe it — and it’ll bring in your history and build your plan. No forms, no reformatting.
				</p>
			</div>
		</li>

		<li class="step">
			<span class="n num">4</span>
			<div class="body">
				<h2 class="stitle">Work out</h2>
				<p>
					Open <a href="/">lift on your phone</a> (Add to Home Screen) to tap through each session at the
					gym — every set pre-filled. Claude progresses your plan between workouts.
				</p>
			</div>
		</li>
	</ol>

	<p class="foot muted">Already connected? Just tell your Claude what you want to train.</p>
</main>

<style>
	main {
		max-width: var(--maxw);
		margin: 0 auto;
		padding: var(--sp-5) var(--sp-4) calc(var(--sp-6) + env(safe-area-inset-bottom));
	}
	.hero {
		text-align: center;
		margin-bottom: var(--sp-5);
	}
	.brand {
		font-family: var(--font-display);
		font-weight: 700;
		letter-spacing: 0.16em;
		text-transform: uppercase;
		font-size: var(--text-lg);
		color: var(--chalk);
		margin-bottom: var(--sp-4);
	}
	.brand .f {
		color: var(--molten);
	}
	.hero .page-title {
		margin: 0.25rem 0 var(--sp-3);
		font-size: var(--text-2xl);
	}
	.lede {
		color: var(--chalk-dim);
		font-size: var(--text-base);
		margin: 0;
	}
	.steps {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: var(--sp-3);
	}
	.step {
		display: flex;
		gap: var(--sp-3);
		background: var(--surface);
		border: var(--border);
		border-radius: var(--r-lg);
		padding: var(--sp-4);
	}
	.n {
		flex: none;
		width: 2rem;
		height: 2rem;
		border-radius: var(--r-pill);
		background: var(--molten);
		color: var(--molten-ink);
		font-weight: 800;
		display: grid;
		place-items: center;
	}
	.body {
		min-width: 0;
	}
	.stitle {
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.04em;
		font-weight: 600;
		font-size: var(--text-lg);
		margin: 0.15rem 0 var(--sp-2);
		color: var(--chalk);
	}
	.body p {
		margin: 0 0 var(--sp-2);
		color: var(--chalk-dim);
		font-size: var(--text-sm);
		line-height: 1.5;
	}
	.body p b {
		color: var(--chalk);
	}
	.urlrow {
		display: flex;
		gap: var(--sp-2);
		align-items: stretch;
		margin: var(--sp-2) 0;
	}
	.url {
		flex: 1;
		min-width: 0;
		background: var(--surface-2);
		border: var(--border);
		border-radius: var(--r-sm);
		padding: 0.6rem 0.7rem;
		color: var(--chalk);
		font-size: 0.8rem;
		overflow-x: auto;
		white-space: nowrap;
		display: flex;
		align-items: center;
	}
	.copy {
		flex: none;
		min-height: auto;
		padding: 0 var(--sp-3);
	}
	.hint {
		font-size: var(--text-xs) !important;
		color: var(--chalk-faint) !important;
	}
	.say {
		font-family: var(--font-display);
		font-size: var(--text-lg);
		color: var(--molten) !important;
		background: color-mix(in srgb, var(--molten) 12%, transparent);
		border-radius: var(--r-sm);
		padding: var(--sp-2) var(--sp-3);
		margin: 0 0 var(--sp-2) !important;
	}
	.foot {
		text-align: center;
		margin: var(--sp-5) 0 0;
		font-size: var(--text-sm);
	}
	a {
		color: var(--molten);
	}
</style>
