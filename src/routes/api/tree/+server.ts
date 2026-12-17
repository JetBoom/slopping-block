import { json } from '@sveltejs/kit';
import { getHub } from '#lib/server/hub.ts';
import { requireUser } from '#lib/server/guard.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals }) => {
	return json(getHub().snapshot(requireUser(locals.user)), { headers: { 'cache-control': 'no-store' } });
};
