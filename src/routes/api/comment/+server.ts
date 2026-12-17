import { error, json } from '@sveltejs/kit';
import { getHub } from '#lib/server/hub.ts';
import { asHttpError } from '#lib/server/agent.ts';
import type { RequestHandler } from './$types';

/** POST { path, text, by?: clientId, author?: string } — adds a comment and marks the asset "revise". */
export const POST: RequestHandler = async ({ request }) => {
	const body = await request.json().catch(() => null);
	if (typeof body?.path !== 'string' || typeof body?.text !== 'string') error(400, 'path and text are required');
	const by = typeof body.by === 'string' ? body.by.slice(0, 64) : undefined;
	const author = typeof body.author === 'string' && body.author.trim() ? body.author.trim().slice(0, 60) : undefined;
	try {
		return json(await getHub().addComment(body.path, body.text, by, author));
	} catch (e) {
		asHttpError(e);
	}
};

/** DELETE { path, at } — removes the comment with that timestamp. */
export const DELETE: RequestHandler = async ({ request }) => {
	const body = await request.json().catch(() => null);
	if (typeof body?.path !== 'string' || typeof body?.at !== 'number') error(400, 'path and at are required');
	const by = typeof body.by === 'string' ? body.by.slice(0, 64) : undefined;
	try {
		return json(await getHub().deleteComment(body.path, body.at, by));
	} catch (e) {
		asHttpError(e);
	}
};
