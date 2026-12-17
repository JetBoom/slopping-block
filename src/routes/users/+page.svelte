<script lang="ts">
	import { onMount } from 'svelte';
	import { Switch } from 'bits-ui';
	import {
		ArrowLeft,
		Plus,
		Shield,
		Pencil,
		Eye,
		Folder,
		FolderRoot,
		Trash2,
		LogOut,
		KeyRound,
		Copy,
		Check,
		ChevronLeft
	} from '@lucide/svelte';
	import { assets } from '#lib/client/assets.svelte.ts';
	import { session } from '#lib/client/session.svelte.ts';
	import { buildTree, type TreeNode } from '#lib/client/tree.ts';
	import { folderAccess, nearestGrant, type Access, type PublicUser } from '#lib/permissions.ts';
	import UserMenu from '#lib/components/UserMenu.svelte';

	interface Draft {
		id: string | null;
		username: string;
		password: string;
		admin: boolean;
		editAll: boolean;
		viewAll: boolean;
		folders: Record<string, Access>;
	}

	let users = $state<PublicUser[]>([]);
	let loading = $state(true);
	let draft = $state<Draft | null>(null);
	let saving = $state(false);
	let message = $state<{ kind: 'ok' | 'err'; text: string } | null>(null);
	let token = $state<{ token: string; expires: string } | null>(null);
	let copied = $state('');

	onMount(() => {
		assets.start(); // for the folder list
		void loadUsers();
	});

	async function loadUsers() {
		const res = await fetch('/api/users', { cache: 'no-store' });
		if (res.ok) users = (await res.json()).users;
		loading = false;
	}

	function select(u: PublicUser | null) {
		message = null;
		token = null;
		draft = u
			? { id: u.id, username: u.username, password: '', admin: u.admin, editAll: u.editAll, viewAll: u.viewAll, folders: { ...u.folders } }
			: { id: null, username: '', password: '', admin: false, editAll: false, viewAll: false, folders: {} };
	}

	async function call(method: string, url: string, body?: object) {
		const res = await fetch(url, {
			method,
			headers: { 'content-type': 'application/json' },
			body: body ? JSON.stringify(body) : undefined
		});
		const data = await res.json().catch(() => ({}));
		if (!res.ok) throw new Error(data?.message ?? res.statusText);
		return data;
	}

	async function save(e: SubmitEvent) {
		e.preventDefault();
		if (!draft) return;
		saving = true;
		message = null;
		try {
			const body = {
				username: draft.username,
				admin: draft.admin,
				editAll: draft.editAll,
				viewAll: draft.viewAll,
				folders: draft.folders,
				...(draft.password ? { password: draft.password } : {})
			};
			const { user } = draft.id ? await call('PATCH', `/api/users/${draft.id}`, body) : await call('POST', '/api/users', body);
			await loadUsers();
			if (user.id === session.user?.id) await session.check();
			select(user);
			message = { kind: 'ok', text: draft?.id ? 'Saved.' : 'User created.' };
		} catch (err) {
			message = { kind: 'err', text: (err as Error).message };
		}
		saving = false;
	}

	async function remove() {
		if (!draft?.id || !confirm(`Delete ${draft.username}? They'll be signed out right away.`)) return;
		try {
			await call('DELETE', `/api/users/${draft.id}`);
			draft = null;
			await loadUsers();
		} catch (err) {
			message = { kind: 'err', text: (err as Error).message };
		}
	}

	async function revoke() {
		if (!draft?.id || !confirm(`Sign ${draft.username} out on every device and cancel their API tokens?`)) return;
		try {
			await call('POST', `/api/users/${draft.id}/revoke`);
			message = { kind: 'ok', text: `${draft.username} was signed out everywhere.` };
			if (draft.id === session.user?.id) await session.check();
		} catch (err) {
			message = { kind: 'err', text: (err as Error).message };
		}
	}

	async function makeToken() {
		if (!draft?.id) return;
		try {
			token = await call('POST', `/api/users/${draft.id}/token`);
		} catch (err) {
			message = { kind: 'err', text: (err as Error).message };
		}
	}

	/** Clipboard API needs https; fall back to a hidden textarea on plain http. */
	async function copy(text: string, key: string) {
		try {
			await navigator.clipboard.writeText(text);
		} catch {
			const ta = document.createElement('textarea');
			ta.value = text;
			ta.style.position = 'fixed';
			ta.style.opacity = '0';
			document.body.append(ta);
			ta.select();
			document.execCommand('copy');
			ta.remove();
		}
		copied = key;
		setTimeout(() => copied === key && (copied = ''), 1500);
	}

	// Folder rows, depth-first.
	const rows = $derived.by(() => {
		const out: TreeNode[] = [];
		const walk = (n: TreeNode) => {
			out.push(n);
			n.children.forEach(walk);
		};
		walk(buildTree(assets.rootName, assets.dirs, []));
		return out;
	});
	const missing = $derived(draft ? Object.keys(draft.folders).filter((k) => k !== '' && !assets.dirs.has(k)) : []);

	function setRule(dir: string, v: string) {
		if (!draft) return;
		const next = { ...draft.folders };
		if (v === 'inherit') delete next[dir];
		else next[dir] = v as Access;
		draft.folders = next;
	}

	const accessStyle: Record<Access, string> = {
		none: 'bg-zinc-800 text-zinc-500',
		view: 'bg-sky-500/15 text-sky-300',
		edit: 'bg-emerald-500/15 text-emerald-300'
	};
	const summary = (u: PublicUser) => {
		if (u.admin) return 'Admin';
		if (u.editAll) return 'Edits everything';
		if (u.viewAll) return 'Views everything';
		const n = Object.values(u.folders).filter((a) => a !== 'none').length;
		return n ? `${n} folder${n === 1 ? '' : 's'}` : 'No access';
	};
	const origin = typeof location !== 'undefined' ? location.origin : '';
</script>

<svelte:head><title>Users · The Slopping Block</title></svelte:head>

{#if !session.user?.admin}
	<main class="grid h-dvh place-items-center p-6 text-center text-zinc-400">
		<div>
			<p class="mb-3">Only admins can manage users.</p>
			<a href="/" class="text-sky-400 hover:underline">Back to assets</a>
		</div>
	</main>
{:else}
	<div class="flex h-dvh flex-col">
		<header class="flex h-14 shrink-0 items-center gap-2 border-b border-zinc-800 px-3 pt-[env(safe-area-inset-top)] md:px-5">
			<a href="/" class="grid size-10 place-items-center rounded-lg text-zinc-300 hover:bg-zinc-800" aria-label="Back to assets">
				<ArrowLeft class="size-5" />
			</a>
			<h1 class="flex-1 text-base font-semibold">Users & permissions</h1>
			<UserMenu />
		</header>

		<div class="flex min-h-0 flex-1">
			<!-- List -->
			<aside class="w-full shrink-0 overflow-y-auto border-zinc-800 md:w-72 md:border-r {draft ? 'hidden md:block' : ''}">
				<div class="p-3">
					<button
						type="button"
						class="flex w-full items-center justify-center gap-2 rounded-lg bg-sky-500 py-2 text-sm font-semibold text-sky-950 hover:bg-sky-400"
						onclick={() => select(null)}
					>
						<Plus class="size-4" /> New user
					</button>
				</div>
				{#if loading}
					<p class="px-4 text-sm text-zinc-500">Loading…</p>
				{/if}
				<ul class="flex flex-col px-2 pb-4">
					{#each users as u (u.id)}
						<li>
							<button
								type="button"
								class="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition {draft?.id === u.id
									? 'bg-sky-500/15'
									: 'hover:bg-zinc-800/70'}"
								onclick={() => select(u)}
							>
								<span class="grid size-8 shrink-0 place-items-center rounded-full bg-zinc-800 text-sm font-semibold uppercase">{u.username[0]}</span>
								<span class="min-w-0 flex-1">
									<span class="block truncate text-sm font-medium text-zinc-100">
										{u.username}{#if u.id === session.user?.id}<span class="text-zinc-500"> (you)</span>{/if}
									</span>
									<span class="flex items-center gap-1 text-xs text-zinc-500">
										{#if u.admin}<Shield class="size-3" />{:else if u.editAll}<Pencil class="size-3" />{:else if u.viewAll}<Eye class="size-3" />{:else}<Folder class="size-3" />{/if}
										{summary(u)}
									</span>
								</span>
							</button>
						</li>
					{/each}
				</ul>
			</aside>

			<!-- Editor -->
			<main class="min-w-0 flex-1 overflow-y-auto {draft ? '' : 'hidden md:block'}">
				{#if !draft}
					<div class="grid h-full place-items-center p-6 text-sm text-zinc-500">Pick a user, or create one.</div>
				{:else}
					<form class="mx-auto flex max-w-2xl flex-col gap-6 p-4 pb-16 md:p-6" onsubmit={save}>
						<button type="button" class="-mb-2 flex items-center gap-1 self-start text-sm text-zinc-400 md:hidden" onclick={() => (draft = null)}>
							<ChevronLeft class="size-4" /> All users
						</button>
						<h2 class="text-lg font-semibold">{draft.id ? `Edit ${draft.username}` : 'New user'}</h2>

						<section class="grid gap-3 sm:grid-cols-2">
							<label class="flex flex-col gap-1.5 text-sm">
								<span class="text-zinc-400">Username</span>
								<input
									bind:value={draft.username}
									required
									autocomplete="off"
									autocapitalize="none"
									spellcheck="false"
									class="h-10 rounded-lg border border-zinc-700 bg-zinc-900 px-3 focus:border-sky-500 focus:outline-none"
								/>
							</label>
							<label class="flex flex-col gap-1.5 text-sm">
								<span class="text-zinc-400">{draft.id ? 'New password' : 'Password'}</span>
								<input
									type="password"
									bind:value={draft.password}
									required={!draft.id}
									minlength="4"
									autocomplete="new-password"
									placeholder={draft.id ? 'Leave empty to keep it' : ''}
									class="h-10 rounded-lg border border-zinc-700 bg-zinc-900 px-3 placeholder:text-zinc-600 focus:border-sky-500 focus:outline-none"
								/>
							</label>
						</section>

						<section class="flex flex-col gap-1">
							<h3 class="mb-1 text-xs font-medium tracking-wider text-zinc-500 uppercase">Everywhere</h3>
							{#snippet role(label: string, hint: string, get: () => boolean, set: (v: boolean) => void, Icon: typeof Shield)}
								<label class="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-zinc-900">
									<Icon class="size-4 shrink-0 text-zinc-400" />
									<span class="flex-1">
										<span class="block text-sm text-zinc-100">{label}</span>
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
							{@render role('Admin', 'Manage users and permissions. Sees and edits everything.', () => draft!.admin, (v) => (draft!.admin = v), Shield)}
							{@render role('Edit all', 'Review (keep / revise / bad, comment) in every folder.', () => draft!.editAll, (v) => (draft!.editAll = v), Pencil)}
							{@render role('View all', 'See every folder, without changing anything.', () => draft!.viewAll, (v) => (draft!.viewAll = v), Eye)}
						</section>

						<section>
							<h3 class="mb-1 text-xs font-medium tracking-wider text-zinc-500 uppercase">Folders</h3>
							<p class="mb-3 text-xs text-zinc-500">
								A folder without its own setting uses its parent's. No setting anywhere above it means no access. The
								"Everywhere" switches above apply on top.
							</p>
							<div class="overflow-hidden rounded-xl border border-zinc-800">
								{#each rows as n (n.path)}
									{@const own = draft.folders[n.path]}
									{@const eff = folderAccess(draft, n.path)}
									{@const near = nearestGrant(draft, n.path)}
									<div class="flex items-center gap-2 border-b border-zinc-800/70 px-3 py-1.5 last:border-b-0 {own ? 'bg-zinc-900/70' : ''}">
										<span class="flex min-w-0 flex-1 items-center gap-2 text-sm" style="padding-left: {n.depth * 14}px">
											{#if n.path === ''}<FolderRoot class="size-4 shrink-0 text-sky-400" />{:else}<Folder class="size-4 shrink-0 text-zinc-500" />{/if}
											<span class="truncate {own ? 'font-medium text-zinc-100' : 'text-zinc-300'}">{n.path === '' ? `${n.name} (everything)` : n.name}</span>
										</span>
										<span
											class="hidden shrink-0 rounded px-1.5 py-0.5 text-[11px] sm:inline {accessStyle[eff]}"
											title={own ? 'Set here' : near ? `From ${near.from || 'the root'}` : draft.admin || draft.editAll || draft.viewAll ? 'From "Everywhere"' : 'Nothing set'}
										>
											{eff === 'none' ? 'No access' : eff === 'view' ? 'Can view' : 'Can edit'}{#if !own && eff !== 'none'}&nbsp;·
												inherited{/if}
										</span>
										<select
											value={own ?? 'inherit'}
											onchange={(e) => setRule(n.path, e.currentTarget.value)}
											class="h-8 shrink-0 rounded-md border border-zinc-700 bg-zinc-900 px-1.5 text-xs text-zinc-200 focus:border-sky-500 focus:outline-none"
											aria-label="Access to {n.path || 'everything'}"
										>
											<option value="inherit">{n.path === '' ? 'Not set' : 'Inherit'}</option>
											<option value="none">None</option>
											<option value="view">View</option>
											<option value="edit">Edit</option>
										</select>
									</div>
								{/each}
							</div>
							{#if missing.length}
								<div class="mt-3 rounded-lg border border-zinc-800 p-3 text-xs text-zinc-400">
									Settings for folders that don't exist (any more):
									{#each missing as m (m)}
										<span class="mt-1.5 flex items-center gap-2">
											<span class="font-mono text-zinc-300">{m}</span>
											<span class="rounded px-1.5 {accessStyle[draft.folders[m]]}">{draft.folders[m]}</span>
											<button type="button" class="text-rose-400 hover:underline" onclick={() => setRule(m, 'inherit')}>remove</button>
										</span>
									{/each}
								</div>
							{/if}
						</section>

						{#if message}
							<p class="text-sm {message.kind === 'ok' ? 'text-emerald-400' : 'text-rose-400'}">{message.text}</p>
						{/if}

						<div class="flex flex-wrap items-center gap-2">
							<button type="submit" disabled={saving} class="h-10 rounded-lg bg-sky-500 px-5 text-sm font-semibold text-sky-950 hover:bg-sky-400 disabled:opacity-60">
								{draft.id ? 'Save' : 'Create user'}
							</button>
							<button type="button" class="h-10 rounded-lg px-3 text-sm text-zinc-300 hover:bg-zinc-800" onclick={() => (draft = null)}>Cancel</button>
							{#if draft.id && draft.id !== session.user?.id}
								<button type="button" class="ml-auto flex h-10 items-center gap-1.5 rounded-lg px-3 text-sm text-rose-300 hover:bg-rose-500/10" onclick={remove}>
									<Trash2 class="size-4" /> Delete
								</button>
							{/if}
						</div>

						{#if draft.id}
							<section class="flex flex-col gap-3 rounded-xl border border-zinc-800 p-4">
								<h3 class="text-sm font-medium">Agents & sessions</h3>
								<p class="text-xs text-zinc-500">
									An API token lets an agent act as {draft.username}, with the same permissions, for a year. Changing the
									password or signing out everywhere cancels it.
								</p>
								<div class="flex flex-wrap gap-2">
									<button type="button" class="flex h-9 items-center gap-1.5 rounded-lg border border-zinc-700 px-3 text-sm hover:bg-zinc-800" onclick={makeToken}>
										<KeyRound class="size-4" /> Create API token
									</button>
									<button type="button" class="flex h-9 items-center gap-1.5 rounded-lg border border-zinc-700 px-3 text-sm hover:bg-zinc-800" onclick={revoke}>
										<LogOut class="size-4" /> Sign out everywhere
									</button>
								</div>
								{#if token}
									{@const cmd = `claude mcp add --transport http slopping-block ${origin}/mcp --header "Authorization: Bearer ${token.token}"`}
									<div class="flex flex-col gap-2 text-xs">
										<span class="text-amber-200">Copy it now: it isn't shown again. Expires {new Date(token.expires).toLocaleDateString()}.</span>
										{#each [['token', 'Token', token.token], ['mcp', 'Claude Code (MCP)', cmd]] as [key, label, value] (key)}
											<div>
												<div class="mb-1 flex items-center justify-between text-zinc-400">
													{label}
													<button type="button" class="flex items-center gap-1 text-sky-300 hover:underline" onclick={() => copy(value, key)}>
														{#if copied === key}<Check class="size-3.5" /> Copied{:else}<Copy class="size-3.5" /> Copy{/if}
													</button>
												</div>
												<code class="block rounded-lg bg-zinc-900 p-2.5 font-mono text-[11px] break-all text-zinc-300">{value}</code>
											</div>
										{/each}
									</div>
								{/if}
							</section>
						{/if}
					</form>
				{/if}
			</main>
		</div>
	</div>
{/if}
