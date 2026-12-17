import { error, json } from '@sveltejs/kit';
import { getHub } from '#lib/server/hub.ts';
import { asHttpError, describe } from '#lib/server/agent.ts';
import type { RequestHandler } from './$types';

/**
 * POST { path, agent, minutes? } — reserve a revision request. 409 if another agent holds it.
 * Calling again with the same agent extends the claim.
 */
export const POST: RequestHandler = async ({ request, url }) => {
	const body = await request.json().catch(() => null);
	if (typeof body?.path !== 'string') error(400, 'path is required');
	const hub = getHub();
	try {
		const f = await hub.claim(body.path, body.agent, Number(body.minutes) || undefined);
		return json(describe(hub, f, url.origin));
	} catch (e) {
		asHttpError(e);
	}
};
