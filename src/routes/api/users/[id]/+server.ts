import { json } from '@sveltejs/kit';
import { getAuth } from '#lib/server/auth.ts';
import { requireAdmin } from '#lib/server/guard.ts';
import { asAuthError, setSessionCookie } from '#lib/server/session.ts';
import type { RequestHandler } from './$types';

/** PATCH { username?, password?, admin?, editAll?, viewAll?, folders? } */
export const PATCH: RequestHandler = async ({ request, locals, params, cookies, url }) => {
	const me = requireAdmin(locals.user);
	const b = (await request.json().catch(() => null)) ?? {};
	const patch: Record<string, unknown> = {};
	for (const k of ['username', 'password', 'admin', 'editAll', 'viewAll', 'folders']) if (k in b) patch[k] = b[k];
	try {
		const auth = getAuth();
		const user = auth.update(params.id, patch, { actingAs: me.id });
		// Changing your own password signs out old sessions, including this one: renew it.
		if (params.id === me.id && patch.password) setSessionCookie(cookies, url, auth.get(me.id)!);
		return json({ user });
	} catch (e) {
		asAuthError(e);
	}
};

export const DELETE: RequestHandler = ({ locals, params }) => {
	const me = requireAdmin(locals.user);
	try {
		getAuth().delete(params.id, me.id);
		return json({ ok: true });
	} catch (e) {
		asAuthError(e);
	}
};
