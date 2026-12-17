import { json } from '@sveltejs/kit';
import { getAuth, toPublic } from '#lib/server/auth.ts';
import { setSessionCookie } from '#lib/server/session.ts';
import type { RequestHandler } from './$types';

/** POST { username, password } → sets the session cookie. */
export const POST: RequestHandler = async ({ request, cookies, url }) => {
	const body = await request.json().catch(() => null);
	const username = typeof body?.username === 'string' ? body.username : '';
	const password = typeof body?.password === 'string' ? body.password : '';
	const user = getAuth().checkPassword(username, password);
	if (!user) {
		// Slow down guessing a little.
		await new Promise((r) => setTimeout(r, 400 + Math.random() * 300));
		return json({ message: 'Incorrect password' }, { status: 401 });
	}
	setSessionCookie(cookies, url, user);
	return json({ user: toPublic(user), defaultPassword: !!user.defaultPassword || password === 'admin' });
};
