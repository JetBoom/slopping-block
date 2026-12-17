import { error, json } from '@sveltejs/kit';
import { getHub } from '#lib/server/hub.ts';
import { describe } from '#lib/server/agent.ts';
import { requireView } from '#lib/server/guard.ts';
import type { RequestHandler } from './$types';

/** GET /api/agent/asset?path=models/crate.glb — one asset with its review, claim and versions. */
export const GET: RequestHandler = ({ url, locals }) => {
	const hub = getHub();
	const p = requireView(locals.user, url.searchParams.get('path'));
	const f = hub.getFile(p);
	if (!f) error(404, `No such asset: ${p}`);
	return json(describe(hub, f, url.origin), { headers: { 'cache-control': 'no-store' } });
};
