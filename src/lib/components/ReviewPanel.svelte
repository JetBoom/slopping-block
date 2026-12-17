<script lang="ts">
	import { Bot, CornerDownRight, GitBranch, Send, Trash2, X } from '@lucide/svelte';
	import type { FileEntry } from '#lib/types.ts';
	import { activeClaim, parseVersion } from '#lib/types.ts';
	import { assets } from '#lib/client/assets.svelte.ts';
	import { timeAgo } from '#lib/client/tree.ts';
	import { now } from '#lib/client/clock.svelte.ts';

	let {
		file,
		versions,
		onnavigate,
		focusSignal = 0
	}: {
		file: FileEntry;
		/** Every version of this asset (including it), oldest first. */
		versions: FileEntry[];
		onnavigate: (path: string) => void;
		/** Bump to focus the comment box. */
		focusSignal?: number;
	} = $props();

	let text = $state('');
	let sending = $state(false);
	let box = $state<HTMLTextAreaElement>();
	let name = $state(typeof localStorage !== 'undefined' ? (localStorage.getItem('aal:name') ?? '') : '');

	$effect(() => {
		if (focusSignal) box?.focus();
	});
	$effect(() => {
		localStorage.setItem('aal:name', name.trim());
	});

	const claim = $derived(activeClaim(file, now.value));
	const sibling = (n: string | null) => (n ? (versions.find((v) => v.name === n) ?? null) : null);
	const revisionOf = $derived(sibling(file.revisionOf));
	const revisedAs = $derived(sibling(file.revisedAs));

	async function submit() {
		if (!text.trim() || sending) return;
		sending = true;
		const ok = await assets.addComment(file.path, text);
		sending = false;
		if (ok) text = '';
	}

	const dot = (s: FileEntry['status']) =>
		s === 'keep' ? 'bg-emerald-400' : s === 'revise' ? 'bg-amber-400' : s === 'bad' ? 'bg-rose-400' : 'bg-zinc-500';
	const until = (ms: number) => {
		const m = Math.max(0, Math.round((ms - now.value) / 60000));
		return m < 60 ? `${m}m` : `${Math.round(m / 60)}h`;
	};
</script>

<div class="flex flex-col gap-4 p-4">
	{#if versions.length > 1}
		<section>
			<h3 class="mb-2 flex items-center gap-1.5 text-xs font-medium tracking-wide text-zinc-500 uppercase">
				<GitBranch class="size-3.5" /> Versions
			</h3>
			<div class="flex flex-wrap gap-1.5">
				{#each versions as v (v.path)}
					{@const vn = parseVersion(v.name).version}
					<button
						type="button"
						class="flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition {v.path === file.path
							? 'border-sky-500/60 bg-sky-500/15 text-sky-100'
							: 'border-zinc-700 text-zinc-300 hover:bg-zinc-800'}"
						title={v.name}
						onclick={() => onnavigate(v.path)}
					>
						<span class="size-2 rounded-full {dot(v.status)}"></span>
						v{vn}
						{#if activeClaim(v, now.value)}<Bot class="size-3.5 text-violet-300" />{/if}
					</button>
				{/each}
			</div>
		</section>
	{/if}

	{#if revisionOf || file.revisionOf}
		<button
			type="button"
			class="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-left text-xs text-zinc-400 hover:bg-zinc-800 disabled:hover:bg-zinc-900"
			disabled={!revisionOf}
			onclick={() => revisionOf && onnavigate(revisionOf.path)}
		>
			<CornerDownRight class="size-4 shrink-0 text-zinc-500" />
			<span>Revision of <span class="font-medium text-zinc-200">{file.revisionOf}</span>{#if revisionOf?.comments.length}&nbsp;— see its comments{/if}</span>
		</button>
	{/if}

	{#if file.revisedAs}
		<button
			type="button"
			class="flex items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-left text-xs text-sky-200 hover:bg-sky-500/15"
			onclick={() => revisedAs && onnavigate(revisedAs.path)}
		>
			<GitBranch class="size-4 shrink-0" />
			<span>Revised as <span class="font-semibold">{file.revisedAs}</span>{#if revisedAs}&nbsp;— open it{:else}&nbsp;(not indexed yet){/if}</span>
		</button>
	{/if}

	{#if claim}
		<div class="flex items-start gap-2.5 rounded-lg border border-violet-500/40 bg-violet-500/10 px-3 py-2.5 text-xs text-violet-100">
			<Bot class="mt-0.5 size-4 shrink-0 animate-pulse text-violet-300" />
			<div class="min-w-0 flex-1">
				<div><span class="font-semibold">{claim.by}</span> is making the next version</div>
				<div class="text-violet-300/70">started {timeAgo(claim.at)} · claim expires in {until(claim.expiresAt)}</div>
			</div>
			<button
				type="button"
				class="grid size-6 shrink-0 place-items-center rounded text-violet-300/70 hover:bg-violet-500/20 hover:text-white"
				title="Release the claim so another agent can pick this up"
				aria-label="Release claim"
				onclick={() => assets.releaseClaim(file.path)}
			>
				<X class="size-3.5" />
			</button>
		</div>
	{:else if file.status === 'revise' && !file.revisedAs}
		<div class="rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-100">
			Waiting for an agent to pick this up.
		</div>
	{/if}

	<section class="flex flex-col gap-2">
		<h3 class="text-xs font-medium tracking-wide text-zinc-500 uppercase">
			Comments {#if file.comments.length}<span class="text-zinc-600">· {file.comments.length}</span>{/if}
		</h3>
		{#each file.comments as c (c.at)}
			<div class="group rounded-lg bg-zinc-900 px-3 py-2">
				<div class="mb-1 flex items-center gap-2 text-[11px] text-zinc-500">
					<span class="font-medium text-zinc-400">{c.by ?? 'Reviewer'}</span>
					<span>{timeAgo(c.at)}</span>
					<button
						type="button"
						class="ml-auto grid size-6 place-items-center rounded text-zinc-600 hover:bg-zinc-800 hover:text-rose-300 md:opacity-0 md:group-hover:opacity-100"
						aria-label="Delete comment"
						onclick={() => confirm('Delete this comment?') && assets.deleteComment(file.path, c.at)}
					>
						<Trash2 class="size-3.5" />
					</button>
				</div>
				<p class="text-sm whitespace-pre-wrap text-zinc-200">{c.text}</p>
			</div>
		{:else}
			<p class="text-xs text-zinc-600">No comments. Describe what to change and it goes to the revision queue for an agent to pick up.</p>
		{/each}

		<form
			class="flex flex-col gap-2"
			onsubmit={(e) => {
				e.preventDefault();
				void submit();
			}}
		>
			<textarea
				bind:this={box}
				bind:value={text}
				rows="3"
				placeholder={file.revisedAs ? 'Comment to request another revision of this version…' : 'What should change? (marks it "needs revision")'}
				class="w-full resize-y rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm placeholder:text-zinc-600 focus:border-amber-400/60 focus:outline-none"
				onkeydown={(e) => {
					if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
						e.preventDefault();
						void submit();
					}
					if (e.key === 'Escape') {
						(e.currentTarget as HTMLTextAreaElement).blur();
						e.stopPropagation();
					}
				}}
			></textarea>
			<div class="flex items-center gap-2">
				<input
					bind:value={name}
					placeholder="Your name (optional)"
					class="h-9 min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-3 text-xs placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none"
				/>
				<button
					type="submit"
					disabled={!text.trim() || sending}
					class="flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-amber-400 px-3 text-sm font-medium text-amber-950 transition hover:bg-amber-300 disabled:opacity-40"
				>
					<Send class="size-4" /> Request revision
				</button>
			</div>
		</form>
	</section>
</div>
