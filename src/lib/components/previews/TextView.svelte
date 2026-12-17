<script lang="ts">
	import type { FileEntry } from '#lib/types.ts';
	import { fileUrl } from '#lib/types.ts';
	import { renderMarkdown } from '#lib/client/markdown.ts';

	let { file, large = false }: { file: FileEntry; large?: boolean } = $props();

	const url = $derived(fileUrl(file));
	const mode = $derived(file.ext === 'md' ? 'md' : file.ext === 'txt' ? 'prose' : 'code');
	let text = $state<string | null>(null);
	let truncated = $state(false);
	let holder: HTMLDivElement;

	// Cards only need the start of the file; full screen gets up to 2 MB.
	$effect(() => {
		const u = url;
		const limit = large ? 2 * 1024 * 1024 : 6 * 1024;
		text = null;
		const ctrl = new AbortController();
		const go = () =>
			fetch(u, { signal: ctrl.signal, headers: { range: `bytes=0-${limit - 1}` } })
				.then(async (r) => {
					const total = Number(r.headers.get('content-range')?.split('/')[1] ?? 0);
					truncated = total > limit;
					text = await r.text();
				})
				.catch(() => {});
		if (large) go();
		else {
			const io = new IntersectionObserver(
				([e]) => {
					if (e.isIntersecting) {
						io.disconnect();
						go();
					}
				},
				{ rootMargin: '200px' }
			);
			io.observe(holder);
			return () => {
				io.disconnect();
				ctrl.abort();
			};
		}
		return () => ctrl.abort();
	});

	const html = $derived(text !== null && mode === 'md' ? renderMarkdown(text) : '');
</script>

<div
	bind:this={holder}
	class="size-full overflow-hidden text-left {large ? 'overflow-y-auto' : ''}"
>
	{#if text === null}
		<div class="grid size-full place-items-center">
			<div class="size-6 animate-spin rounded-full border-2 border-zinc-700 border-t-zinc-300"></div>
		</div>
	{:else if large}
		<div class="mx-auto max-w-3xl px-5 py-6 md:px-8 md:py-10">
			{#if mode === 'md'}
				<article class="prose prose-invert prose-zinc max-w-none prose-headings:scroll-mt-4 prose-a:text-sky-300 prose-pre:bg-zinc-900">
					{@html html}
				</article>
			{:else if mode === 'prose'}
				<p class="text-[15px] leading-relaxed whitespace-pre-wrap text-zinc-200">{text}</p>
			{:else}
				<pre class="font-mono text-sm whitespace-pre-wrap text-zinc-300">{text}</pre>
			{/if}
			{#if truncated}<p class="mt-6 text-xs text-zinc-500">Showing the first 2 MB.</p>{/if}
		</div>
	{:else}
		<!-- Card: a fading excerpt -->
		<div class="relative size-full bg-zinc-900/60 p-3.5 pt-10 [mask-image:linear-gradient(to_bottom,black_70%,transparent)]">
			{#if mode === 'md'}
				<article class="prose prose-invert prose-zinc prose-xs max-w-none text-[11px] leading-snug [&_h1]:text-sm [&_h2]:text-xs [&_h3]:text-xs [&_*]:my-1.5">
					{@html html}
				</article>
			{:else if mode === 'prose'}
				<p class="text-[11px] leading-snug whitespace-pre-wrap text-zinc-300">{text}</p>
			{:else}
				<pre class="font-mono text-[10px] leading-snug whitespace-pre-wrap text-zinc-400">{text}</pre>
			{/if}
		</div>
	{/if}
</div>
