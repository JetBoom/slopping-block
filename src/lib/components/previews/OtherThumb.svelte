<script lang="ts">
	import { File, Box } from '@lucide/svelte';
	import type { FileEntry } from '#lib/types.ts';

	let { file, large = false }: { file: FileEntry; large?: boolean } = $props();
</script>

<div class="flex size-full flex-col items-center justify-center gap-2 p-4 text-center text-zinc-500">
	{#if file.kind === 'blend'}
		<Box class={large ? 'size-16' : 'size-10'} />
		<span class="text-xs">Blender file<br />Export as .glb to preview</span>
	{:else}
		<File class={large ? 'size-16' : 'size-10'} />
		<span class="font-mono text-xs uppercase">.{file.ext || 'file'}</span>
	{/if}
</div>
