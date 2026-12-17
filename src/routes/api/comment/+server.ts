import { error, json } from '@sveltejs/kit';
import { getHub } from '#lib/server/hub.ts';
import { asHttpError } from '#lib/server/agent.ts';
import { requireEdit } from '#lib/server/guard.ts';
import type { RequestHandler } from './$types';

/** POST { path, text, by?: clientId } — adds a comment (signed by you) and marks the asset "revise". */
export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json().catch(() => null);
	if (typeof body?.path !== 'string' || typeof body?.text !== 'string') error(400, 'path and text are required');
	const by = typeof body.by === 'string' ? body.by.slice(0, 64) : undefined;
	const path = requireEdit(locals.user, body.path);
	try {
		return json(await getHub().addComment(path, body.text, by, locals.user!.username));
	} catch (e) {
		asHttpError(e);
	}
};

/** DELETE { path, at } — removes the comment with that timestamp. */
export const DELETE: RequestHandler = async ({ request, locals }) => {
	const body = await request.json().catch(() => null);
	if (typeof body?.path !== 'string' || typeof body?.at !== 'number') error(400, 'path and at are required');
	const by = typeof body.by === 'string' ? body.by.slice(0, 64) : undefined;
	try {
		return json(await getHub().deleteComment(requireEdit(locals.user, body.path), body.at, by));
	} catch (e) {
		asHttpError(e);
	}
};
