import { json } from '@sveltejs/kit';
import { getAuth } from '#lib/server/auth.ts';
import { requireAdmin } from '#lib/server/guard.ts';
import { asAuthError } from '#lib/server/session.ts';
import type { RequestHandler } from './$types';

/** POST — sign this user out everywhere and invalidate their API tokens. */
export const POST: RequestHandler = ({ locals, params }) => {
	requireAdmin(locals.user);
	try {
		getAuth().revokeTokens(params.id);
		return json({ ok: true });
	} catch (e) {
		asAuthError(e);
	}
};
