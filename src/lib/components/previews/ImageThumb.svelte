<script lang="ts">
	import type { FileEntry } from '#lib/types.ts';
	import { fileUrl } from '#lib/types.ts';
	import { needsDecode, decodedImageUrl } from '#lib/client/images.ts';

	let { file, ondims }: { file: FileEntry; ondims?: (w: number, h: number) => void } = $props();

	let src = $state('');
	let error = $state('');
	let img = $state<HTMLImageElement>();
	let small = $state(false);
	let holder: HTMLDivElement;

	const fileHref = $derived(fileUrl(file));
	const fileExt = $derived(file.ext);

	$effect(() => {
		const url = fileHref;
		const ext = fileExt;
		error = '';
		if (!needsDecode(ext)) {
			src = url;
			return;
		}
		src = '';
		let cancelled = false;
		const io = new IntersectionObserver(
			([e]) => {
				if (!e.isIntersecting) return;
				io.disconnect();
				decodedImageUrl(url, ext)
					.then((u) => !cancelled && (src = u))
					.catch((err) => !cancelled && (error = err?.message ?? 'decode failed'));
			},
			{ rootMargin: '200px' }
		);
		io.observe(holder);
		return () => {
			cancelled = true;
			io.disconnect();
		};
	});

	function loaded() {
		if (!img) return;
		ondims?.(img.naturalWidth, img.naturalHeight);
		// Pixel art and tiny textures look better crisp than blurred.
		small = img.naturalWidth <= 128 && img.naturalHeight <= 128;
	}
</script>

<div bind:this={holder} class="checker grid size-full place-items-center overflow-hidden">
	{#if src}
		<img
			bind:this={img}
			{src}
			alt={file.name}
			loading="lazy"
			decoding="async"
			draggable="false"
			class="size-full object-contain {small ? '[image-rendering:pixelated]' : ''}"
			onload={loaded}
			onerror={() => (error = 'Image failed to load')}
		/>
	{:else if error}
		<span class="p-3 text-center text-xs text-rose-300/80">{error}</span>
	{:else}
		<div class="size-6 animate-spin rounded-full border-2 border-zinc-600 border-t-zinc-300"></div>
	{/if}
</div>
