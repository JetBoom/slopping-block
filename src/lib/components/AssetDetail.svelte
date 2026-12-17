<script lang="ts">
	import { Dialog } from 'bits-ui';
	import { X, ChevronLeft, ChevronRight, Download, MessageSquare, ChevronUp, Bot, GitBranch, Eye } from '@lucide/svelte';
	import type { FileEntry, Status } from '#lib/types.ts';
	import { activeClaim, fileUrl, parseVersion } from '#lib/types.ts';
	import { formatBytes, timeAgo } from '#lib/client/tree.ts';
	import { assets } from '#lib/client/assets.svelte.ts';
	import { player } from '#lib/client/audio.svelte.ts';
	import { prefs } from '#lib/client/prefs.svelte.ts';
	import { now } from '#lib/client/clock.svelte.ts';
	import { session } from '#lib/client/session.svelte.ts';
	import { loadModel } from '#lib/client/three/load.ts';
	import StatusButtons from './StatusButtons.svelte';
	import ReviewPanel from './ReviewPanel.svelte';
	import AudioWave from './previews/AudioWave.svelte';
	import TextView from './previews/TextView.svelte';
	import OtherThumb from './previews/OtherThumb.svelte';
	import ModelViewer from './viewers/ModelViewer.svelte';
	import ImageViewer from './viewers/ImageViewer.svelte';

	let {
		file,
		versions,
		position,
		prev,
		next,
		onnavigate,
		onclose,
		reviseSignal = 0
	}: {
		file: FileEntry | null;
		versions: FileEntry[];
		position: string;
		prev: string | null;
		next: string | null;
		onnavigate: (path: string) => void;
		onclose: () => void;
		/** Bumped by the grid's "Revise" button: open the comment box. */
		reviseSignal?: number;
	} = $props();

	// Key the heavy viewers on the file's URL, not the entry object: the entry is
	// replaced whenever its review changes, and that must not reload a model.
	const url = $derived(file ? fileUrl(file) : '');
	const ext = $derived(file?.ext ?? '');
	const loadThis = $derived.by(() => {
		const u = url;
		const e = ext;
		return () => loadModel(u, e);
	});
	const audioUrl = $derived(file?.kind === 'audio' ? url : null);

	const editable = $derived(file ? session.canEdit(file.dir) : false);

	let panelOpen = $state(false);
	let focusSignal = $state(0);
	function openComments() {
		panelOpen = true;
		focusSignal++;
	}
	$effect(() => {
		if (reviseSignal) openComments();
	});

	function rated(status: Status | null) {
		if (status && prefs.autoAdvance && next) setTimeout(() => onnavigate(next!), 180);
	}

	function rate(s: Status | null) {
		if (!file) return;
		const nextStatus = s && file.status === s ? null : s;
		void assets.setStatus(file.path, nextStatus);
		rated(nextStatus);
	}

	function keydown(e: KeyboardEvent) {
		if (!file || e.metaKey || e.ctrlKey || e.altKey) return;
		const t = e.target as HTMLElement;
		if (t.closest('input, textarea, select')) return;
		const k = e.key.toLowerCase();
		if (k === 'arrowright' || k === 'l') next && onnavigate(next);
		else if (k === 'arrowleft' || k === 'h') prev && onnavigate(prev);
		else if (editable && (k === 'k' || k === 'g' || k === '1')) rate('keep');
		else if (editable && (k === 'r' || k === 'c' || k === '2')) openComments();
		else if (editable && (k === 'b' || k === '3')) rate('bad');
		else if (editable && (k === 'x' || k === '0' || k === 'backspace')) rate(null);
		else if (k === ' ' && audioUrl) player.toggle(audioUrl);
		else return;
		e.preventDefault();
	}

	// Play sounds as you step through them.
	$effect(() => {
		if (audioUrl) player.play(audioUrl, 0);
	});

	// Touch: swipe left/right on the header or footer to move between assets.
	let touchX = 0;
	let touchY = 0;
	function touchstart(e: TouchEvent) {
		touchX = e.touches[0].clientX;
		touchY = e.touches[0].clientY;
	}
	function touchend(e: TouchEvent) {
		const dx = e.changedTouches[0].clientX - touchX;
		const dy = e.changedTouches[0].clientY - touchY;
		if (Math.abs(dx) < 60 || Math.abs(dy) > Math.abs(dx) * 0.7) return;
		if (dx < 0 && next) onnavigate(next);
		if (dx > 0 && prev) onnavigate(prev);
	}

	const claim = $derived(file ? activeClaim(file, now.value) : null);
</script>

<svelte:window onkeydown={keydown} />

<Dialog.Root
	open={!!file}
	onOpenChange={(o) => {
		if (!o) onclose();
	}}
>
	<Dialog.Portal>
		<Dialog.Overlay class="fixed inset-0 z-40 bg-black/80 backdrop-blur-sm" />
		<Dialog.Content
			class="fixed inset-0 z-50 flex flex-col bg-zinc-950 outline-none md:inset-4 md:overflow-hidden md:rounded-2xl md:border md:border-zinc-800 md:shadow-2xl"
			onOpenAutoFocus={(e) => e.preventDefault()}
		>
			{#if file}
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<header
					class="flex items-center gap-2 border-b border-zinc-800 px-2 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] md:px-4"
					ontouchstart={touchstart}
					ontouchend={touchend}
				>
					<Dialog.Close class="grid size-10 shrink-0 place-items-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-white" aria-label="Close">
						<X class="size-5" />
					</Dialog.Close>
					<div class="min-w-0 flex-1">
						<Dialog.Title class="flex items-center gap-2 truncate text-sm font-semibold text-zinc-100 md:text-base">
							<span class="truncate">{file.name}</span>
							{#if versions.length > 1}
								<span class="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300">
									v{parseVersion(file.name).version} of {versions.length}
								</span>
							{/if}
						</Dialog.Title>
						<Dialog.Description class="truncate text-xs text-zinc-500">
							{file.dir || '/'} · {formatBytes(file.size)} · modified {timeAgo(file.mtime)}
						</Dialog.Description>
					</div>
					<span class="hidden font-mono text-xs text-zinc-500 tabular-nums sm:inline">{position}</span>
					<a
						href="{fileUrl(file)}&download"
						class="grid size-10 place-items-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-white"
						title="Download"
						aria-label="Download"
						download={file.name}
					>
						<Download class="size-4" />
					</a>
					<button
						type="button"
						class="grid size-10 place-items-center rounded-lg text-zinc-300 hover:bg-zinc-800 disabled:opacity-30"
						disabled={!prev}
						onclick={() => prev && onnavigate(prev)}
						aria-label="Previous (←)"
						title="Previous (←)"
					>
						<ChevronLeft class="size-5" />
					</button>
					<button
						type="button"
						class="grid size-10 place-items-center rounded-lg text-zinc-300 hover:bg-zinc-800 disabled:opacity-30"
						disabled={!next}
						onclick={() => next && onnavigate(next)}
						aria-label="Next (→)"
						title="Next (→)"
					>
						<ChevronRight class="size-5" />
					</button>
				</header>

				<div class="flex min-h-0 flex-1 flex-col lg:flex-row">
					<div class="relative min-h-0 flex-1">
						{#key file.path + file.mtime}
							{#if file.kind === 'model'}
								<ModelViewer load={loadThis} key={url} />
							{:else if file.kind === 'image'}
								<ImageViewer {file} />
							{:else if file.kind === 'audio'}
								<div class="mx-auto flex size-full max-w-4xl items-center">
									<div class="h-72 w-full md:h-96"><AudioWave {file} large /></div>
								</div>
							{:else if file.kind === 'video'}
								<!-- svelte-ignore a11y_media_has_caption -->
								<video src={url} class="size-full object-contain" controls autoplay loop playsinline></video>
							{:else if file.kind === 'text'}
								<TextView {file} large />
							{:else}
								<OtherThumb {file} large />
							{/if}
						{/key}
					</div>

					<!-- Review panel: a column on wide screens, a collapsible sheet on phones -->
					<aside
						class="min-h-0 overflow-y-auto border-zinc-800 bg-zinc-950 lg:block lg:max-h-none lg:w-96 lg:border-l {panelOpen
							? 'max-h-[55%] border-t'
							: 'hidden'}"
					>
						<ReviewPanel {file} {versions} {onnavigate} {focusSignal} {editable} />
					</aside>
				</div>

				<footer
					class="flex flex-col gap-2 border-t border-zinc-800 px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:flex-row md:items-center md:gap-4 md:px-4"
					ontouchstart={touchstart}
					ontouchend={touchend}
				>
					<div class="w-full md:max-w-md">
						{#if editable}
							<StatusButtons {file} size="lg" onrate={rated} onrevise={openComments} />
						{:else}
							<div class="flex h-12 items-center gap-2 rounded-lg border border-zinc-800 px-3 text-sm text-zinc-400">
								<Eye class="size-4" /> View only{#if file.status}&nbsp;· marked <span class="font-medium text-zinc-200">{file.status}</span>{/if}
							</div>
						{/if}
					</div>
					<div class="flex items-center justify-between gap-3 text-xs text-zinc-500 md:ml-auto">
						<button
							type="button"
							class="flex items-center gap-1.5 rounded-lg border border-zinc-800 px-2.5 py-1.5 text-zinc-300 lg:hidden"
							onclick={() => (panelOpen = !panelOpen)}
						>
							<MessageSquare class="size-3.5" />
							{file.comments.length}
							{#if versions.length > 1}<GitBranch class="ml-1 size-3.5" />{versions.length}{/if}
							{#if claim}<Bot class="ml-1 size-3.5 text-violet-300" />{/if}
							<ChevronUp class="size-3.5 transition {panelOpen ? 'rotate-180' : ''}" />
						</button>
						<span class="font-mono tabular-nums sm:hidden">{position}</span>
						{#if editable}
							<label class="flex items-center gap-2">
								<input type="checkbox" bind:checked={prefs.autoAdvance} class="accent-sky-500" />
								Next after rating
							</label>
						{/if}
						<span class="hidden xl:inline">
							<kbd class="kbd">←</kbd><kbd class="kbd">→</kbd> browse · <kbd class="kbd">K</kbd> keep · <kbd class="kbd">R</kbd> revise ·
							<kbd class="kbd">B</kbd> bad · <kbd class="kbd">X</kbd> clear
						</span>
					</div>
				</footer>
			{/if}
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
