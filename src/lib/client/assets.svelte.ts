// Browser-side mirror of the server's index, kept live over the WebSocket.
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import type { FileEntry, ServerMessage, Status, TreeSnapshot } from '#lib/types.ts';
import { session } from './session.svelte.ts';

/** Identifies this tab so we can tell our own status changes from other people's. */
const CLIENT_ID = Math.random().toString(36).slice(2, 10);

class AssetStore {
	files = new SvelteMap<string, FileEntry>();
	dirs = new SvelteSet<string>();
	rootName = $state('assets');
	loaded = $state(false);
	connected = $state(false);
	viewers = $state(0);
	/** Files that appeared while this page was open: path → time. */
	arrived = new SvelteMap<string, number>();
	/** Status changes made by someone else: path → time (for a brief highlight). */
	remoteChanges = new SvelteMap<string, number>();

	private ws: WebSocket | null = null;
	private retry = 0;
	private started = false;
	private pingTimer: ReturnType<typeof setInterval> | undefined;
	private retryTimer: ReturnType<typeof setTimeout> | undefined;

	private onVisible = () => {
		// Phones suspend sockets in the background; reconnect as soon as we're visible again.
		if (this.started && document.visibilityState === 'visible' && this.ws?.readyState !== WebSocket.OPEN) {
			this.retry = 0;
			this.connect();
		}
	};

	start() {
		if (this.started) return;
		this.started = true;
		void this.load();
		this.connect();
		document.addEventListener('visibilitychange', this.onVisible);
	}

	/** Signed out: drop the connection and everything we were shown. */
	stop() {
		if (!this.started) return;
		this.started = false;
		document.removeEventListener('visibilitychange', this.onVisible);
		clearTimeout(this.retryTimer);
		clearInterval(this.pingTimer);
		const ws = this.ws;
		this.ws = null;
		ws?.close();
		this.files.clear();
		this.dirs.clear();
		this.arrived.clear();
		this.remoteChanges.clear();
		this.loaded = false;
		this.connected = false;
		this.viewers = 0;
	}

	async load() {
		const res = await fetch('/api/tree', { cache: 'no-store' });
		if (res.status === 401) {
			session.signedOut();
			return;
		}
		if (!res.ok) throw new Error(`tree: ${res.status}`);
		if (!this.started) return;
		const snap: TreeSnapshot = await res.json();
		this.rootName = snap.rootName;

		const seen = new Set<string>();
		for (const f of snap.files) {
			seen.add(f.path);
			const cur = this.files.get(f.path);
			if (!cur || !sameEntry(cur, f)) this.files.set(f.path, f);
			if (this.loaded && !cur) this.arrived.set(f.path, Date.now());
		}
		for (const p of this.files.keys()) if (!seen.has(p)) this.files.delete(p);

		const dirSet = new Set(snap.dirs);
		for (const d of snap.dirs) this.dirs.add(d);
		for (const d of this.dirs) if (!dirSet.has(d)) this.dirs.delete(d);
		this.loaded = true;
	}

	private connect() {
		if (this.ws && this.ws.readyState <= WebSocket.OPEN) return;
		const proto = location.protocol === 'https:' ? 'wss' : 'ws';
		const ws = new WebSocket(`${proto}://${location.host}/ws`);
		this.ws = ws;

		ws.onopen = () => {
			this.connected = true;
			this.retry = 0;
			// Anything could have changed while we were disconnected.
			void this.load();
			clearInterval(this.pingTimer);
			this.pingTimer = setInterval(() => ws.readyState === WebSocket.OPEN && ws.send('ping'), 20_000);
		};
		ws.onmessage = (ev) => {
			if (ev.data === 'pong') return;
			try {
				this.apply(JSON.parse(ev.data) as ServerMessage);
			} catch (e) {
				console.warn('bad message', e);
			}
		};
		ws.onclose = async (ev) => {
			if (this.ws !== ws) return;
			this.connected = false;
			clearInterval(this.pingTimer);
			// Refused or kicked (signed out elsewhere, password changed)? Check before retrying.
			if (ev.code === 4001 || ev.code === 1006) await session.check();
			if (!this.started || session.status !== 'in') return;
			const delay = Math.min(10_000, 500 * 2 ** this.retry++);
			this.retryTimer = setTimeout(() => this.connect(), delay);
		};
		ws.onerror = () => ws.close();
	}

	private apply(msg: ServerMessage) {
		switch (msg.type) {
			case 'hello':
			case 'presence':
				this.viewers = msg.viewers;
				break;
			case 'ready':
				void this.load();
				break;
			case 'auth':
				// An admin changed what we may see or do.
				void session.check().then(() => this.load());
				break;
			case 'file': {
				const prev = this.files.get(msg.file.path);
				this.files.set(msg.file.path, msg.file);
				if (!prev && this.loaded) this.arrived.set(msg.file.path, Date.now());
				// Someone else changed its review: flash it.
				if (prev && msg.by !== CLIENT_ID && reviewChanged(prev, msg.file)) {
					this.remoteChanges.set(msg.file.path, Date.now());
				}
				this.addDirChain(msg.file.dir);
				break;
			}
			case 'unlink':
				this.files.delete(msg.path);
				this.arrived.delete(msg.path);
				break;
			case 'dir':
				this.addDirChain(msg.path);
				break;
			case 'unlinkDir': {
				const prefix = msg.path + '/';
				for (const d of this.dirs) if (d === msg.path || d.startsWith(prefix)) this.dirs.delete(d);
				for (const p of this.files.keys()) if (p.startsWith(prefix)) this.files.delete(p);
				break;
			}
		}
	}

	private addDirChain(dir: string) {
		let cur = dir;
		while (cur && !this.dirs.has(cur)) {
			this.dirs.add(cur);
			const i = cur.lastIndexOf('/');
			cur = i < 0 ? '' : cur.slice(0, i);
		}
	}

	/** POST JSON; on failure undo the optimistic update and tell the user. */
	private async send(method: string, url: string, body: object, path: string, undo?: FileEntry) {
		try {
			const res = await fetch(url, {
				method,
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ ...body, by: CLIENT_ID })
			});
			if (res.status === 401) {
				session.signedOut();
				return false;
			}
			if (!res.ok) throw new Error((await res.json().catch(() => null))?.message || res.statusText);
			const updated = (await res.json().catch(() => null)) as FileEntry | null;
			if (updated?.path === path) this.files.set(path, updated);
			return true;
		} catch (e) {
			if (undo) this.files.set(path, undo);
			console.error(e);
			alert(`Couldn't save the change to ${path}: ${e instanceof Error ? e.message : e}`);
			return false;
		}
	}

	async setStatus(path: string, status: Status | null) {
		const f = this.files.get(path);
		if (!f) return;
		this.files.set(path, {
			...f,
			status,
			statusAt: status ? Date.now() : null,
			claim: status === 'revise' ? f.claim : null
		});
		await this.send('POST', '/api/status', { path, status }, path, f);
	}

	/** Comments always mean "needs revision". */
	async addComment(path: string, text: string) {
		const f = this.files.get(path);
		if (!f || !text.trim()) return false;
		const author = session.user?.username;
		this.files.set(path, {
			...f,
			status: 'revise',
			statusAt: Date.now(),
			revisedAs: null,
			comments: [...f.comments, { text: text.trim(), at: Date.now(), ...(author ? { by: author } : {}) }]
		});
		return this.send('POST', '/api/comment', { path, text }, path, f);
	}

	async deleteComment(path: string, at: number) {
		const f = this.files.get(path);
		if (!f) return;
		this.files.set(path, { ...f, comments: f.comments.filter((c) => c.at !== at) });
		await this.send('DELETE', '/api/comment', { path, at }, path, f);
	}

	/** Reviewer override: take a claim away from an agent. */
	async releaseClaim(path: string) {
		const f = this.files.get(path);
		if (!f) return;
		this.files.set(path, { ...f, claim: null });
		try {
			const res = await fetch('/api/agent/release', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ path, force: true })
			});
			if (!res.ok) throw new Error(await res.text());
		} catch (e) {
			this.files.set(path, f);
			alert(`Couldn't release the claim: ${e instanceof Error ? e.message : e}`);
		}
	}
}

function reviewChanged(a: FileEntry, b: FileEntry) {
	return (
		a.status !== b.status ||
		a.comments.length !== b.comments.length ||
		a.claim?.by !== b.claim?.by ||
		a.revisedAs !== b.revisedAs
	);
}

function sameEntry(a: FileEntry, b: FileEntry) {
	return a.mtime === b.mtime && a.size === b.size && JSON.stringify(a) === JSON.stringify(b);
}

export const assets = new AssetStore();
