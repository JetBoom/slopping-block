<script lang="ts">
	import { onDestroy } from 'svelte';
	import * as THREE from 'three';
	import type { FileEntry } from '#lib/types.ts';
	import { fileUrl } from '#lib/types.ts';
	import { loadModel, disposeObject, type ModelStats } from '#lib/client/three/load.ts';
	import { createStage } from '#lib/client/three/stage.ts';
	import { thumbs, type ThumbView } from '#lib/client/three/thumbs.ts';

	let { file, onstats }: { file: FileEntry; onstats?: (s: ModelStats) => void } = $props();

	let canvas: HTMLCanvasElement;
	let phase = $state<'idle' | 'loading' | 'ready' | 'error'>('idle');
	let message = $state('');
	let view: ThumbView | null = null;
	let loadedObject: THREE.Object3D | null = null;
	let visible = false;
	let loadedUrl = '';

	const url = $derived(fileUrl(file));

	async function load(u: string) {
		loadedUrl = u;
		phase = 'loading';
		try {
			const model = await loadModel(u, file.ext);
			if (u !== loadedUrl || destroyed) {
				disposeObject(model.object);
				return;
			}
			teardown();
			const stage = createStage(model.object, thumbs.env);
			loadedObject = model.object;
			view = {
				canvas,
				scene: stage.scene,
				camera: stage.camera,
				pivot: stage.pivot,
				visible,
				dirty: true,
				held: false
			};
			thumbs.add(view);
			phase = 'ready';
			onstats?.(model.stats);
		} catch (e) {
			if (u !== loadedUrl) return;
			phase = 'error';
			message = e instanceof Error ? e.message : String(e);
		}
	}

	function teardown() {
		if (view) thumbs.remove(view);
		if (loadedObject) disposeObject(loadedObject);
		view = null;
		loadedObject = null;
	}

	// Load lazily, the first time the card comes near the viewport; reload if the file changes.
	$effect(() => {
		const u = url;
		const io = new IntersectionObserver(
			([entry]) => {
				visible = entry.isIntersecting;
				if (view) {
					view.visible = visible;
					if (visible) {
						view.dirty = true;
						thumbs.kick();
					}
				}
				if (visible && loadedUrl !== u) void load(u);
			},
			{ rootMargin: '150px' }
		);
		io.observe(canvas);
		return () => io.disconnect();
	});

	// Desktop: drag with the mouse to turn the model. Touch drags are left to scrolling.
	let dragX = 0;
	let startX = 0;
	let dragged = false;
	function down(e: PointerEvent) {
		if (e.pointerType !== 'mouse' || !view) return;
		dragX = startX = e.clientX;
		dragged = false;
		view.held = true;
		canvas.setPointerCapture(e.pointerId);
	}
	function move(e: PointerEvent) {
		if (!view?.held || !canvas.hasPointerCapture(e.pointerId)) return;
		view.pivot.rotation.y += (e.clientX - dragX) * 0.012;
		dragX = e.clientX;
		if (Math.abs(e.clientX - startX) > 4) dragged = true;
		view.dirty = true;
		thumbs.kick();
	}
	function up(e: PointerEvent) {
		if (!view) return;
		view.held = false;
		if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
	}

	let destroyed = false;
	onDestroy(() => {
		destroyed = true;
		teardown();
	});
</script>

<div class="relative size-full">
	<canvas
		bind:this={canvas}
		class="size-full {phase === 'ready' ? 'md:cursor-grab' : ''}"
		onpointerdown={down}
		onpointermove={move}
		onpointerup={up}
		onpointercancel={up}
		onclickcapture={(e) => {
			if (dragged) {
				e.stopPropagation();
				e.preventDefault();
				dragged = false;
			}
		}}
	></canvas>
	{#if phase === 'loading' || phase === 'idle'}
		<div class="absolute inset-0 grid place-items-center">
			<div class="size-6 animate-spin rounded-full border-2 border-zinc-600 border-t-zinc-300"></div>
		</div>
	{:else if phase === 'error'}
		<div class="absolute inset-0 grid place-items-center p-3 text-center text-xs text-rose-300/80">
			Couldn't load model<br /><span class="text-zinc-500">{message}</span>
		</div>
	{/if}
</div>
