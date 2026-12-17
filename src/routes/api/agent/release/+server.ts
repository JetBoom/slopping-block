import { error, json } from '@sveltejs/kit';
import { getHub } from '#lib/server/hub.ts';
import { asHttpError, describe } from '#lib/server/agent.ts';
import type { RequestHandler } from './$types';

/** POST { path, agent } — give up a claim. `force: true` (used by the review UI) releases anyone's. */
export const POST: RequestHandler = async ({ request, url }) => {
	const body = await request.json().catch(() => null);
	if (typeof body?.path !== 'string') error(400, 'path is required');
	const hub = getHub();
	try {
		const f = await hub.release(body.path, body.force === true ? null : String(body.agent ?? ''));
		return json(describe(hub, f, url.origin));
	} catch (e) {
		asHttpError(e);
	}
};
