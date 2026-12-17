<script lang="ts">
	import { DropdownMenu, Dialog } from 'bits-ui';
	import { Users, KeyRound, LogOut, Shield, Eye, Pencil } from '@lucide/svelte';
	import { goto } from '$app/navigation';
	import { session } from '#lib/client/session.svelte.ts';

	let pwOpen = $state(false);
	let current = $state('');
	let next = $state('');
	let confirm = $state('');
	let pwError = $state('');
	let pwDone = $state(false);
	let busy = $state(false);

	export function openPasswordDialog() {
		current = next = confirm = pwError = '';
		pwDone = false;
		pwOpen = true;
	}

	async function changePassword(e: SubmitEvent) {
		e.preventDefault();
		if (next !== confirm) {
			pwError = "The new passwords don't match";
			return;
		}
		busy = true;
		pwError = (await session.changePassword(current, next)) ?? '';
		busy = false;
		if (!pwError) {
			pwDone = true;
			setTimeout(() => (pwOpen = false), 900);
		}
	}

	const u = $derived(session.user);
	const role = $derived(u?.admin ? 'Admin' : u?.editAll ? 'Can edit everything' : u?.viewAll ? 'Can view everything' : 'Folder access');
</script>

{#if u}
	<DropdownMenu.Root>
		<DropdownMenu.Trigger
			class="grid size-9 shrink-0 place-items-center rounded-full bg-zinc-800 text-sm font-semibold text-zinc-200 uppercase ring-1 ring-zinc-700 hover:bg-zinc-700"
			aria-label="Account"
		>
			{u.username.slice(0, 1)}
		</DropdownMenu.Trigger>
		<DropdownMenu.Portal>
			<DropdownMenu.Content
				align="end"
				sideOffset={8}
				class="z-40 w-60 rounded-xl border border-zinc-800 bg-zinc-900 p-1.5 text-sm shadow-2xl outline-none"
			>
				<div class="px-2.5 py-2">
					<div class="font-semibold text-zinc-100">{u.username}</div>
					<div class="flex items-center gap-1.5 text-xs text-zinc-500">
						{#if u.admin}<Shield class="size-3" />{:else if u.editAll}<Pencil class="size-3" />{:else}<Eye class="size-3" />{/if}
						{role}
					</div>
				</div>
				<DropdownMenu.Separator class="my-1 h-px bg-zinc-800" />
				{#if u.admin}
					<DropdownMenu.Item
						class="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-zinc-200 outline-none data-highlighted:bg-zinc-800"
						onSelect={() => goto('/users')}
					>
						<Users class="size-4 text-zinc-400" /> Users & permissions
					</DropdownMenu.Item>
				{/if}
				<DropdownMenu.Item
					class="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-zinc-200 outline-none data-highlighted:bg-zinc-800"
					onSelect={openPasswordDialog}
				>
					<KeyRound class="size-4 text-zinc-400" /> Change password
				</DropdownMenu.Item>
				<DropdownMenu.Item
					class="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-zinc-200 outline-none data-highlighted:bg-zinc-800"
					onSelect={() => session.logout()}
				>
					<LogOut class="size-4 text-zinc-400" /> Sign out
				</DropdownMenu.Item>
			</DropdownMenu.Content>
		</DropdownMenu.Portal>
	</DropdownMenu.Root>

	<Dialog.Root bind:open={pwOpen}>
		<Dialog.Portal>
			<Dialog.Overlay class="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm" />
			<Dialog.Content
				class="fixed top-1/2 left-1/2 z-50 w-[calc(100vw-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-zinc-800 bg-zinc-900 p-5 shadow-2xl outline-none"
			>
				<Dialog.Title class="mb-4 text-base font-semibold">Change your password</Dialog.Title>
				<form class="flex flex-col gap-3" onsubmit={changePassword}>
					<input type="text" autocomplete="username" value={u.username} class="hidden" readonly />
					<input
						type="password"
						bind:value={current}
						autocomplete="current-password"
						placeholder="Current password"
						required
						class="h-10 rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-sm focus:border-sky-500 focus:outline-none"
					/>
					<input
						type="password"
						bind:value={next}
						autocomplete="new-password"
						placeholder="New password"
						required
						minlength="4"
						class="h-10 rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-sm focus:border-sky-500 focus:outline-none"
					/>
					<input
						type="password"
						bind:value={confirm}
						autocomplete="new-password"
						placeholder="New password again"
						required
						class="h-10 rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-sm focus:border-sky-500 focus:outline-none"
					/>
					{#if pwError}<p class="text-sm text-rose-400">{pwError}</p>{/if}
					{#if pwDone}<p class="text-sm text-emerald-400">Password changed. Your other sessions were signed out.</p>{/if}
					<div class="mt-1 flex justify-end gap-2">
						<Dialog.Close class="h-9 rounded-lg px-3 text-sm text-zinc-300 hover:bg-zinc-800">Cancel</Dialog.Close>
						<button type="submit" disabled={busy} class="h-9 rounded-lg bg-sky-500 px-4 text-sm font-semibold text-sky-950 hover:bg-sky-400 disabled:opacity-60">
							Change
						</button>
					</div>
				</form>
			</Dialog.Content>
		</Dialog.Portal>
	</Dialog.Root>
{/if}
