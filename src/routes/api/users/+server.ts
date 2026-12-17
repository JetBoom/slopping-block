import { json } from '@sveltejs/kit';
import { getAuth } from '#lib/server/auth.ts';
import { requireAdmin } from '#lib/server/guard.ts';
import { asAuthError } from '#lib/server/session.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals }) => {
	requireAdmin(locals.user);
	return json({ users: getAuth().list() }, { headers: { 'cache-control': 'no-store' } });
};

/** POST { username, password, admin, editAll, viewAll, folders } */
export const POST: RequestHandler = async ({ request, locals }) => {
	requireAdmin(locals.user);
	const b = (await request.json().catch(() => null)) ?? {};
	try {
		const user = getAuth().create({
			username: b.username,
			password: b.password,
			admin: !!b.admin,
			editAll: !!b.editAll,
			viewAll: !!b.viewAll,
			folders: b.folders ?? {}
		});
		return json({ user }, { status: 201 });
	} catch (e) {
		asAuthError(e);
	}
};
