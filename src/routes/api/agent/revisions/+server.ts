import { json } from '@sveltejs/kit';
import { getHub } from '#lib/server/hub.ts';
import { describe } from '#lib/server/agent.ts';
import { requireUser } from '#lib/server/guard.ts';
import type { RequestHandler } from './$types';

/** GET /api/agent/revisions[?include_claimed=1] — open revision requests, oldest request first. */
export const GET: RequestHandler = ({ url, locals }) => {
	const user = requireUser(locals.user);
	const hub = getHub();
	const includeClaimed = /^(1|true|yes)$/i.test(url.searchParams.get('include_claimed') ?? '');
	const list = hub
		.openRevisions(user, includeClaimed)
		.sort((a, b) => (a.statusAt ?? 0) - (b.statusAt ?? 0))
		.map((f) => describe(hub, f, url.origin));
	return json({ count: list.length, revisions: list }, { headers: { 'cache-control': 'no-store' } });
};
