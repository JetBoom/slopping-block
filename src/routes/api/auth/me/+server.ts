import { json } from '@sveltejs/kit';
import { toPublic } from '#lib/server/auth.ts';
import type { RequestHandler } from './$types';

/** The signed-in user (with their grants), or 401. */
export const GET: RequestHandler = ({ locals }) => {
	if (!locals.user) return json({ message: 'Not signed in' }, { status: 401 });
	return json(
		{ user: toPublic(locals.user), defaultPassword: !!locals.user.defaultPassword },
		{ headers: { 'cache-control': 'no-store' } }
	);
};
