import { json } from '@sveltejs/kit';
import { clearSessionCookie } from '#lib/server/session.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = ({ cookies, url }) => {
	clearSessionCookie(cookies, url);
	return json({ ok: true });
};
