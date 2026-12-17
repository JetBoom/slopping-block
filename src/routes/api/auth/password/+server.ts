import { error, json } from '@sveltejs/kit';
import { getAuth, toPublic } from '#lib/server/auth.ts';
import { requireUser } from '#lib/server/guard.ts';
import { asAuthError, setSessionCookie } from '#lib/server/session.ts';
import type { RequestHandler } from './$types';

/** POST { current, next } — change your own password. Signs out your other sessions. */
export const POST: RequestHandler = async ({ request, locals, cookies, url }) => {
	const me = requireUser(locals.user);
	const body = await request.json().catch(() => null);
	const auth = getAuth();
	if (!auth.checkPassword(me.username, String(body?.current ?? ''))) error(400, 'Your current password is wrong');
	try {
		auth.update(me.id, { password: String(body?.next ?? '') });
	} catch (e) {
		asAuthError(e);
	}
	setSessionCookie(cookies, url, auth.get(me.id)!);
	return json({ user: toPublic(auth.get(me.id)!) });
};
