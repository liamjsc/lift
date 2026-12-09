<script lang="ts">
	import '../app.css';
	import { page } from '$app/stores';
	import favicon from '$lib/assets/favicon.svg';
	import AppHeader from '$lib/components/AppHeader.svelte';

	let { children, data } = $props();

	// The top nav is a fixture on every authed page, except focused auth screens (login, device
	// approval, OAuth consent), where wandering off mid-flow would be wrong.
	const FOCUSED = ['/login', '/device', '/oauth/consent'];
	let showHeader = $derived(!!data.user && !FOCUSED.includes($page.url.pathname));
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

{#if showHeader}
	<AppHeader user={data.user} />
{/if}
{@render children()}
