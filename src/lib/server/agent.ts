// What agents (via REST or MCP) see. Shared so both speak the same shapes.
import { error } from '@sveltejs/kit';
import { activeClaim, fileUrl, nextVersionName, parseVersion, type FileEntry } from '../types.ts';
import { HubError, type Hub } from './hub.ts';

export const AGENT_GUIDE = `The Slopping Block is a review board for generated assets (3D models, sounds, textures, markdown/text ideas, ...).
A human marks each file keep, bad, or "revise" with comments saying what to change.

Revision workflow for agents:
1. list_revision_requests: open requests nobody is working on.
2. claim_revision(path, agent): reserve one so no other agent or session starts on it. Pick a stable agent name
   (e.g. "claude-<session>"). Claims expire (30 min by default); call claim_revision again to extend while you work.
   If it fails with "already claimed", pick a different request.
3. Read the comments, fetch the current file from download_url (or server_path if you share the disk), and make the new version.
   Leave the original file untouched: the comments stay attached to it.
4. submit_revision(path, agent, ...): send the new file (text for .md/.txt, base64 for binaries), or name a file you already
   wrote into the same folder. It's saved as the next version, e.g. crate.glb -> crate_v2.glb, linked to the original, and
   shows up for review. Your claim ends.
5. If you can't finish, release_claim so someone else can.`;

export function describe(hub: Hub, f: FileEntry, origin: string) {
	const versions = hub.versionsOf(f);
	const claim = activeClaim(f);
	const siblings = hub.listFiles().filter((o) => o.dir === f.dir).map((o) => o.name);
	return {
		path: f.path,
		name: f.name,
		folder: f.dir,
		kind: f.kind,
		size_bytes: f.size,
		modified: new Date(f.mtime).toISOString(),
		status: f.status ?? 'unreviewed',
		comments: f.comments.map((c) => ({ text: c.text, at: new Date(c.at).toISOString(), ...(c.by ? { by: c.by } : {}) })),
		claim: claim
			? { by: claim.by, since: new Date(claim.at).toISOString(), expires: new Date(claim.expiresAt).toISOString() }
			: null,
		version: parseVersion(f.name).version,
		revision_of: f.revisionOf,
		revised_as: f.revisedAs,
		versions: versions.map((v) => ({ name: v.name, version: parseVersion(v.name).version, status: v.status ?? 'unreviewed' })),
		next_version_name: f.status === 'revise' && !f.revisedAs ? nextVersionName(f.name, siblings) : null,
		download_url: origin + fileUrl(f),
		server_path: hub.absolutePath(f.path)
	};
}

export function asHttpError(e: unknown): never {
	if (e instanceof HubError) error(e.status, e.message);
	throw e;
}

/** File content from an agent: `text` for text formats, `content_base64` for anything. */
export function decodeContent(body: { text?: unknown; content_base64?: unknown }): Buffer | undefined {
	if (typeof body.text === 'string') return Buffer.from(body.text, 'utf8');
	if (typeof body.content_base64 === 'string') {
		const b64 = body.content_base64.replace(/^data:[^,]*,/, '');
		const buf = Buffer.from(b64, 'base64');
		if (!buf.length) throw new HubError(400, 'content_base64 is empty or not base64');
		return buf;
	}
	return undefined;
}
