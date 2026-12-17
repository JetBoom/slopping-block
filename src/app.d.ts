// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
import type { UserRecord } from '#lib/server/auth.ts';

declare global {
	namespace App {
		// interface Error {}
		interface Locals {
			/** The signed-in user, or null. Set by hooks.server.ts. */
			user: UserRecord | null;
		}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
