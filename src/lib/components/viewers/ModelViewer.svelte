<script lang="ts">
	import { onMount } from 'svelte';
	import * as THREE from 'three';
	import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
	import { RotateCcw, RefreshCw, Grid3x3, Shapes, Sun, Play, Pause } from '@lucide/svelte';
	import { disposeObject, type LoadedModel } from '#lib/client/three/load.ts';
	import { configureRenderer, createStage, studioEnvironment, type Stage } from '#lib/client/three/stage.ts';

	let { load, key, showStats = true }: { load: () => Promise<LoadedModel>; key: string; showStats?: boolean } = $props();

	let host: HTMLDivElement;
	let canvas: HTMLCanvasElement;
	let phase = $state<'loading' | 'ready' | 'error'>('loading');
	let message = $state('');
	let stats = $state<LoadedModel['stats'] | null>(null);
	let clips = $state<string[]>([]);
	let clip = $state(0);
	let animPlaying = $state(true);

	let spin = $state(true);
	let grid = $state(true);
	let wire = $state(false);
	let bright = $state(false);

	let renderer: THREE.WebGLRenderer;
	let controls: OrbitControls;
	let stage: Stage | null = null;
	let model: LoadedModel | null = null;
	let gridHelper: THREE.GridHelper | null = null;
	let mixer: THREE.AnimationMixer | null = null;
	let raf = 0;
	let lastT = 0;

	onMount(() => {
		renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
		renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
		configureRenderer(renderer);
		controls = new OrbitControls(new THREE.PerspectiveCamera(), canvas);
		controls.enableDamping = true;
		controls.addEventListener('start', () => (spin = false));

		const ro = new ResizeObserver(resize);
		ro.observe(host);
		const loop = () => {
			raf = requestAnimationFrame(loop);
			const now = performance.now();
			const dt = lastT ? Math.min(0.1, (now - lastT) / 1000) : 0;
			lastT = now;
			if (!stage) return;
			if (spin) stage.pivot.rotation.y += dt * 0.5;
			if (mixer && animPlaying) mixer.update(dt);
			controls.update();
			renderer.render(stage.scene, stage.camera);
		};
		loop();
		return () => {
			cancelAnimationFrame(raf);
			ro.disconnect();
			controls.dispose();
			teardown();
			renderer.dispose();
		};
	});

	function resize() {
		const w = host.clientWidth;
		const h = host.clientHeight;
		if (!w || !h || !renderer) return;
		renderer.setSize(w, h, false);
		if (stage) {
			stage.camera.aspect = w / h;
			stage.camera.updateProjectionMatrix();
		}
	}

	function teardown() {
		mixer?.stopAllAction();
		mixer = null;
		if (model) disposeObject(model.object);
		gridHelper?.geometry.dispose();
		model = null;
		stage = null;
	}

	// (Re)load whenever the asset changes.
	$effect(() => {
		void key;
		let cancelled = false;
		phase = 'loading';
		stats = null;
		clips = [];
		load()
			.then((m) => {
				if (cancelled || !renderer) {
					disposeObject(m.object);
					return;
				}
				teardown();
				model = m;
				stage = createStage(m.object, studioEnvironment(renderer));
				resize(); // set the real aspect ratio, then frame for it
				stage.reset();
				controls.object = stage.camera;
				controls.target.copy(stage.target);
				controls.minDistance = stage.radius * 0.2;
				controls.maxDistance = stage.radius * 20;
				controls.update();

				const size = Math.max(stage.radius * 3, 1e-3);
				gridHelper = new THREE.GridHelper(size, 20, 0x52525b, 0x2a2a30);
				gridHelper.visible = grid;
				stage.scene.add(gridHelper);
				applyWire();
				applyBright();

				if (m.animations.length) {
					mixer = new THREE.AnimationMixer(m.object);
					clips = m.animations.map((a, i) => a.name || `Clip ${i + 1}`);
					clip = 0;
					playClip(0);
				}
				stats = m.stats;
				resize();
				phase = 'ready';
			})
			.catch((e) => {
				if (cancelled) return;
				phase = 'error';
				message = e instanceof Error ? e.message : String(e);
			});
		return () => (cancelled = true);
	});

	function playClip(i: number) {
		if (!mixer || !model) return;
		mixer.stopAllAction();
		mixer.clipAction(model.animations[i]).play();
		animPlaying = true;
	}

	function applyWire() {
		model?.object.traverse((o) => {
			const mesh = o as THREE.Mesh;
			if (!mesh.isMesh) return;
			const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
			mats.forEach((m) => 'wireframe' in m && ((m as THREE.MeshStandardMaterial).wireframe = wire));
		});
	}
	function applyBright() {
		if (stage) stage.scene.environmentIntensity = bright ? 1.8 : 0.9;
		if (renderer) renderer.toneMappingExposure = bright ? 1.35 : 1;
	}

	function resetView() {
		if (!stage) return;
		stage.pivot.rotation.y = 0;
		stage.reset();
		controls.target.copy(stage.target);
		controls.update();
	}

	const fmt = (n: number) => (n >= 10 ? n.toFixed(1) : n.toFixed(2));
</script>

<div class="relative size-full" bind:this={host}>
	<canvas bind:this={canvas} class="absolute inset-0 size-full touch-none"></canvas>

	{#if phase === 'loading'}
		<div class="absolute inset-0 grid place-items-center">
			<div class="size-8 animate-spin rounded-full border-2 border-zinc-600 border-t-zinc-200"></div>
		</div>
	{:else if phase === 'error'}
		<div class="absolute inset-0 grid place-items-center p-6 text-center text-rose-300">Couldn't load model: {message}</div>
	{/if}

	{#snippet tool(on: boolean, label: string, click: () => void, Icon: typeof Grid3x3)}
		<button
			type="button"
			class="grid size-9 place-items-center rounded-lg border backdrop-blur transition {on
				? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
				: 'border-zinc-700/70 bg-zinc-900/70 text-zinc-300 hover:text-white'}"
			title={label}
			aria-label={label}
			aria-pressed={on}
			onclick={click}
		>
			<Icon class="size-4" />
		</button>
	{/snippet}

	<div class="absolute top-3 right-3 flex flex-col gap-1.5">
		{@render tool(false, 'Reset view', resetView, RotateCcw)}
		{@render tool(spin, 'Turntable', () => (spin = !spin), RefreshCw)}
		{@render tool(grid, 'Grid', () => {
			grid = !grid;
			if (gridHelper) gridHelper.visible = grid;
		}, Grid3x3)}
		{@render tool(wire, 'Wireframe', () => {
			wire = !wire;
			applyWire();
		}, Shapes)}
		{@render tool(bright, 'Brighter lighting', () => {
			bright = !bright;
			applyBright();
		}, Sun)}
	</div>

	{#if stats && showStats}
		<div class="pointer-events-none absolute bottom-3 left-3 rounded-lg bg-black/55 px-3 py-2 font-mono text-[11px] leading-relaxed text-zinc-300 backdrop-blur">
			<div>{stats.triangles.toLocaleString()} tris · {stats.vertices.toLocaleString()} verts</div>
			<div>{stats.meshes} mesh{stats.meshes === 1 ? '' : 'es'} · {stats.materials} material{stats.materials === 1 ? '' : 's'}</div>
			<div>{fmt(stats.size[0])} × {fmt(stats.size[1])} × {fmt(stats.size[2])} units</div>
		</div>
	{/if}

	{#if clips.length}
		<div class="absolute bottom-3 right-3 flex items-center gap-1.5 rounded-lg bg-black/55 p-1.5 backdrop-blur">
			<button
				type="button"
				class="grid size-8 place-items-center rounded-md text-zinc-200 hover:bg-white/10"
				aria-label={animPlaying ? 'Pause animation' : 'Play animation'}
				onclick={() => (animPlaying = !animPlaying)}
			>
				{#if animPlaying}<Pause class="size-4" />{:else}<Play class="size-4" />{/if}
			</button>
			<select
				class="max-w-40 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-200"
				bind:value={clip}
				onchange={() => playClip(clip)}
			>
				{#each clips as name, i (i)}<option value={i}>{name}</option>{/each}
			</select>
		</div>
	{/if}
</div>
