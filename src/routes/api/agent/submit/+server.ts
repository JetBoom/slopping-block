import { error, json } from '@sveltejs/kit';
import { getHub } from '#lib/server/hub.ts';
import { asHttpError, decodeContent, describe } from '#lib/server/agent.ts';
import { requireEdit } from '#lib/server/guard.ts';
import type { RequestHandler } from './$types';

/**
 * Deliver the next version of a revision request. Two ways to call it:
 *
 *   JSON:  POST { path, agent, text | content_base64 | existing, file_name?, ext? }
 *   Raw:   POST /api/agent/submit?path=models/crate.glb&agent=me[&file_name=...]
 *          with the new file as the request body (curl --data-binary @crate_v2.glb)
 */
export const POST: RequestHandler = async ({ request, url, locals }) => {
	const hub = getHub();
	const isJson = (request.headers.get('content-type') ?? '').includes('application/json');
	try {
		let result;
		if (isJson) {
			const body = await request.json().catch(() => null);
			if (typeof body?.path !== 'string') error(400, 'path is required');
			result = await hub.submitRevision(requireEdit(locals.user, body.path), body.agent, {
				content: decodeContent(body),
				existing: typeof body.existing === 'string' ? body.existing : undefined,
				fileName: typeof body.file_name === 'string' ? body.file_name : undefined,
				ext: typeof body.ext === 'string' ? body.ext : undefined
			});
		} else {
			const p = url.searchParams.get('path');
			if (!p) error(400, 'path query parameter is required');
			const content = Buffer.from(await request.arrayBuffer());
			if (!content.length) error(400, 'Request body is empty');
			result = await hub.submitRevision(requireEdit(locals.user, p), url.searchParams.get('agent') ?? '', {
				content,
				fileName: url.searchParams.get('file_name') ?? undefined,
				ext: url.searchParams.get('ext') ?? undefined
			});
		}
		// The watcher indexes the new file shortly; describe it from disk if it's already in.
		const f = hub.getFile(result.path);
		return json({ ok: true, new_version: result.path, ...(f ? { asset: describe(hub, f, url.origin) } : {}) });
	} catch (e) {
		asHttpError(e);
	}
};
