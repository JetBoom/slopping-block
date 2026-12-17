<script lang="ts">
	import { Maximize2, Box, Music, Image as ImageIcon, Film, FileText, File, MessageSquare, Bot, GitBranch } from '@lucide/svelte';
	import type { FileEntry } from '#lib/types.ts';
	import { activeClaim, fileUrl } from '#lib/types.ts';
	import { assets } from '#lib/client/assets.svelte.ts';
	import { session } from '#lib/client/session.svelte.ts';
	import { now } from '#lib/client/clock.svelte.ts';
	import { formatBytes } from '#lib/client/tree.ts';
	import StatusButtons from './StatusButtons.svelte';
	import ModelThumb from './previews/ModelThumb.svelte';
	import AudioWave from './previews/AudioWave.svelte';
	import ImageThumb from './previews/ImageThumb.svelte';
	import TextView from './previews/TextView.svelte';
	import OtherThumb from './previews/OtherThumb.svelte';
	import type { ModelStats } from '#lib/client/three/load.ts';

	let {
		file,
		showDir = false,
		version = 1,
		versionCount = 1,
		onopen,
		onrevise
	}: {
		file: FileEntry;
		showDir?: boolean;
		version?: number;
		versionCount?: number;
		onopen: (path: string) => void;
		onrevise: (path: string) => void;
	} = $props();

	const kindIcon = { model: Box, audio: Music, image: ImageIcon, video: Film, text: FileText, blend: Box, other: File };
	const KindIcon = $derived(kindIcon[file.kind]);

	let detail = $state('');
	const isNew = $derived(assets.arrived.has(file.path));
	const flash = $derived(assets.remoteChanges.get(file.path) ?? 0);
	const claim = $derived(activeClaim(file, now.value));
	const superseded = $derived(!!file.revisedAs);

	const ring = $derived(
		claim
			? 'border-violet-400/70 shadow-[0_0_0_1px_rgb(167_139_250/0.35)]'
			: file.status === 'keep'
				? 'border-emerald-500/70 shadow-[0_0_0_1px_rgb(16_185_129/0.35)]'
				: file.status === 'revise'
					? 'border-amber-400/70 shadow-[0_0_0_1px_rgb(251_191_36/0.3)]'
					: file.status === 'bad'
						? 'border-rose-500/50'
						: 'border-zinc-800'
	);

	function modelStats(s: ModelStats) {
		detail = `${s.triangles.toLocaleString()} tris`;
	}
	function dims(w: number, h: number) {
		detail = `${w}×${h}`;
	}
</script>

<article
	class="group @container relative flex flex-col overflow-hidden rounded-xl border bg-zinc-900 transition-colors {ring}"
	data-path={file.path}
>
	{#key flash}
		{#if flash}<div class="remote-flash pointer-events-none absolute inset-0 z-10 rounded-xl"></div>{/if}
	{/key}

	<div
		class="relative aspect-square overflow-hidden bg-zinc-950/60 transition {file.status === 'bad'
			? 'opacity-45 grayscale-[0.6]'
			: superseded
				? 'opacity-70'
				: ''}"
	>
		{#if file.kind === 'audio'}
			<AudioWave {file} />
		{:else}
			<button type="button" class="block size-full" aria-label="Open {file.name}" onclick={() => onopen(file.path)}>
				{#if file.kind === 'model'}
					<ModelThumb {file} onstats={modelStats} />
				{:else if file.kind === 'image'}
					<ImageThumb {file} ondims={dims} />
				{:else if file.kind === 'text'}
					<TextView {file} />
				{:else if file.kind === 'video'}
					<!-- svelte-ignore a11y_media_has_caption -->
					<video
						src="{fileUrl(file)}#t=0.1"
						class="size-full object-contain"
						muted
						loop
						playsinline
						preload="metadata"
						onmouseenter={(e) => e.currentTarget.play()}
						onmouseleave={(e) => e.currentTarget.pause()}
					></video>
				{:else}
					<OtherThumb {file} />
				{/if}
			</button>
		{/if}

		<div class="pointer-events-none absolute top-2 left-2 flex flex-wrap items-center gap-1.5 pr-10">
			<span class="grid size-6 place-items-center rounded-md bg-black/55 text-zinc-300 backdrop-blur">
				<KindIcon class="size-3.5" />
			</span>
			{#if versionCount > 1 || version > 1}
				<span class="flex h-6 items-center gap-1 rounded-md bg-black/55 px-1.5 text-[11px] font-medium text-zinc-200 backdrop-blur" title="Version {version} of {versionCount}">
					<GitBranch class="size-3" />v{version}{#if versionCount > 1}<span class="text-zinc-500">/{versionCount}</span>{/if}
				</span>
			{/if}
			{#if isNew}
				<span class="rounded-md bg-sky-500 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-sky-950">NEW</span>
			{/if}
		</div>
		<button
			type="button"
			class="absolute top-2 right-2 grid size-7 place-items-center rounded-md bg-black/50 text-zinc-300 backdrop-blur transition hover:bg-black/70 hover:text-white md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
			aria-label="Open {file.name} full screen"
			onclick={() => onopen(file.path)}
		>
			<Maximize2 class="size-3.5" />
		</button>

		{#if claim || superseded || file.comments.length}
			<div class="pointer-events-none absolute right-2 bottom-2 left-2 flex flex-wrap justify-end gap-1.5">
				{#if claim}
					<span class="flex items-center gap-1 rounded-md bg-violet-500/90 px-1.5 py-0.5 text-[10px] font-semibold text-violet-950" title="{claim.by} is making the next version">
						<Bot class="size-3" /> In progress
					</span>
				{:else if superseded}
					<span class="flex items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] text-sky-200 backdrop-blur" title="Revised as {file.revisedAs}">
						<GitBranch class="size-3" /> Revised
					</span>
				{/if}
				{#if file.comments.length}
					<span class="flex items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] text-amber-200 backdrop-blur">
						<MessageSquare class="size-3" />{file.comments.length}
					</span>
				{/if}
			</div>
		{/if}
	</div>

	<div class="flex flex-col gap-2 p-2.5">
		<button type="button" class="min-w-0 text-left" onclick={() => onopen(file.path)} title={file.path}>
			<div class="truncate text-sm font-medium text-zinc-100">{file.name}</div>
			<div class="truncate text-xs text-zinc-500">
				{#if showDir && file.dir}<span class="text-zinc-400">{file.dir}/</span> · {/if}{formatBytes(file.size)}{#if detail} · {detail}{/if}
			</div>
		</button>
		{#if file.comments.length}
			<button
				type="button"
				class="line-clamp-2 rounded-md bg-amber-400/10 px-2 py-1 text-left text-xs text-amber-100/90"
				title={file.comments.at(-1)?.text}
				onclick={() => onopen(file.path)}
			>
				{file.comments.at(-1)?.text}
			</button>
		{/if}
		{#if session.canEdit(file.dir)}
			<StatusButtons {file} onrevise={() => onrevise(file.path)} />
		{/if}
	</div>
</article>
