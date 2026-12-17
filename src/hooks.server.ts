import { json } from '@sveltejs/kit';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { getHub } from '#lib/server/hub.ts';
import { getAuth, SESSION_COOKIE } from '#lib/server/auth.ts';

// Load users (creating the first admin if needed), then start scanning and
// watching the assets folder, as soon as the server boots.
export const init: ServerInit = () => {
	getAuth();
	getHub();
};

/** Reachable without signing in. Everything else under /api and /mcp needs a user. */
const PUBLIC_API = new Set(['/api/auth/login', '/api/auth/logout', '/api/auth/me']);

export const handle: Handle = async ({ event, resolve }) => {
	const auth = getAuth();
	const user = auth.authenticate(event.request.headers.get('authorization'), event.cookies.get(SESSION_COOKIE));
	event.locals.user = user;

	const p = event.url.pathname;
	const guarded = p.startsWith('/api/') || p === '/mcp';
	if (guarded && !user && !PUBLIC_API.has(p)) {
		if (p === '/mcp') {
			return json(
				{
					jsonrpc: '2.0',
					id: null,
					error: {
						code: -32001,
						message:
							'Sign in required: send "Authorization: Bearer <API token>" (an admin can create one on the Users page) or "Authorization: Basic <base64 user:pass>".'
					}
				},
				{ status: 401 }
			);
		}
		return json({ message: 'Sign in required' }, { status: 401 });
	}
	return resolve(event);
};
