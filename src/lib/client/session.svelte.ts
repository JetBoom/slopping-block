// Who is signed in, and what they may do.
import { canEdit, canView, hasAnyAccess, type PublicUser } from '#lib/permissions.ts';

class Session {
	user = $state<PublicUser | null>(null);
	status = $state<'loading' | 'in' | 'out'>('loading');
	/** Signed in with the stock "admin" password: nag until it's changed. */
	defaultPassword = $state(false);

	/** Ask the server who we are. Network errors leave the current state alone. */
	async check() {
		try {
			const res = await fetch('/api/auth/me', { cache: 'no-store' });
			if (res.ok) {
				const body = await res.json();
				this.user = body.user;
				this.defaultPassword = !!body.defaultPassword;
				this.status = 'in';
			} else if (res.status === 401) {
				this.signedOut();
			}
		} catch {
			if (this.status === 'loading') this.status = 'out';
		}
	}

	async login(username: string, password: string): Promise<string | null> {
		const res = await fetch('/api/auth/login', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ username, password })
		}).catch(() => null);
		if (!res) return "Can't reach the server";
		if (!res.ok) return res.status === 401 ? 'Incorrect password' : `Sign-in failed (${res.status})`;
		const body = await res.json();
		this.user = body.user;
		this.defaultPassword = !!body.defaultPassword;
		this.status = 'in';
		return null;
	}

	async logout() {
		await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
		this.signedOut();
	}

	signedOut() {
		this.user = null;
		this.defaultPassword = false;
		this.status = 'out';
	}

	async changePassword(current: string, next: string): Promise<string | null> {
		const res = await fetch('/api/auth/password', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ current, next })
		}).catch(() => null);
		if (!res) return "Can't reach the server";
		if (!res.ok) return (await res.json().catch(() => null))?.message ?? 'Could not change the password';
		this.user = (await res.json()).user;
		this.defaultPassword = false;
		return null;
	}

	canView(dir: string) {
		return canView(this.user, dir);
	}
	canEdit(dir: string) {
		return canEdit(this.user, dir);
	}
	get hasAccess() {
		return hasAnyAccess(this.user);
	}
}

export const session = new Session();
