<script lang="ts">
	import { ChevronRight, Folder, FolderOpen, FolderRoot } from '@lucide/svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import type { TreeNode } from '#lib/client/tree.ts';

	let { root, selected, onselect }: { root: TreeNode; selected: string; onselect: (path: string) => void } = $props();

	// Remember what's expanded across reloads; the root and first level start open.
	const KEY = 'aal:expanded:v1';
	const expanded = new SvelteSet<string>(
		(() => {
			try {
				const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
				return Array.isArray(v) ? v : null;
			} catch {
				return null;
			}
		})() ?? ['']
	);
	$effect(() => {
		localStorage.setItem(KEY, JSON.stringify([...expanded]));
	});

	// Always reveal the selected folder.
	$effect(() => {
		let p = selected;
		while (p) {
			const i = p.lastIndexOf('/');
			p = i < 0 ? '' : p.slice(0, i);
			expanded.add(p);
		}
	});

	function toggle(path: string) {
		if (expanded.has(path)) expanded.delete(path);
		else expanded.add(path);
	}
</script>

{#snippet node(n: TreeNode)}
	{@const open = expanded.has(n.path) || n.path === ''}
	{@const isSel = n.path === selected}
	<li>
		<div
			class="group flex items-center rounded-md pr-1.5 text-sm transition-colors {isSel
				? 'bg-sky-500/15 text-sky-200'
				: 'text-zinc-300 hover:bg-zinc-800/70'}"
			style="padding-left: {Math.max(0, n.depth - 1) * 14 + 2}px"
		>
			{#if n.path !== ''}
				<button
					type="button"
					class="grid size-7 shrink-0 place-items-center text-zinc-500 hover:text-zinc-200 {n.children.length ? '' : 'invisible'}"
					aria-label={open ? 'Collapse' : 'Expand'}
					onclick={() => toggle(n.path)}
				>
					<ChevronRight class="size-3.5 transition-transform {open ? 'rotate-90' : ''}" />
				</button>
			{/if}
			<button
				type="button"
				class="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left {n.path === '' ? 'pl-2' : ''}"
				onclick={() => {
					onselect(n.path);
					if (n.children.length) expanded.add(n.path);
				}}
			>
				{#if n.path === ''}
					<FolderRoot class="size-4 shrink-0 text-sky-400" />
				{:else if open && n.children.length}
					<FolderOpen class="size-4 shrink-0 text-zinc-400" />
				{:else}
					<Folder class="size-4 shrink-0 text-zinc-400" />
				{/if}
				<span class="truncate {n.path === '' ? 'font-semibold' : ''}">{n.name}</span>
			</button>
			<span class="ml-1 flex shrink-0 items-center gap-1 text-[11px] tabular-nums">
				{#if n.counts.unreviewed}
					<span class="rounded bg-sky-500/20 px-1.5 text-sky-300" title="{n.counts.unreviewed} unreviewed">{n.counts.unreviewed}</span>
				{:else if n.counts.total}
					<span class="text-emerald-400/80" title="All reviewed">✓</span>
				{/if}
				<span class="text-zinc-500" title="{n.counts.total} files">{n.counts.total}</span>
			</span>
		</div>
		{#if open && n.children.length}
			<ul>
				{#each n.children as c (c.path)}
					{@render node(c)}
				{/each}
			</ul>
		{/if}
	</li>
{/snippet}

<ul class="flex flex-col">
	{@render node(root)}
</ul>
