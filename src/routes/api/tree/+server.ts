import { json } from '@sveltejs/kit';
import { getHub } from '#lib/server/hub.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => {
	return json(getHub().snapshot(), { headers: { 'cache-control': 'no-store' } });
};
