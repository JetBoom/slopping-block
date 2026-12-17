<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { Dialog, Popover, Slider, Switch, ToggleGroup } from 'bits-ui';
	import {
		Menu,
		Search,
		SlidersHorizontal,
		Users,
		ChevronRight,
		Box,
		Music,
		Image as ImageIcon,
		Film,
		FileText,
		File,
		X,
		FolderInput
	} from '@lucide/svelte';
	import type { AssetKind, FileEntry } from '#lib/types.ts';
	import { familyKey, parseVersion } from '#lib/types.ts';
	import { assets } from '#lib/client/assets.svelte.ts';
	import { prefs } from '#lib/client/prefs.svelte.ts';
	import { thumbs } from '#lib/client/three/thumbs.ts';
	import {
		buildTree,
		inFolder,
		matchesStatus,
		sortFiles,
		emptyCounts,
		addToCounts,
		collator,
		type StatusFilter,
		type SortMode
	} from '#lib/client/tree.ts';
	import FolderTree from '#lib/components/FolderTree.svelte';
	import UserMenu from '#lib/components/UserMenu.svelte';
	import { session } from '#lib/client/session.svelte.ts';
	import AssetCard from '#lib/components/AssetCard.svelte';
	import AssetDetail from '#lib/components/AssetDetail.svelte';
	import logo from '#lib/assets/logo.svg';
	import mark from '#lib/assets/favicon.svg';

	onMount(() => assets.start());
	$effect(() => thumbs.setSpin(prefs.spin));

	// ── URL state: ?dir=folder&asset=path (shareable links) ─────────────
	const dir = $derived(page.url.searchParams.get('dir') ?? '');
	const openPath = $derived(page.url.searchParams.get('asset'));

	function setParams(changes: Record<string, string | null>, replace = false) {
		const url = new URL(page.url.href);
		for (const [k, v] of Object.entries(changes)) {
			if (v === null || v === '') url.searchParams.delete(k);
			else url.searchParams.set(k, v);
		}
		void goto(url, { reset: false, replace });
	}

	let drawerOpen = $state(false);
	let userMenu = $state<ReturnType<typeof UserMenu>>();
	let search = $state('');
	let main = $state<HTMLElement>();

	function selectDir(p: string) {
		drawerOpen = false;
		if (p !== dir) {
			setParams({ dir: p, asset: null });
			main?.scrollTo({ top: 0 });
		}
	}
	// Opening an asset pushes one history entry (so phone "back" closes it);
	// stepping between assets replaces it.
	let pushedAsset = false;
	function openAsset(p: string) {
		const push = !openPath;
		setParams({ asset: p }, !push);
		if (push) pushedAsset = true;
	}
	function closeAsset() {
		if (pushedAsset) {
			pushedAsset = false;
			history.back();
		} else setParams({ asset: null }, true);
	}

	// ── derived data ────────────────────────────────────────────────────
	const allFiles = $derived([...assets.files.values()]);
	const tree = $derived(buildTree(assets.rootName, assets.dirs, allFiles));
	const query = $derived(search.trim().toLowerCase());

	/** Version families: crate.glb, crate_v2.glb, crate_v3.glb … oldest first. */
	const families = $derived.by(() => {
		const m = new Map<string, FileEntry[]>();
		for (const f of allFiles) {
			const k = familyKey(f);
			let list = m.get(k);
			if (!list) m.set(k, (list = []));
			list.push(f);
		}
		for (const list of m.values()) list.sort((a, b) => parseVersion(a.name).version - parseVersion(b.name).version || a.mtime - b.mtime);
		return m;
	});
	const familyOf = (f: FileEntry) => families.get(familyKey(f)) ?? [f];
	const isLatest = (f: FileEntry) => familyOf(f).at(-1)?.path === f.path;

	/** Files in the selected folder (and subfolders), before kind and status filters. */
	const inScope = $derived(
		allFiles.filter(
			(f) =>
				inFolder(f, dir, prefs.recursive) &&
				(!query || f.path.toLowerCase().includes(query)) &&
				(!prefs.latestOnly || isLatest(f))
		)
	);
	const kindCounts = $derived.by(() => {
		const c: Partial<Record<AssetKind, number>> = {};
		for (const f of inScope) c[f.kind] = (c[f.kind] ?? 0) + 1;
		return c;
	});
	const kindScope = $derived(
		sortFiles(
			inScope.filter((f) => prefs.kind === 'all' || f.kind === prefs.kind),
			prefs.sort
		)
	);
	const counts = $derived.by(() => {
		const c = emptyCounts();
		for (const f of kindScope) addToCounts(c, f.status);
		return c;
	});
	const visible = $derived(kindScope.filter((f) => matchesStatus(f, prefs.status)));
	const visibleSet = $derived(new Set(visible.map((f) => f.path)));

	/** Group by folder when showing subfolders sorted by name. */
	const groups = $derived.by(() => {
		if (!prefs.recursive || prefs.sort !== 'name') return [{ dir: null as string | null, files: visible }];
		const map = new Map<string, FileEntry[]>();
		for (const f of visible) {
			let g = map.get(f.dir);
			if (!g) map.set(f.dir, (g = []));
			g.push(f);
		}
		return [...map.entries()]
			.sort(([a], [b]) => (a === dir ? -1 : b === dir ? 1 : collator.compare(a, b)))
			.map(([d, files]) => ({ dir: d as string | null, files }));
	});

	// ── detail view navigation ──────────────────────────────────────────
	const openFile = $derived(openPath ? (assets.files.get(openPath) ?? null) : null);
	const openVersions = $derived(openFile ? familyOf(openFile) : []);
	let reviseSignal = $state(0);
	function reviseAsset(p: string) {
		openAsset(p);
		reviseSignal++;
	}
	/** Walk the folder's list from the open file to the next one that passes the filters.
	 * Works even when the open file itself was just filtered out by rating it. */
	function neighbor(path: string | null, step: 1 | -1): string | null {
		if (!path) return null;
		const list = kindScope;
		let i = list.findIndex((f) => f.path === path);
		if (i < 0) return step === 1 ? (visible[0]?.path ?? null) : null;
		for (i += step; i >= 0 && i < list.length; i += step) {
			if (visibleSet.has(list[i].path)) return list[i].path;
		}
		return null;
	}
	const nextPath = $derived(neighbor(openPath, 1));
	const prevPath = $derived(neighbor(openPath, -1));
	const position = $derived.by(() => {
		const i = visible.findIndex((f) => f.path === openPath);
		return i >= 0 ? `${i + 1} / ${visible.length}` : `– / ${visible.length}`;
	});

	// ── display helpers ─────────────────────────────────────────────────
	const crumbs = $derived.by(() => {
		const parts = dir ? dir.split('/') : [];
		return [
			{ name: assets.rootName, path: '' },
			...parts.map((name, i) => ({ name, path: parts.slice(0, i + 1).join('/') }))
		];
	});

	const statusTabs: { value: StatusFilter; label: string; dot: string }[] = [
		{ value: 'all', label: 'All', dot: 'bg-zinc-400' },
		{ value: 'unreviewed', label: 'To review', dot: 'bg-sky-400' },
		{ value: 'keep', label: 'Keep', dot: 'bg-emerald-400' },
		{ value: 'revise', label: 'Revise', dot: 'bg-amber-400' },
		{ value: 'bad', label: 'Bad', dot: 'bg-rose-400' }
	];
	const tabCount = (v: StatusFilter) => (v === 'all' ? counts.total : counts[v]);

	const kindTabs: { value: AssetKind; label: string; icon: typeof Box }[] = [
		{ value: 'model', label: 'Models', icon: Box },
		{ value: 'audio', label: 'Audio', icon: Music },
		{ value: 'image', label: 'Images', icon: ImageIcon },
		{ value: 'video', label: 'Video', icon: Film },
		{ value: 'text', label: 'Text', icon: FileText },
		{ value: 'blend', label: 'Blend', icon: Box },
		{ value: 'other', label: 'Other', icon: File }
	];
	const presentKinds = $derived(kindTabs.filter((k) => kindCounts[k.value]));

	const reviewed = $derived(counts.total - counts.unreviewed);
	const pct = (n: number) => (counts.total ? (n / counts.total) * 100 : 0);

	const gridStyle = $derived(
		`grid-template-columns: repeat(auto-fill, minmax(min(${prefs.cardSize}px, calc(50% - 0.375rem)), 1fr))`
	);
</script>

<svelte:head>
	<title>{counts.unreviewed ? `(${counts.unreviewed}) ` : ''}{crumbs.at(-1)?.name} · The Slopping Block</title>
</svelte:head>

<svelte:window onpopstate={() => (pushedAsset = false)} />

{#snippet sidebar(inDrawer: boolean)}
	<div class="flex h-full flex-col">
		<button type="button" class="block shrink-0 px-3 pt-3 pb-1" title="All assets" onclick={() => selectDir('')}>
			<img src={logo} alt="The Slopping Block — Make no mistakes" class="h-auto w-full select-none" draggable="false" />
		</button>
		<div class="flex items-center justify-between px-4 pt-1 pb-1.5">
			<span class="text-[11px] font-medium tracking-wider text-zinc-500 uppercase">Folders</span>
			{#if inDrawer}
				<Dialog.Close class="grid size-8 place-items-center rounded-md text-zinc-400 hover:bg-zinc-800" aria-label="Close">
					<X class="size-4" />
				</Dialog.Close>
			{/if}
		</div>
		<nav class="min-h-0 flex-1 overflow-y-auto px-2 pb-4" aria-label="Folders">
			<FolderTree root={tree} selected={dir} onselect={selectDir} />
		</nav>
		<div class="border-t border-zinc-800 px-4 py-3 text-xs text-zinc-500">
			Drop files into <span class="font-mono text-zinc-400">{assets.rootName}/</span> and they show up here live.
		</div>
	</div>
{/snippet}

<div class="flex h-dvh overflow-hidden">
	<!-- Desktop sidebar -->
	<aside class="hidden w-72 shrink-0 border-r border-zinc-800 bg-zinc-900/40 lg:block">
		{@render sidebar(false)}
	</aside>

	<!-- Mobile drawer -->
	<Dialog.Root bind:open={drawerOpen}>
		<Dialog.Portal>
			<Dialog.Overlay class="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm lg:hidden" />
			<Dialog.Content
				class="fixed inset-y-0 left-0 z-50 w-[85vw] max-w-80 border-r border-zinc-800 bg-zinc-900 pt-[env(safe-area-inset-top)] shadow-2xl outline-none lg:hidden"
			>
				<Dialog.Title class="sr-only">Folders</Dialog.Title>
				{@render sidebar(true)}
			</Dialog.Content>
		</Dialog.Portal>
	</Dialog.Root>

	<div class="flex min-w-0 flex-1 flex-col">
		<!-- Header -->
		<header class="border-b border-zinc-800 bg-zinc-950/90 pt-[env(safe-area-inset-top)] backdrop-blur">
			<div class="flex h-14 items-center gap-2 px-3 md:px-5">
				<button
					type="button"
					class="grid size-10 shrink-0 place-items-center rounded-lg text-zinc-300 hover:bg-zinc-800 lg:hidden"
					aria-label="Folders"
					onclick={() => (drawerOpen = true)}
				>
					<Menu class="size-5" />
				</button>
				<img src={mark} alt="" class="-ml-1 size-8 shrink-0 select-none lg:hidden" draggable="false" />

				<nav class="scrollbar-none flex min-w-0 flex-1 items-center gap-1 overflow-x-auto text-sm whitespace-nowrap" aria-label="Breadcrumb">
					{#each crumbs as c, i (c.path)}
						{#if i > 0}<ChevronRight class="size-3.5 shrink-0 text-zinc-600" />{/if}
						<button
							type="button"
							class="rounded-md px-1.5 py-1 transition {i === crumbs.length - 1
								? 'font-semibold text-zinc-100'
								: 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'}"
							onclick={() => selectDir(c.path)}>{c.name}</button
						>
					{/each}
				</nav>

				<div
					class="flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs {assets.connected
						? 'border-zinc-800 text-zinc-400'
						: 'border-amber-500/40 text-amber-300'}"
					title={assets.connected ? `${assets.viewers} people viewing` : 'Reconnecting…'}
				>
					<span class="relative flex size-2">
						{#if assets.connected}
							<span class="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-50"></span>
						{/if}
						<span class="relative inline-flex size-2 rounded-full {assets.connected ? 'bg-emerald-400' : 'bg-amber-400'}"></span>
					</span>
					{#if assets.connected}
						<Users class="size-3.5" /><span class="tabular-nums">{assets.viewers}</span>
					{:else}
						Offline
					{/if}
				</div>
				<UserMenu bind:this={userMenu} />
			</div>

			{#if session.defaultPassword}
				<div class="mx-3 mb-2 flex items-center gap-3 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-sm text-amber-100 md:mx-5">
					<span class="flex-1">You're signed in with the default password. Anyone who knows it can get in.</span>
					<button
						type="button"
						class="shrink-0 rounded-md bg-amber-400 px-2.5 py-1 text-xs font-semibold text-amber-950 hover:bg-amber-300"
						onclick={() => userMenu?.openPasswordDialog()}>Change it</button
					>
				</div>
			{/if}

			<!-- Filters -->
			<div class="flex flex-col gap-2 px-3 pb-2.5 md:px-5 xl:flex-row xl:items-center">
				<ToggleGroup.Root
					type="single"
					bind:value={() => prefs.status, (v) => v && (prefs.status = v as StatusFilter)}
					class="scrollbar-none -mx-3 flex gap-1 overflow-x-auto px-3 md:mx-0 md:px-0"
					aria-label="Filter by review status"
				>
					{#each statusTabs as t (t.value)}
						<ToggleGroup.Item
							value={t.value}
							class="flex shrink-0 items-center gap-1.5 rounded-lg border border-transparent px-2.5 py-1.5 text-sm whitespace-nowrap text-zinc-400 transition hover:text-zinc-100 data-[state=on]:border-zinc-700 data-[state=on]:bg-zinc-800 data-[state=on]:text-zinc-50"
						>
							<span class="size-2 rounded-full {t.dot}"></span>
							{t.label}
							<span class="text-xs text-zinc-500 tabular-nums">{tabCount(t.value)}</span>
						</ToggleGroup.Item>
					{/each}
				</ToggleGroup.Root>

				<div class="flex items-center gap-2 xl:ml-auto">
					{#if presentKinds.length > 1}
						<ToggleGroup.Root
							type="single"
							bind:value={() => prefs.kind, (v) => (prefs.kind = (v || 'all') as typeof prefs.kind)}
							class="scrollbar-none flex min-w-0 gap-1 overflow-x-auto"
							aria-label="Filter by type"
						>
							{#each presentKinds as k (k.value)}
								<ToggleGroup.Item
									value={k.value}
									class="flex shrink-0 items-center gap-1.5 rounded-lg border border-zinc-800 px-2 py-1.5 text-xs text-zinc-400 transition hover:text-zinc-100 data-[state=on]:border-sky-500/50 data-[state=on]:bg-sky-500/15 data-[state=on]:text-sky-200"
									title="{k.label} ({kindCounts[k.value]})"
								>
									<k.icon class="size-3.5" />
									<span class="hidden sm:inline">{k.label}</span>
									<span class="text-zinc-500 tabular-nums">{kindCounts[k.value]}</span>
								</ToggleGroup.Item>
							{/each}
						</ToggleGroup.Root>
					{/if}

					<label class="relative ml-auto min-w-0 flex-1 xl:w-56 xl:flex-none">
						<Search class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-zinc-500" />
						<input
							type="search"
							bind:value={search}
							placeholder="Filter by name"
							class="h-9 w-full min-w-24 rounded-lg border border-zinc-800 bg-zinc-900 pr-2 pl-8 text-sm placeholder:text-zinc-600 focus:border-sky-500/60 focus:outline-none"
						/>
					</label>

					<Popover.Root>
						<Popover.Trigger
							class="grid size-9 shrink-0 place-items-center rounded-lg border border-zinc-800 text-zinc-300 hover:bg-zinc-800"
							aria-label="View options"
						>
							<SlidersHorizontal class="size-4" />
						</Popover.Trigger>
						<Popover.Portal>
							<Popover.Content
								sideOffset={8}
								align="end"
								class="z-30 w-72 rounded-xl border border-zinc-800 bg-zinc-900 p-4 text-sm shadow-2xl outline-none"
							>
								<div class="flex flex-col gap-4">
									<div>
										<div class="mb-2 flex justify-between text-xs text-zinc-400">
											<span>Card size</span><span class="tabular-nums">{prefs.cardSize}px</span>
										</div>
										<Slider.Root
											type="single"
											bind:value={prefs.cardSize}
											min={140}
											max={480}
											step={10}
											class="relative flex h-5 w-full touch-none items-center select-none"
										>
											<span class="relative h-1.5 w-full grow overflow-hidden rounded-full bg-zinc-700">
												<Slider.Range class="absolute h-full bg-sky-500" />
											</span>
											<Slider.Thumb index={0} class="block size-5 rounded-full border-2 border-sky-400 bg-zinc-100 shadow focus-visible:outline-none" />
										</Slider.Root>
									</div>

									<div>
										<div class="mb-2 text-xs text-zinc-400">Sort</div>
										<div class="grid grid-cols-3 overflow-hidden rounded-lg border border-zinc-700 text-xs">
											{#each [['name', 'Name'], ['newest', 'Newest'], ['oldest', 'Oldest']] as [v, label] (v)}
												<button
													type="button"
													class="py-1.5 transition {prefs.sort === v ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-100'}"
													onclick={() => (prefs.sort = v as SortMode)}>{label}</button
												>
											{/each}
										</div>
									</div>

									{#snippet toggle(label: string, hint: string, get: () => boolean, set: (v: boolean) => void)}
										<label class="flex items-center justify-between gap-3">
											<span>
												<span class="block text-zinc-200">{label}</span>
												<span class="block text-xs text-zinc-500">{hint}</span>
											</span>
											<Switch.Root
												bind:checked={get, set}
												class="relative inline-flex h-6 w-10 shrink-0 items-center rounded-full bg-zinc-700 transition data-[state=checked]:bg-sky-500"
											>
												<Switch.Thumb class="block size-5 translate-x-0.5 rounded-full bg-white shadow transition data-[state=checked]:translate-x-[1.125rem]" />
											</Switch.Root>
										</label>
									{/snippet}
									{@render toggle('Include subfolders', 'Show everything below this folder', () => prefs.recursive, (v) => (prefs.recursive = v))}
									{@render toggle('Latest versions only', 'Hide versions that have a newer one', () => prefs.latestOnly, (v) => (prefs.latestOnly = v))}
									{@render toggle('Spin models', 'Turntable on model cards', () => prefs.spin, (v) => (prefs.spin = v))}
									{@render toggle('Jump to next after rating', 'In the full-screen view', () => prefs.autoAdvance, (v) => (prefs.autoAdvance = v))}
								</div>
							</Popover.Content>
						</Popover.Portal>
					</Popover.Root>
				</div>
			</div>

			<!-- Review progress for this view -->
			<div class="flex h-1 w-full bg-zinc-900" title="{reviewed} of {counts.total} reviewed">
				<div class="bg-emerald-500 transition-all" style="width: {pct(counts.keep)}%"></div>
				<div class="bg-amber-400 transition-all" style="width: {pct(counts.revise)}%"></div>
				<div class="bg-rose-500 transition-all" style="width: {pct(counts.bad)}%"></div>
			</div>
		</header>

		<!-- Grid -->
		<main bind:this={main} class="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]">
			{#if !assets.loaded}
				<div class="grid h-64 place-items-center">
					<div class="size-8 animate-spin rounded-full border-2 border-zinc-700 border-t-zinc-300"></div>
				</div>
			{:else if visible.length === 0}
				<div class="mx-auto flex max-w-sm flex-col items-center gap-3 px-6 py-24 text-center text-zinc-400">
					<FolderInput class="size-10 text-zinc-600" />
					{#if !session.hasAccess}
						<p class="text-zinc-200">You don't have access to any folders yet</p>
						<p class="text-sm">Ask an admin to share a folder with <span class="font-mono text-zinc-300">{session.user?.username}</span>.</p>
					{:else if counts.total === 0 && !query}
						<p class="text-zinc-200">Nothing here yet</p>
						<p class="text-sm">
							Put files in <span class="font-mono text-zinc-300">{assets.rootName}/{dir}</span> — they'll appear here as soon as
							they're written.
						</p>
					{:else}
						<p class="text-zinc-200">No matches</p>
						<p class="text-sm">Nothing in this view matches the current filters.</p>
						<button
							type="button"
							class="rounded-lg border border-zinc-700 px-3 py-1.5 text-sm hover:bg-zinc-800"
							onclick={() => {
								prefs.status = 'all';
								prefs.kind = 'all';
								search = '';
							}}>Clear filters</button
						>
					{/if}
				</div>
			{:else}
				<div class="flex flex-col gap-6 p-3 md:p-5">
					{#each groups as g (g.dir ?? '*')}
						<section>
							{#if g.dir !== null && (groups.length > 1 || g.dir !== dir)}
								<button
									type="button"
									class="group mb-2.5 flex items-center gap-2 text-left text-sm"
									onclick={() => selectDir(g.dir!)}
								>
									<span class="font-medium text-zinc-300 group-hover:text-white">
										{g.dir === '' ? assets.rootName : g.dir.startsWith(dir + '/') && dir ? g.dir.slice(dir.length + 1) : g.dir}
									</span>
									<span class="text-xs text-zinc-500 tabular-nums">{g.files.length}</span>
									<ChevronRight class="size-3.5 text-zinc-600 transition group-hover:translate-x-0.5 group-hover:text-zinc-300" />
								</button>
							{/if}
							<div class="grid gap-3" style={gridStyle}>
								{#each g.files as f (f.path)}
									<div class={assets.arrived.has(f.path) ? 'new-arrival' : ''}>
										<AssetCard
											file={f}
											showDir={g.dir === null && prefs.recursive}
											version={parseVersion(f.name).version}
											versionCount={familyOf(f).length}
											onopen={openAsset}
											onrevise={reviseAsset}
										/>
									</div>
								{/each}
							</div>
						</section>
					{/each}
				</div>
			{/if}
		</main>
	</div>
</div>

<AssetDetail
	file={openFile}
	versions={openVersions}
	{reviseSignal}
	{position}
	prev={prevPath}
	next={nextPath}
	onnavigate={(p) => setParams({ asset: p }, true)}
	onclose={closeAsset}
/>
