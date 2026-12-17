<script lang="ts">
	import * as THREE from 'three';
	import type { FileEntry } from '#lib/types.ts';
	import { fileUrl } from '#lib/types.ts';
	import { needsDecode, decodedImageUrl } from '#lib/client/images.ts';
	import ModelViewer from './ModelViewer.svelte';
	import type { LoadedModel } from '#lib/client/three/load.ts';

	let { file }: { file: FileEntry } = $props();

	type Mode = 'fit' | 'actual' | 'tile' | 'sphere';
	type Bg = 'checker' | 'dark' | 'light';
	let mode = $state<Mode>('fit');
	let bg = $state<Bg>('checker');
	let pixelated = $state(false);
	let src = $state('');
	let error = $state('');
	let natural = $state<[number, number] | null>(null);

	const fileHref = $derived(fileUrl(file));
	const fileExt = $derived(file.ext);

	$effect(() => {
		const url = fileHref;
		const ext = fileExt;
		natural = null;
		error = '';
		if (!needsDecode(ext)) {
			src = url;
			return;
		}
		src = '';
		let cancelled = false;
		decodedImageUrl(url, ext)
			.then((u) => !cancelled && (src = u))
			.catch((e) => !cancelled && (error = e?.message ?? 'decode failed'));
		return () => (cancelled = true);
	});

	function onload(e: Event) {
		const img = e.currentTarget as HTMLImageElement;
		natural = [img.naturalWidth, img.naturalHeight];
		if (img.naturalWidth <= 128 && img.naturalHeight <= 128) pixelated = true;
	}

	// The same texture wrapped on a sphere and a cube, to judge tiling and scale.
	const loadSphere = $derived.by(() => {
		const s = src;
		return async (): Promise<LoadedModel> => {
			const tex = await new THREE.TextureLoader().loadAsync(s);
			tex.colorSpace = THREE.SRGBColorSpace;
			tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
			tex.anisotropy = 8;
			if (pixelated) tex.magFilter = THREE.NearestFilter;
			const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 });
			const sphereTex = tex.clone();
			sphereTex.repeat.set(2, 1);
			const sphere = new THREE.Mesh(
				new THREE.SphereGeometry(0.5, 64, 32),
				new THREE.MeshStandardMaterial({ map: sphereTex, roughness: 0.7 })
			);
			sphere.position.set(-0.65, 0.5, 0);
			const cube = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.85, 0.85), mat);
			cube.position.set(0.65, 0.425, 0);
			const g = new THREE.Group().add(sphere, cube);
			return {
				object: g,
				animations: [],
				stats: { triangles: 0, vertices: 0, meshes: 2, materials: 2, size: [2.15, 1, 1] }
			};
		};
	});

	const bgClass = $derived(bg === 'checker' ? 'checker' : bg === 'dark' ? 'bg-zinc-950' : 'bg-zinc-200');
	const modes: [Mode, string][] = [
		['fit', 'Fit'],
		['actual', '1:1'],
		['tile', 'Tile 3×3'],
		['sphere', '3D']
	];
</script>

<div class="flex size-full flex-col">
	<div class="relative min-h-0 flex-1 {mode === 'sphere' ? '' : bgClass}">
		{#if error}
			<div class="grid size-full place-items-center text-rose-300">{error}</div>
		{:else if !src}
			<div class="grid size-full place-items-center">
				<div class="size-8 animate-spin rounded-full border-2 border-zinc-600 border-t-zinc-200"></div>
			</div>
		{:else if mode === 'sphere'}
			<ModelViewer load={loadSphere} key={src + pixelated} showStats={false} />
		{:else if mode === 'tile'}
			<div
				class="size-full"
				style="background-image: url('{src}'); background-repeat: repeat; background-position: center; background-size: min(33.333%, {natural?.[0] ?? 512}px) auto; {pixelated
					? 'image-rendering: pixelated;'
					: ''}"
			></div>
		{:else}
			<div class="size-full {mode === 'actual' ? 'overflow-auto' : 'grid place-items-center p-2'}">
				<img
					{src}
					alt={file.name}
					{onload}
					class="{mode === 'fit' ? 'max-h-full max-w-full object-contain' : 'max-w-none'} {pixelated
						? '[image-rendering:pixelated]'
						: ''} {mode === 'actual' ? 'm-auto' : ''}"
					style={mode === 'fit' && natural && natural[0] < 256 ? `width: min(100%, ${natural[0] * 4}px)` : ''}
				/>
			</div>
		{/if}
	</div>

	<div class="flex flex-wrap items-center gap-2 border-t border-zinc-800 px-3 py-2 text-xs">
		<div class="flex overflow-hidden rounded-lg border border-zinc-700">
			{#each modes as [m, label] (m)}
				<button
					type="button"
					class="px-2.5 py-1.5 transition {mode === m ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200'}"
					onclick={() => (mode = m)}>{label}</button
				>
			{/each}
		</div>
		{#if mode !== 'sphere'}
			<div class="flex overflow-hidden rounded-lg border border-zinc-700">
				{#each ['checker', 'dark', 'light'] as const as b (b)}
					<button
						type="button"
						class="px-2.5 py-1.5 capitalize transition {bg === b ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200'}"
						onclick={() => (bg = b)}>{b}</button
					>
				{/each}
			</div>
		{/if}
		<label class="flex items-center gap-1.5 text-zinc-400">
			<input type="checkbox" bind:checked={pixelated} class="accent-sky-500" /> Pixelated
		</label>
		{#if natural}
			<span class="ml-auto font-mono text-zinc-500">{natural[0]} × {natural[1]}px</span>
		{/if}
	</div>
</div>
