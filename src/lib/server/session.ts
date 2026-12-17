import { error, type Cookies } from '@sveltejs/kit';
import { AuthError, getAuth, SESSION_COOKIE, type UserRecord } from './auth.ts';

export function setSessionCookie(cookies: Cookies, url: URL, user: UserRecord) {
	const auth = getAuth();
	const { token } = auth.issue(user, 'session');
	cookies.set(SESSION_COOKIE, token, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		// Must be explicit: SvelteKit defaults to secure cookies, which browsers
		// drop over plain http (e.g. a Tailscale IP).
		secure: url.protocol === 'https:',
		maxAge: auth.sessionMaxAge
	});
}

export function clearSessionCookie(cookies: Cookies, url: URL) {
	cookies.delete(SESSION_COOKIE, { path: '/', secure: url.protocol === 'https:' });
}

export function asAuthError(e: unknown): never {
	if (e instanceof AuthError) error(e.status, e.message);
	throw e;
}
