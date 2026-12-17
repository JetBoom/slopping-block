<script lang="ts">
	import { Play, Pause } from '@lucide/svelte';
	import type { FileEntry } from '#lib/types.ts';
	import { fileUrl } from '#lib/types.ts';
	import { player, getWaveform, drawWaveform, formatTime, type Waveform } from '#lib/client/audio.svelte.ts';

	let { file, large = false }: { file: FileEntry; large?: boolean } = $props();

	let canvas: HTMLCanvasElement;
	let wf = $state<Waveform | null>(null);
	let error = $state('');
	let width = $state(0);

	const url = $derived(fileUrl(file));
	const isCurrent = $derived(player.current === url);
	const playing = $derived(isCurrent && player.playing);
	const progress = $derived(isCurrent && player.duration ? player.time / player.duration : 0);

	// Decode lazily when the card scrolls into view.
	$effect(() => {
		const u = url;
		wf = null;
		error = '';
		let cancelled = false;
		const io = new IntersectionObserver(
			([e]) => {
				if (!e.isIntersecting) return;
				io.disconnect();
				getWaveform(u)
					.then((w) => !cancelled && (wf = w))
					.catch((err) => !cancelled && (error = err?.message ?? 'decode failed'));
			},
			{ rootMargin: '200px' }
		);
		io.observe(canvas);
		return () => {
			cancelled = true;
			io.disconnect();
		};
	});

	$effect(() => {
		void width;
		drawWaveform(canvas, wf, progress, {
			base: isCurrent ? 'rgb(113 113 122)' : 'rgb(82 82 91)',
			played: 'rgb(56 189 248)'
		});
	});

	function seek(e: MouseEvent) {
		const r = canvas.getBoundingClientRect();
		player.seek(url, Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)));
	}
</script>

<div class="flex size-full flex-col {large ? 'gap-4 p-4 md:p-8' : 'gap-2 p-3'}">
	<div class="relative min-h-0 flex-1" bind:clientWidth={width}>
		<canvas
			bind:this={canvas}
			class="absolute inset-0 size-full cursor-pointer"
			onclick={(e) => {
				e.stopPropagation();
				seek(e);
			}}
		></canvas>
		{#if error}
			<div class="absolute inset-0 grid place-items-center text-xs text-rose-300/80">Can't decode: {error}</div>
		{/if}
	</div>
	<div class="flex items-center gap-3">
		<button
			type="button"
			class="grid shrink-0 place-items-center rounded-full bg-sky-500 text-sky-950 shadow-lg shadow-sky-500/20 transition hover:bg-sky-400 active:scale-95 {large ? 'size-14' : 'size-10'}"
			aria-label={playing ? 'Pause' : 'Play'}
			onclick={(e) => {
				e.stopPropagation();
				player.toggle(url);
			}}
		>
			{#if playing}
				<Pause class={large ? 'size-6' : 'size-4'} fill="currentColor" />
			{:else}
				<Play class="{large ? 'size-6' : 'size-4'} translate-x-px" fill="currentColor" />
			{/if}
		</button>
		<div class="min-w-0 font-mono text-zinc-400 tabular-nums {large ? 'text-sm' : 'text-xs'}">
			{#if isCurrent}{formatTime(player.time)} / {/if}{wf ? formatTime(wf.duration) : '…'}
			{#if large && wf}
				<div class="text-zinc-500">{wf.channels === 1 ? 'mono' : `${wf.channels} ch`} · decoded at {(wf.sampleRate / 1000).toFixed(1)} kHz</div>
			{/if}
		</div>
	</div>
</div>
