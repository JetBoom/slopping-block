import { error, json } from '@sveltejs/kit';
import { getAuth } from '#lib/server/auth.ts';
import { requireAdmin } from '#lib/server/guard.ts';
import type { RequestHandler } from './$types';

/** POST — a long-lived API token for this user (for agents / MCP). */
export const POST: RequestHandler = ({ locals, params }) => {
	requireAdmin(locals.user);
	const auth = getAuth();
	const user = auth.get(params.id);
	if (!user) error(404, 'No such user');
	const { token, exp } = auth.issue(user, 'api');
	return json({ token, expires: new Date(exp * 1000).toISOString() });
};
