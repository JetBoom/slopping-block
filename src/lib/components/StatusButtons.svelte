<script lang="ts">
	import { ThumbsUp, ThumbsDown, MessageSquarePlus } from '@lucide/svelte';
	import type { FileEntry, Status } from '#lib/types.ts';
	import { assets } from '#lib/client/assets.svelte.ts';

	let {
		file,
		size = 'sm',
		onrate,
		onrevise
	}: {
		file: FileEntry;
		size?: 'sm' | 'lg';
		/** Called after keep/bad is chosen or cleared. */
		onrate?: (status: Status | null) => void;
		/** "Revise" needs a comment: the parent opens the comment box. */
		onrevise: () => void;
	} = $props();

	const options = [
		{ status: 'keep', label: 'Keep', key: 'K', icon: ThumbsUp, on: 'bg-emerald-500 text-emerald-950 border-emerald-400', hover: 'hover:text-emerald-300 hover:border-emerald-500/60' },
		{ status: 'revise', label: 'Revise', key: 'R', icon: MessageSquarePlus, on: 'bg-amber-400 text-amber-950 border-amber-300', hover: 'hover:text-amber-300 hover:border-amber-400/60' },
		{ status: 'bad', label: 'Bad', key: 'B', icon: ThumbsDown, on: 'bg-rose-500 text-rose-950 border-rose-400', hover: 'hover:text-rose-300 hover:border-rose-500/60' }
	] as const;

	function pick(s: Status) {
		if (s === 'revise') {
			onrevise();
			return;
		}
		const next = file.status === s ? null : s;
		void assets.setStatus(file.path, next);
		onrate?.(next);
	}
</script>

<div class="grid grid-cols-3 gap-1.5" role="group" aria-label="Review {file.name}">
	{#each options as o (o.status)}
		{@const active = file.status === o.status}
		<button
			type="button"
			class="flex items-center justify-center gap-1.5 rounded-lg border font-medium transition-colors select-none
				{size === 'lg' ? 'h-12 text-base' : 'h-9 text-xs'}
				{active ? o.on : `border-zinc-700/80 bg-zinc-800/60 text-zinc-400 ${o.hover}`}"
			aria-pressed={active}
			title={o.status === 'revise' ? 'Needs revision: add a comment (R)' : `${active ? 'Clear' : o.label} (${o.key})`}
			onclick={() => pick(o.status)}
		>
			<o.icon class={size === 'lg' ? 'size-5' : 'size-4'} />
			<span class={size === 'lg' ? '' : 'hidden @[13rem]:inline'}>{o.label}</span>
			{#if size === 'lg'}<kbd class="ml-1 hidden rounded bg-black/20 px-1.5 text-xs opacity-70 md:inline">{o.key}</kbd>{/if}
		</button>
	{/each}
</div>
