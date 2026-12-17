<script lang="ts">
	import './layout.css';
	import { onMount } from 'svelte';
	import favicon from '#lib/assets/favicon.svg';
	import { session } from '#lib/client/session.svelte.ts';
	import { assets } from '#lib/client/assets.svelte.ts';
	import LoginScreen from '#lib/components/LoginScreen.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	onMount(() => session.check());

	// Signed out (here, or the server said so): forget everything we were shown.
	$effect(() => {
		if (session.status === 'out') assets.stop();
	});
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
	<meta name="apple-mobile-web-app-title" content="Slopping Block" />
</svelte:head>

{#if session.status === 'loading'}
	<div class="grid h-dvh place-items-center">
		<div class="size-8 animate-spin rounded-full border-2 border-zinc-700 border-t-zinc-300"></div>
	</div>
{:else if session.status === 'out'}
	<LoginScreen />
{:else}
	{@render children()}
{/if}
