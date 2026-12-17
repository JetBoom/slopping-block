// The hub owns everything stateful on the server, and none of it is persistent:
// an in-memory index of the assets folder (rebuilt from disk on boot and kept
// current by a file watcher) and the set of connected WebSocket viewers.
// Reviews (status, comments, agent claims, version links) live only in hidden
// marker files next to each asset: `.crate.glb.status`.
//
// It is a process-wide singleton on globalThis because two module graphs need
// it: SvelteKit's routes and the HTTP server that handles WebSocket upgrades
// (server.js in production, the Vite plugin in dev).

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { watch, type FSWatcher } from 'chokidar';
import { WebSocketServer, WebSocket } from 'ws';
import { canEdit, canView, dirOf, dirVisible } from '../permissions.ts';
import { getAuth, readCookie, SESSION_COOKIE, type UserRecord } from './auth.ts';
import {
	activeClaim,
	assetNameFromMarker,
	emptyReview,
	extOf,
	familyKey,
	isReviewEmpty,
	kindOf,
	markerName,
	nextVersionName,
	parseReview,
	parseVersion,
	serializeReview,
	type FileEntry,
	type Review,
	type ServerMessage,
	type Status,
	type TreeSnapshot
} from '../types.ts';

const HUB_KEY = Symbol.for('asset-approval-line.hub');

const IGNORED_NAMES = new Set(['node_modules', 'Thumbs.db', 'desktop.ini', '$RECYCLE.BIN', 'lost+found']);
const PARTIAL_EXT = /\.(tmp|part|crdownload|swp|lock)$|~$/i;

export const DEFAULT_CLAIM_MINUTES = 30;
const MAX_CLAIM_MINUTES = 24 * 60;

const toPosix = (p: string) => p.split(path.sep).join('/');
const posixDir = (rel: string) => {
	const d = path.posix.dirname(rel);
	return d === '.' ? '' : d;
};
const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);

export class HubError extends Error {
	constructor(
		public status: number,
		message: string
	) {
		super(message);
	}
}

export class Hub {
	readonly root: string;
	readonly rootName: string;
	ready = false;

	private files = new Map<string, FileEntry>();
	private dirs = new Set<string>(['']);
	/** Reviews by asset path. Kept even before/after the asset file itself exists. */
	private reviews = new Map<string, Review>();
	private writeQueues = new Map<string, Promise<void>>();
	private watcher: FSWatcher;
	private wss: WebSocketServer;
	private alive = new WeakMap<WebSocket, boolean>();
	/** Which user each socket belongs to. Permissions are looked up fresh per message. */
	private socketUser = new Map<WebSocket, string>();
	private heartbeat: NodeJS.Timeout;

	constructor(root: string) {
		this.root = path.resolve(root);
		this.rootName = path.basename(this.root) || this.root;
		fs.mkdirSync(this.root, { recursive: true });

		const polling = /^(1|true|yes)$/i.test(
			process.env.WATCH_POLLING ?? process.env.CHOKIDAR_USEPOLLING ?? ''
		);

		this.watcher = watch(this.root, {
			ignoreInitial: false,
			alwaysStat: true,
			followSymlinks: true,
			usePolling: polling,
			interval: Number(process.env.WATCH_INTERVAL ?? 1000),
			binaryInterval: Number(process.env.WATCH_INTERVAL ?? 1000),
			awaitWriteFinish: { stabilityThreshold: 400, pollInterval: 100 },
			ignored: (p: string) => this.isIgnored(p)
		});

		this.watcher
			.on('add', (p, stats) => this.onFile(p, stats))
			.on('change', (p, stats) => this.onFile(p, stats))
			.on('unlink', (p) => this.onUnlink(p))
			.on('addDir', (p) => this.onAddDir(p))
			.on('unlinkDir', (p) => this.onUnlinkDir(p))
			.on('error', (err) => console.error('[hub] watcher error:', err))
			.on('ready', () => {
				this.ready = true;
				console.log(
					`[hub] watching ${this.root} — ${this.files.size} files in ${this.dirs.size} folders${polling ? ' (polling)' : ''}`
				);
				this.broadcast({ type: 'ready' });
			});

		this.wss = new WebSocketServer({ noServer: true, perMessageDeflate: false });
		this.wss.on('connection', (ws: WebSocket, _req: IncomingMessage, userId: string) => {
			this.alive.set(ws, true);
			this.socketUser.set(ws, userId);
			ws.on('pong', () => this.alive.set(ws, true));
			ws.on('close', () => {
				this.socketUser.delete(ws);
				this.broadcastPresence();
			});
			ws.on('error', () => ws.terminate());
			ws.on('message', (data: unknown) => {
				// The only client message is a keepalive; changes go through the HTTP API.
				if (String(data) === 'ping') ws.send('pong');
			});
			this.send(ws, { type: 'hello', viewers: this.wss.clients.size });
			this.broadcastPresence();
		});

		// Proxies (Traefik in Coolify, Tailscale serve, phones going to sleep) drop idle
		// sockets quietly: ping every 25s and drop anyone who stopped answering.
		this.heartbeat = setInterval(() => {
			for (const ws of this.wss.clients) {
				if (!this.alive.get(ws)) {
					ws.terminate();
					continue;
				}
				this.alive.set(ws, false);
				ws.ping();
			}
		}, 25_000);
		this.heartbeat.unref();

		// Permission changes apply to open pages at once; revoked users are cut off.
		getAuth().on(({ userId, kind }) => {
			for (const [ws, id] of this.socketUser) {
				if (id !== userId) continue;
				if (kind === 'revoked') ws.close(4001, 'signed out');
				else this.send(ws, { type: 'auth' });
			}
		});
	}

	// ── paths ────────────────────────────────────────────────────────────

	rel(abs: string) {
		return toPosix(path.relative(this.root, abs));
	}

	/**
	 * Resolve a root-relative path, refusing anything that escapes the root or
	 * touches a hidden file or folder (markers, .slopping-block/users.json, …).
	 */
	resolve(relPath: string): string | null {
		const clean = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
		if (clean.split('/').some((seg) => seg.startsWith('.'))) return null;
		const abs = path.resolve(this.root, clean);
		const back = path.relative(this.root, abs);
		if (back.startsWith('..') || path.isAbsolute(back)) return null;
		return abs;
	}

	private isIgnored(abs: string) {
		const rel = path.relative(this.root, abs);
		if (!rel) return false;
		const parts = rel.split(path.sep);
		const last = parts.pop()!;
		for (const dir of parts) {
			if (dir.startsWith('.') || IGNORED_NAMES.has(dir)) return true;
		}
		if (IGNORED_NAMES.has(last)) return true;
		if (last.startsWith('.')) return assetNameFromMarker(last) === null;
		return PARTIAL_EXT.test(last);
	}

	// ── watcher events ──────────────────────────────────────────────────

	private onFile(abs: string, stats?: fs.Stats) {
		const rel = this.rel(abs);
		const name = path.posix.basename(rel);
		const dir = posixDir(rel);

		const owner = assetNameFromMarker(name);
		if (owner) {
			void this.readMarker(abs, join(dir, owner));
			return;
		}

		const st = stats ?? safeStat(abs);
		if (!st) return;
		const entry: FileEntry = {
			path: rel,
			name,
			dir,
			ext: extOf(name),
			kind: kindOf(name),
			// chokidar may hand us BigInt stats.
			size: Number(st.size),
			mtime: Math.round(Number(st.mtimeMs)),
			...(this.reviews.get(rel) ?? emptyReview())
		};
		this.files.set(rel, entry);
		this.addDirChain(dir);
		if (this.ready) this.broadcast({ type: 'file', file: entry });
	}

	private onUnlink(abs: string) {
		const rel = this.rel(abs);
		const name = path.posix.basename(rel);
		const owner = assetNameFromMarker(name);
		if (owner) {
			// Ignore deletes we're about to replace with a fresh write.
			const asset = join(posixDir(rel), owner);
			if (!this.writeQueues.has(asset)) this.applyReview(asset, null);
			return;
		}
		if (this.files.delete(rel) && this.ready) this.broadcast({ type: 'unlink', path: rel });
	}

	private onAddDir(abs: string) {
		const rel = this.rel(abs);
		if (this.dirs.has(rel)) return;
		this.addDirChain(rel);
	}

	private addDirChain(rel: string) {
		const missing: string[] = [];
		let cur = rel;
		while (cur && !this.dirs.has(cur)) {
			missing.unshift(cur);
			cur = posixDir(cur);
		}
		for (const d of missing) {
			this.dirs.add(d);
			if (this.ready) this.broadcast({ type: 'dir', path: d });
		}
	}

	private onUnlinkDir(abs: string) {
		const rel = this.rel(abs);
		if (!rel) return;
		const prefix = rel + '/';
		for (const d of this.dirs) if (d === rel || d.startsWith(prefix)) this.dirs.delete(d);
		for (const f of this.files.keys()) if (f.startsWith(prefix)) this.files.delete(f);
		for (const s of this.reviews.keys()) if (s.startsWith(prefix)) this.reviews.delete(s);
		if (this.ready) this.broadcast({ type: 'unlinkDir', path: rel });
	}

	private async readMarker(abs: string, assetRel: string) {
		let raw: string;
		try {
			raw = await fsp.readFile(abs, 'utf8');
		} catch {
			return;
		}
		// While our own write is queued, what's on disk may be stale: memory wins.
		if (this.writeQueues.has(assetRel)) return;
		const mtime = Math.round(Number(safeStat(abs)?.mtimeMs ?? Date.now()));
		this.applyReview(assetRel, parseReview(raw, mtime));
	}

	/** Update memory and tell viewers. Returns false if nothing changed. */
	private applyReview(assetRel: string, review: Review | null, by?: string) {
		const next = review && !isReviewEmpty(review) ? review : null;
		const prev = this.reviews.get(assetRel) ?? null;
		const same = (prev ? serializeReview(prev) : '') === (next ? serializeReview(next) : '');
		if (same) return false;
		if (next) this.reviews.set(assetRel, next);
		else this.reviews.delete(assetRel);

		const file = this.files.get(assetRel);
		if (file) {
			Object.assign(file, next ?? emptyReview());
			if (this.ready) this.broadcast({ type: 'file', file, by });
		}
		return true;
	}

	/** Write the marker for an asset from memory. Writes to one marker are serialized. */
	private persist(assetRel: string): Promise<void> {
		const prev = this.writeQueues.get(assetRel) ?? Promise.resolve();
		const job = prev
			.then(() => this.writeMarker(assetRel))
			.catch((e) => console.error(`[hub] could not write marker for ${assetRel}:`, e))
			.finally(() => {
				if (this.writeQueues.get(assetRel) === job) this.writeQueues.delete(assetRel);
			});
		this.writeQueues.set(assetRel, job);
		return job;
	}

	private async writeMarker(assetRel: string) {
		const abs = this.resolve(assetRel);
		if (!abs) return;
		const marker = path.join(path.dirname(abs), markerName(path.basename(abs)));
		const review = this.reviews.get(assetRel);
		if (!review) {
			await fsp.rm(marker, { force: true });
			return;
		}
		// Write-then-rename so a reader never sees half a file. The temp name ends in
		// .tmp, which the watcher ignores.
		const tmp = `${marker}.${process.pid}.${Date.now()}.tmp`;
		await fsp.writeFile(tmp, serializeReview(review));
		for (let i = 0; ; i++) {
			try {
				await fsp.rename(tmp, marker);
				return;
			} catch (e) {
				// Windows refuses to replace a file another process has open for a moment.
				if (i >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes((e as NodeJS.ErrnoException).code ?? '')) {
					await fsp.rm(tmp, { force: true });
					throw e;
				}
				await new Promise((r) => setTimeout(r, 50 * (i + 1)));
			}
		}
	}

	/**
	 * Change a review. `fn` runs synchronously against a copy, so check-and-set
	 * (claims!) is atomic within this process; the file write follows.
	 */
	private async mutate(rel: string, fn: (r: Review) => void, by?: string): Promise<FileEntry | null> {
		const cur = structuredClone(this.reviews.get(rel) ?? emptyReview());
		fn(cur);
		if (this.applyReview(rel, cur, by)) await this.persist(rel);
		return this.files.get(rel) ?? null;
	}

	private requireFile(relPath: string): FileEntry {
		const abs = this.resolve(relPath);
		if (!abs) throw new HubError(400, 'Bad path');
		const rel = this.rel(abs);
		const name = path.basename(abs);
		if (assetNameFromMarker(name)) throw new HubError(400, 'That is a marker file, not an asset');
		const f = this.files.get(rel);
		if (!f) throw new HubError(404, `No such asset: ${relPath}`);
		return f;
	}

	// ── reads ───────────────────────────────────────────────────────────

	/** Everything this user may see. */
	snapshot(user: UserRecord): TreeSnapshot {
		return {
			rootName: this.rootName,
			ready: this.ready,
			dirs: [...this.dirs].filter((d) => dirVisible(user, d)),
			files: [...this.files.values()].filter((f) => canView(user, f.dir))
		};
	}

	getFile(rel: string) {
		return this.files.get(rel);
	}

	listFiles() {
		return [...this.files.values()];
	}

	/** Every version of the asset's family, oldest first. */
	versionsOf(f: FileEntry) {
		const key = familyKey(f);
		return [...this.files.values()]
			.filter((o) => familyKey(o) === key)
			.sort((a, b) => parseVersion(a.name).version - parseVersion(b.name).version || a.mtime - b.mtime);
	}

	absolutePath(rel: string) {
		return this.resolve(rel);
	}

	// ── reviewer actions ────────────────────────────────────────────────

	async setStatus(relPath: string, status: Status | null, by?: string) {
		const f = this.requireFile(relPath);
		return this.mutate(
			f.path,
			(r) => {
				r.status = status;
				r.statusAt = status ? Date.now() : null;
				if (status !== 'revise') r.claim = null;
			},
			by
		);
	}

	/** Add a comment; a comment means the asset needs a revision. */
	async addComment(relPath: string, text: string, by?: string, author?: string) {
		const f = this.requireFile(relPath);
		const body = text.trim();
		if (!body) throw new HubError(400, 'Comment is empty');
		if (body.length > 20_000) throw new HubError(400, 'Comment is too long');
		return this.mutate(
			f.path,
			(r) => {
				r.comments.push(author ? { text: body, at: Date.now(), by: author } : { text: body, at: Date.now() });
				if (r.status !== 'revise' || r.revisedAs) r.statusAt = Date.now();
				r.status = 'revise';
				// A new request on an already-revised version re-opens it.
				r.revisedAs = null;
			},
			by
		);
	}

	async deleteComment(relPath: string, at: number, by?: string) {
		const f = this.requireFile(relPath);
		return this.mutate(
			f.path,
			(r) => {
				r.comments = r.comments.filter((c) => c.at !== at);
				if (!r.comments.length && r.status === 'revise' && !activeClaim(r) && !r.revisedAs) {
					r.status = null;
					r.statusAt = null;
				}
			},
			by
		);
	}

	// ── agent actions ───────────────────────────────────────────────────

	/** Revision requests waiting for an agent (unclaimed, or the claim ran out). */
	openRevisions(user: UserRecord, includeClaimed = false) {
		return [...this.files.values()].filter(
			(f) => f.status === 'revise' && !f.revisedAs && canEdit(user, f.dir) && (includeClaimed || !activeClaim(f))
		);
	}

	/**
	 * Claim a revision request so no other agent starts on it. Re-claiming your
	 * own claim extends it. Throws 409 if someone else holds it.
	 */
	async claim(relPath: string, agent: string, minutes = DEFAULT_CLAIM_MINUTES) {
		const f = this.requireFile(relPath);
		const who = cleanAgent(agent);
		const ttl = Math.min(Math.max(1, minutes || DEFAULT_CLAIM_MINUTES), MAX_CLAIM_MINUTES) * 60_000;
		let conflict = null as string | null;
		const file = await this.mutate(f.path, (r) => {
			if (r.status !== 'revise') {
				conflict = `${f.name} is not marked "needs revision" (status: ${r.status ?? 'unreviewed'})`;
				return;
			}
			if (r.revisedAs) {
				conflict = `${f.name} was already revised as ${r.revisedAs}`;
				return;
			}
			const held = activeClaim(r);
			if (held && held.by !== who) {
				conflict = `${f.name} is already claimed by "${held.by}" until ${new Date(held.expiresAt).toISOString()}`;
				return;
			}
			const now = Date.now();
			r.claim = { by: who, at: held?.at ?? now, expiresAt: now + ttl };
		});
		if (conflict) throw new HubError(409, conflict);
		return file!;
	}

	async release(relPath: string, agent: string | null) {
		const f = this.requireFile(relPath);
		let conflict = null as string | null;
		const file = await this.mutate(f.path, (r) => {
			if (!r.claim) return;
			if (agent !== null && r.claim.by !== cleanAgent(agent) && activeClaim(r)) {
				conflict = `Claimed by "${r.claim.by}", not "${agent}"`;
				return;
			}
			r.claim = null;
		});
		if (conflict) throw new HubError(409, conflict);
		return file!;
	}

	/**
	 * Deliver the next version of a revision request. Either pass `content` (the
	 * server writes the new file next to the old one) or `existing` (a file the
	 * agent already wrote into the same folder).
	 */
	async submitRevision(
		relPath: string,
		agent: string,
		opts: { content?: Buffer; existing?: string; fileName?: string; ext?: string }
	) {
		const f = this.requireFile(relPath);
		const who = cleanAgent(agent);
		const r = this.reviews.get(f.path) ?? emptyReview();
		if (r.status !== 'revise') throw new HubError(409, `${f.name} is not marked "needs revision"`);
		if (r.revisedAs) throw new HubError(409, `${f.name} was already revised as ${r.revisedAs}`);
		const held = activeClaim(r);
		if (held && held.by !== who) throw new HubError(409, `${f.name} is claimed by "${held.by}"`);

		const dirAbs = path.dirname(this.resolve(f.path)!);
		let newName: string;

		if (opts.existing) {
			const abs = this.resolve(opts.existing.includes('/') ? opts.existing : join(f.dir, opts.existing));
			if (!abs || path.dirname(abs) !== dirAbs) {
				throw new HubError(400, 'The new version must be in the same folder as the original');
			}
			if (!safeStat(abs)?.isFile()) throw new HubError(404, `Not found: ${opts.existing}`);
			newName = path.basename(abs);
		} else {
			if (!opts.content) throw new HubError(400, 'Send the new file content (or name an existing file)');
			const siblings = fs.readdirSync(dirAbs);
			newName = opts.fileName?.trim() || nextVersionName(f.name, siblings, opts.ext?.replace(/^\./, ''));
			if (/[\\/]/.test(newName) || newName.startsWith('.') || assetNameFromMarker(newName)) {
				throw new HubError(400, 'Bad file name');
			}
			const abs = path.join(dirAbs, newName);
			if (fs.existsSync(abs)) throw new HubError(409, `${newName} already exists`);
			const tmp = `${abs}.${process.pid}.${Date.now()}.tmp`;
			await fsp.writeFile(tmp, opts.content);
			await fsp.rename(tmp, abs);
		}
		if (newName === f.name) throw new HubError(400, 'The new version needs a different name');

		const newRel = join(f.dir, newName);
		// Link the new version back first, so it shows up already linked.
		await this.mutate(newRel, (nr) => {
			nr.revisionOf = f.name;
		});
		await this.mutate(f.path, (or) => {
			or.revisedAs = newName;
			or.claim = null;
		});
		return { path: newRel, name: newName };
	}

	// ── WebSocket ───────────────────────────────────────────────────────

	/** Accept a WebSocket only from a signed-in user on this site. */
	handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
		const origin = req.headers.origin;
		let sameSite = true;
		try {
			if (origin) sameSite = new URL(origin).host === req.headers.host;
		} catch {
			sameSite = false;
		}
		const user = getAuth().authenticate(
			(req.headers.authorization as string | undefined) ?? null,
			readCookie(req.headers.cookie, SESSION_COOKIE)
		);
		if (!user || !sameSite) {
			socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
			socket.destroy();
			return;
		}
		this.wss.handleUpgrade(req, socket, head, (ws) => this.wss.emit('connection', ws, req, user.id));
	}

	/** May this socket's user see this message? */
	private allowed(ws: WebSocket, msg: ServerMessage) {
		if (msg.type !== 'file' && msg.type !== 'unlink' && msg.type !== 'dir' && msg.type !== 'unlinkDir') return true;
		const id = this.socketUser.get(ws);
		const user = id ? getAuth().get(id) : null;
		if (!user) return false;
		switch (msg.type) {
			case 'file':
				return canView(user, msg.file.dir);
			case 'unlink':
				return canView(user, dirOf(msg.path));
			case 'dir':
			case 'unlinkDir':
				return dirVisible(user, msg.path);
		}
	}

	private send(ws: WebSocket, msg: ServerMessage) {
		if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
	}

	broadcast(msg: ServerMessage) {
		const data = JSON.stringify(msg);
		for (const ws of this.wss.clients) {
			if (ws.readyState === WebSocket.OPEN && this.allowed(ws, msg)) ws.send(data);
		}
	}

	private broadcastPresence() {
		let n = 0;
		for (const ws of this.wss.clients) if (ws.readyState === WebSocket.OPEN) n++;
		this.broadcast({ type: 'presence', viewers: n });
	}

	async close() {
		clearInterval(this.heartbeat);
		for (const ws of this.wss.clients) ws.terminate();
		this.wss.close();
		await Promise.allSettled(this.writeQueues.values());
		await this.watcher.close();
	}
}

function cleanAgent(agent: string) {
	const a = String(agent ?? '').trim().slice(0, 80);
	if (!a) throw new HubError(400, 'agent is required: a name for whoever is doing the work, e.g. "claude-session-3"');
	return a;
}

function safeStat(abs: string) {
	try {
		return fs.statSync(abs);
	} catch {
		return null;
	}
}

export function getHub(): Hub {
	const g = globalThis as unknown as Record<symbol, Hub | undefined>;
	return (g[HUB_KEY] ??= new Hub(process.env.ASSETS_ROOT || 'assets'));
}
