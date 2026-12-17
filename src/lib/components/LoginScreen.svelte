<script lang="ts">
	import logo from '#lib/assets/logo.svg';
	import { session } from '#lib/client/session.svelte.ts';

	let username = $state('');
	let password = $state('');
	let error = $state('');
	let busy = $state(false);
	let shake = $state(0);

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		if (busy) return;
		busy = true;
		error = '';
		const err = await session.login(username.trim(), password);
		busy = false;
		if (err) {
			error = err;
			password = '';
			shake++;
		}
	}
</script>

<main class="grid min-h-dvh place-items-center px-5 py-10">
	<form class="flex w-full max-w-xs flex-col gap-3" onsubmit={submit}>
		<img src={logo} alt="The Slopping Block — Make no mistakes" class="mb-3 w-full select-none" draggable="false" />

		<label class="sr-only" for="login-user">Username</label>
		<input
			id="login-user"
			bind:value={username}
			autocomplete="username"
			autocapitalize="none"
			spellcheck="false"
			placeholder="Username"
			required
			class="h-11 rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-base placeholder:text-zinc-500 focus:border-sky-500 focus:outline-none"
		/>
		<label class="sr-only" for="login-pass">Password</label>
		<input
			id="login-pass"
			type="password"
			bind:value={password}
			autocomplete="current-password"
			placeholder="Password"
			required
			class="h-11 rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-base placeholder:text-zinc-500 focus:border-sky-500 focus:outline-none"
		/>
		{#key shake}
			<p class="min-h-5 text-center text-sm text-rose-400 {shake ? 'animate-[shake_0.3s]' : ''}" role="alert">{error}</p>
		{/key}
		<button
			type="submit"
			disabled={busy}
			class="h-11 rounded-lg bg-sky-500 font-semibold text-sky-950 transition hover:bg-sky-400 disabled:opacity-60"
		>
			{busy ? '…' : 'OK'}
		</button>
	</form>
</main>
