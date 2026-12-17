import { error, json } from '@sveltejs/kit';
import { getHub } from '#lib/server/hub.ts';
import { asHttpError } from '#lib/server/agent.ts';
import { requireEdit } from '#lib/server/guard.ts';
import { normalizeStatus } from '#lib/types.ts';
import type { RequestHandler } from './$types';

/** POST { path, status: 'keep' | 'revise' | 'bad' | null, by?: clientId } */
export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json().catch(() => null);
	const rel = body?.path;
	const raw = body?.status ?? null;
	const status = raw === null ? null : normalizeStatus(raw);
	const by = typeof body?.by === 'string' ? body.by.slice(0, 64) : undefined;

	if (typeof rel !== 'string' || !rel) error(400, 'path is required');
	if (raw !== null && !status) error(400, 'status must be keep, revise, bad or null');

	try {
		const file = await getHub().setStatus(requireEdit(locals.user, rel), status, by);
		return json(file);
	} catch (e) {
		asHttpError(e);
	}
};
