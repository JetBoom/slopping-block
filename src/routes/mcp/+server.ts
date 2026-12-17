// A small MCP server (Streamable HTTP transport, stateless, JSON responses) so
// agents can work the revision queue as tools:
//
//   claude mcp add --transport http slopping-block http://<host>:3000/mcp
//
// It wraps the same hub methods as the REST API under /api/agent.
import { json } from '@sveltejs/kit';
import { getHub, HubError } from '#lib/server/hub.ts';
import { AGENT_GUIDE, decodeContent, describe } from '#lib/server/agent.ts';
import { inFolderPath } from '#lib/server/util.ts';
import { normalizeStatus } from '#lib/types.ts';
import { canEdit, canView, dirOf } from '#lib/permissions.ts';
import type { UserRecord } from '#lib/server/auth.ts';
import type { RequestHandler } from './$types';

const SUPPORTED = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const SERVER_INFO = { name: 'slopping-block', title: 'The Slopping Block', version: '0.3.0' };

const pathProp = { type: 'string', description: 'Asset path relative to the assets root, e.g. "models/props/crate.glb"' };
const agentProp = {
	type: 'string',
	description: 'A stable name for you (the agent/session doing the work), e.g. "claude-session-7f3a". Use the same one for claim, submit and release.'
};

const TOOLS = [
	{
		name: 'list_revision_requests',
		title: 'List revision requests',
		description:
			'Assets a reviewer marked "needs revision", with their comments. By default only requests nobody is working on. Start here, then claim one.',
		inputSchema: {
			type: 'object',
			properties: {
				include_claimed: { type: 'boolean', description: 'Also list requests another agent has claimed.' }
			}
		},
		annotations: { readOnlyHint: true }
	},
	{
		name: 'get_asset',
		title: 'Get asset',
		description: 'One asset: status, comments, claim, version history, download URL.',
		inputSchema: { type: 'object', properties: { path: pathProp }, required: ['path'] },
		annotations: { readOnlyHint: true }
	},
	{
		name: 'list_assets',
		title: 'List assets',
		description: 'Assets in a folder, optionally filtered by review status. Useful to see what was kept or rejected.',
		inputSchema: {
			type: 'object',
			properties: {
				folder: { type: 'string', description: 'Folder relative to the root ("" or omitted = everything).' },
				status: { type: 'string', enum: ['unreviewed', 'keep', 'revise', 'bad'] },
				recursive: { type: 'boolean', description: 'Include subfolders (default true).' }
			}
		},
		annotations: { readOnlyHint: true }
	},
	{
		name: 'claim_revision',
		title: 'Claim a revision request',
		description:
			'Reserve a revision request so no other agent or session starts the same work. Fails if someone else holds it: then pick another request. Claims expire (default 30 minutes); call again with the same agent name to extend while you work.',
		inputSchema: {
			type: 'object',
			properties: {
				path: pathProp,
				agent: agentProp,
				minutes: { type: 'number', description: 'How long to hold the claim (1-1440, default 30).' }
			},
			required: ['path', 'agent']
		}
	},
	{
		name: 'submit_revision',
		title: 'Submit the new version',
		description:
			'Deliver the revised asset. It is saved next to the original as the next version (crate.glb -> crate_v2.glb unless you give file_name), linked to the original, and shown to reviewers as unreviewed. The original and its comments are left as they are. Ends your claim. Send exactly one of: text (for .md/.txt and other text), content_base64 (any file), or existing (name of a file you already wrote into the same folder).',
		inputSchema: {
			type: 'object',
			properties: {
				path: { ...pathProp, description: 'The ORIGINAL asset you were asked to revise.' },
				agent: agentProp,
				text: { type: 'string', description: 'New file content as text.' },
				content_base64: { type: 'string', description: 'New file content, base64-encoded.' },
				existing: { type: 'string', description: 'A file you already wrote into the same folder as the original.' },
				file_name: { type: 'string', description: 'Name for the new file (default: next version name).' },
				ext: { type: 'string', description: 'Extension for the new file if it differs from the original (e.g. "glb").' }
			},
			required: ['path', 'agent']
		}
	},
	{
		name: 'release_claim',
		title: 'Release a claim',
		description: "Give up a claim you can't finish, so another agent can take it.",
		inputSchema: { type: 'object', properties: { path: pathProp, agent: agentProp }, required: ['path', 'agent'] }
	}
];

type Args = Record<string, unknown>;

async function callTool(name: string, args: Args, origin: string, user: UserRecord): Promise<unknown> {
	const hub = getHub();
	const str = (k: string) => (typeof args[k] === 'string' ? (args[k] as string) : undefined);
	const need = (k: string) => {
		const v = str(k);
		if (!v) throw new HubError(400, `${k} is required`);
		return v;
	};
	/** Normalized asset path the user may see (and, with edit, change). */
	const asset = (k: string, edit = false) => {
		const parts = need(k).replace(/\\/g, '/').split('/').filter(Boolean);
		const p = parts.join('/');
		if (!parts.length || parts.some((x) => x.startsWith('.')) || !canView(user, dirOf(p))) {
			throw new HubError(404, `No such asset: ${need(k)}`);
		}
		if (edit && !canEdit(user, dirOf(p))) throw new HubError(403, `Your account can view ${p} but not change it`);
		return p;
	};

	switch (name) {
		case 'list_revision_requests': {
			const list = hub
				.openRevisions(user, args.include_claimed === true)
				.sort((a, b) => (a.statusAt ?? 0) - (b.statusAt ?? 0))
				.map((f) => describe(hub, f, origin));
			return { count: list.length, revisions: list };
		}
		case 'get_asset': {
			const p = asset('path');
			const f = hub.getFile(p);
			if (!f) throw new HubError(404, `No such asset: ${p}`);
			return describe(hub, f, origin);
		}
		case 'list_assets': {
			const folder = (str('folder') ?? '').replace(/^\/+|\/+$/g, '');
			const recursive = args.recursive !== false;
			const wanted = str('status');
			const status = wanted && wanted !== 'unreviewed' ? normalizeStatus(wanted) : null;
			const list = hub
				.listFiles()
				.filter((f) => inFolderPath(f.dir, folder, recursive) && canView(user, f.dir))
				.filter((f) => !wanted || (wanted === 'unreviewed' ? !f.status : f.status === status))
				.sort((a, b) => a.path.localeCompare(b.path))
				.map((f) => ({
					path: f.path,
					kind: f.kind,
					status: f.status ?? 'unreviewed',
					comments: f.comments.length,
					revised_as: f.revisedAs,
					revision_of: f.revisionOf
				}));
			return { count: list.length, assets: list };
		}
		case 'claim_revision': {
			const f = await hub.claim(asset('path', true), need('agent'), Number(args.minutes) || undefined);
			return { claimed: true, ...describe(hub, f, origin) };
		}
		case 'submit_revision': {
			const res = await hub.submitRevision(asset('path', true), need('agent'), {
				content: decodeContent(args),
				existing: str('existing'),
				fileName: str('file_name'),
				ext: str('ext')
			});
			return {
				ok: true,
				new_version: res.path,
				message: `Saved as ${res.path}. It now waits for review; the original keeps its comments.`
			};
		}
		case 'release_claim': {
			const f = await hub.release(asset('path', true), need('agent'));
			return { released: true, path: f.path };
		}
		default:
			throw new RpcError(-32602, `Unknown tool: ${name}`);
	}
}

class RpcError extends Error {
	constructor(
		public code: number,
		message: string
	) {
		super(message);
	}
}

interface RpcRequest {
	jsonrpc?: string;
	id?: string | number | null;
	method?: string;
	params?: Record<string, unknown>;
}

async function handle(msg: RpcRequest, origin: string, user: UserRecord) {
	const isRequest = msg && typeof msg === 'object' && 'id' in msg && msg.id !== undefined;
	if (!isRequest) return null; // notifications (e.g. notifications/initialized) get no reply
	const id = msg.id ?? null;
	try {
		switch (msg.method) {
			case 'initialize': {
				const asked = String(msg.params?.protocolVersion ?? '');
				return {
					jsonrpc: '2.0',
					id,
					result: {
						protocolVersion: SUPPORTED.includes(asked) ? asked : SUPPORTED[1],
						capabilities: { tools: { listChanged: false } },
						serverInfo: SERVER_INFO,
						instructions: AGENT_GUIDE
					}
				};
			}
			case 'ping':
				return { jsonrpc: '2.0', id, result: {} };
			case 'tools/list':
				return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
			case 'tools/call': {
				const name = String(msg.params?.name ?? '');
				const args = (msg.params?.arguments ?? {}) as Args;
				try {
					const out = await callTool(name, args, origin, user);
					return {
						jsonrpc: '2.0',
						id,
						result: {
							content: [{ type: 'text', text: JSON.stringify(out, null, 2) }],
							structuredContent: out
						}
					};
				} catch (e) {
					if (e instanceof RpcError) throw e;
					const text = e instanceof Error ? e.message : String(e);
					return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }], isError: true } };
				}
			}
			default:
				throw new RpcError(-32601, `Method not found: ${msg.method}`);
		}
	} catch (e) {
		const code = e instanceof RpcError ? e.code : -32603;
		return { jsonrpc: '2.0', id, error: { code, message: e instanceof Error ? e.message : String(e) } };
	}
}

export const POST: RequestHandler = async ({ request, url, locals }) => {
	const user = locals.user!; // hooks.server.ts already turned away anyone not signed in
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, { status: 400 });
	}
	if (Array.isArray(body)) {
		const out = (await Promise.all(body.map((m) => handle(m, url.origin, user)))).filter(Boolean);
		return out.length ? json(out) : new Response(null, { status: 202 });
	}
	const res = await handle(body as RpcRequest, url.origin, user);
	return res ? json(res) : new Response(null, { status: 202 });
};

// No server-initiated stream: this server only answers requests.
export const GET: RequestHandler = () => new Response('Method Not Allowed', { status: 405, headers: { allow: 'POST' } });
export const DELETE: RequestHandler = () => new Response(null, { status: 405, headers: { allow: 'POST' } });
