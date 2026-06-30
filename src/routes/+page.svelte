<script lang="ts">
	let { data } = $props();
</script>

<main>
	<h1>🏋️ lift</h1>
	<p>Workout tracker — Phase 1 scaffold is live.</p>
	<p class="db">DB: {data.db}</p>
</main>

<style>
	main {
		font-family: system-ui, sans-serif;
		max-width: 28rem;
		margin: 4rem auto;
		padding: 0 1.5rem;
		text-align: center;
	}
	h1 {
		font-size: 2.5rem;
		margin-bottom: 0.25rem;
	}
	.db {
		font-family: ui-monospace, monospace;
		color: #555;
	}
</style>
