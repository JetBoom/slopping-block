// Shared between server and browser.

/**
 * keep   – good, we'll use it
 * revise – needs another version; the comments say what to change
 * bad    – out, don't consider it any more
 * (null) – not reviewed yet
 */
export const STATUSES = ['keep', 'revise', 'bad'] as const;
export type Status = (typeof STATUSES)[number];

export type AssetKind = 'model' | 'audio' | 'image' | 'video' | 'text' | 'blend' | 'other';

export interface Comment {
	text: string;
	/** ms since epoch */
	at: number;
	by?: string;
}

/** An agent has said it is making the next version of this asset. */
export interface Claim {
	by: string;
	at: number;
	expiresAt: number;
}

/** Everything stored in an asset's hidden marker file. */
export interface Review {
	status: Status | null;
	statusAt: number | null;
	comments: Comment[];
	claim: Claim | null;
	/** File name (same folder) of the version made from this one. */
	revisedAs: string | null;
	/** File name (same folder) of the version this one was made from. */
	revisionOf: string | null;
}

export interface FileEntry extends Review {
	/** Path relative to the assets root, always with forward slashes. */
	path: string;
	name: string;
	/** Parent directory relative to root ('' for root). */
	dir: string;
	ext: string;
	kind: AssetKind;
	size: number;
	mtime: number;
}

export const emptyReview = (): Review => ({
	status: null,
	statusAt: null,
	comments: [],
	claim: null,
	revisedAs: null,
	revisionOf: null
});

export function isReviewEmpty(r: Review) {
	return !r.status && !r.comments.length && !r.claim && !r.revisedAs && !r.revisionOf;
}

export function activeClaim(r: Pick<Review, 'claim'>, now = Date.now()): Claim | null {
	return r.claim && r.claim.expiresAt > now ? r.claim : null;
}

/** A revision request nobody has delivered yet. */
export function isOpenRevision(r: Review) {
	return r.status === 'revise' && !r.revisedAs;
}

/** Marker file JSON: dates as ISO strings, fixed key order. */
export function serializeReview(r: Review): string {
	const iso = (ms: number) => new Date(ms).toISOString();
	return (
		JSON.stringify(
			{
				status: r.status,
				updatedAt: r.statusAt ? iso(r.statusAt) : null,
				comments: r.comments.map((c) => (c.by ? { text: c.text, at: iso(c.at), by: c.by } : { text: c.text, at: iso(c.at) })),
				claim: r.claim ? { by: r.claim.by, at: iso(r.claim.at), expiresAt: iso(r.claim.expiresAt) } : null,
				revisedAs: r.revisedAs,
				revisionOf: r.revisionOf
			},
			null,
			2
		) + '\n'
	);
}

/** Parse a marker file. Also accepts the plain-text form (`echo keep > .x.png.status`). */
export function parseReview(raw: string, fallbackTime: number): Review {
	const r = emptyReview();
	const ms = (v: unknown) => {
		const t = typeof v === 'number' ? v : Date.parse(String(v));
		return Number.isFinite(t) ? t : fallbackTime;
	};
	let json: Record<string, unknown> | null = null;
	try {
		const v = JSON.parse(raw);
		if (v && typeof v === 'object') json = v;
		else if (typeof v === 'string') json = { status: v };
	} catch {
		json = { status: raw.trim() };
	}
	if (!json) return r;
	const status = normalizeStatus(json.status);
	r.status = status;
	r.statusAt = status ? ms(json.updatedAt) : null;
	if (Array.isArray(json.comments)) {
		for (const c of json.comments) {
			if (c && typeof c.text === 'string' && c.text.trim()) {
				r.comments.push(
					typeof c.by === 'string' ? { text: c.text, at: ms(c.at), by: c.by } : { text: c.text, at: ms(c.at) }
				);
			}
		}
	} else if (typeof json.comment === 'string' && json.comment.trim()) {
		r.comments.push({ text: json.comment, at: ms(json.updatedAt) });
	}
	const claim = json.claim as Record<string, unknown> | null | undefined;
	if (claim && typeof claim.by === 'string') {
		r.claim = { by: claim.by, at: ms(claim.at), expiresAt: ms(claim.expiresAt) };
	}
	if (typeof json.revisedAs === 'string' && json.revisedAs) r.revisedAs = json.revisedAs;
	if (typeof json.revisionOf === 'string' && json.revisionOf) r.revisionOf = json.revisionOf;
	return r;
}

/** Accept older names: "good" and "approved" mean keep. */
export function normalizeStatus(v: unknown): Status | null {
	if (typeof v !== 'string') return null;
	const s = v.trim().toLowerCase();
	if (s === 'good' || s === 'approved' || s === 'keep') return 'keep';
	if (s === 'revise' || s === 'revision' || s === 'needs-revision' || s === 'needs revision') return 'revise';
	if (s === 'bad' || s === 'reject' || s === 'rejected') return 'bad';
	return null;
}

// ── versions ─────────────────────────────────────────────────────────────
// "crate.glb" is v1 of "crate"; "crate_v2.glb", "crate-v3.glb", "crate.v4.glb" are later ones.

export interface VersionInfo {
	base: string;
	sep: string;
	version: number;
	ext: string;
}

export function parseVersion(name: string): VersionInfo {
	const ext = extOf(name);
	const stem = ext ? name.slice(0, -(ext.length + 1)) : name;
	const m = /^(.+?)([._ -])v(\d+)$/i.exec(stem);
	if (m) return { base: m[1], sep: m[2], version: Number(m[3]), ext };
	return { base: stem, sep: '_', version: 1, ext };
}

/** Files in the same folder whose names differ only by version number are one family. */
export function familyKey(f: Pick<FileEntry, 'dir' | 'name' | 'kind'>) {
	return `${f.dir}\u0000${parseVersion(f.name).base.toLowerCase()}\u0000${f.kind}`;
}

/** Next free versioned name for `name`, given the names already in its folder. */
export function nextVersionName(name: string, siblings: Iterable<string>, ext?: string): string {
	const v = parseVersion(name);
	const base = v.base.toLowerCase();
	let max = v.version;
	for (const s of siblings) {
		const o = parseVersion(s);
		if (o.base.toLowerCase() === base) max = Math.max(max, o.version);
	}
	const e = ext ?? v.ext;
	return `${v.base}${v.sep}v${max + 1}${e ? '.' + e : ''}`;
}

export interface TreeSnapshot {
	rootName: string;
	ready: boolean;
	dirs: string[];
	files: FileEntry[];
}

/** Messages the server pushes over the WebSocket. */
export type ServerMessage =
	| { type: 'hello'; viewers: number }
	| { type: 'ready' }
	| { type: 'presence'; viewers: number }
	/** A file appeared or changed, or its review did (`by` = client id that made the change). */
	| { type: 'file'; file: FileEntry; by?: string }
	| { type: 'unlink'; path: string }
	| { type: 'dir'; path: string }
	| { type: 'unlinkDir'; path: string }
	/** Your permissions changed: re-fetch who you are and what you can see. */
	| { type: 'auth' };

const KINDS: Record<string, AssetKind> = {
	glb: 'model',
	gltf: 'model',
	fbx: 'model',
	obj: 'model',
	stl: 'model',
	ply: 'model',
	dae: 'model',
	'3mf': 'model',
	wav: 'audio',
	mp3: 'audio',
	ogg: 'audio',
	oga: 'audio',
	opus: 'audio',
	flac: 'audio',
	m4a: 'audio',
	aac: 'audio',
	weba: 'audio',
	png: 'image',
	jpg: 'image',
	jpeg: 'image',
	webp: 'image',
	gif: 'image',
	avif: 'image',
	bmp: 'image',
	svg: 'image',
	ico: 'image',
	tga: 'image',
	exr: 'image',
	hdr: 'image',
	mp4: 'video',
	webm: 'video',
	mov: 'video',
	m4v: 'video',
	txt: 'text',
	md: 'text',
	json: 'text',
	yaml: 'text',
	yml: 'text',
	csv: 'text',
	xml: 'text',
	log: 'text',
	blend: 'blend'
};

export function extOf(name: string): string {
	const i = name.lastIndexOf('.');
	return i > 0 ? name.slice(i + 1).toLowerCase() : '';
}

export function kindOf(name: string): AssetKind {
	return KINDS[extOf(name)] ?? 'other';
}

/** Image formats the browser can show in an <img> without help. */
export const NATIVE_IMAGE = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp', 'svg', 'ico']);

export function isStatus(v: unknown): v is Status {
	return typeof v === 'string' && (STATUSES as readonly string[]).includes(v);
}

/** Name of the hidden marker file that stores an asset's status. */
export const MARKER_SUFFIX = '.status';
export function markerName(fileName: string) {
	return `.${fileName}${MARKER_SUFFIX}`;
}
/** If `fileName` is a marker, return the asset file name it belongs to. */
export function assetNameFromMarker(fileName: string): string | null {
	if (!fileName.startsWith('.') || !fileName.endsWith(MARKER_SUFFIX)) return null;
	const inner = fileName.slice(1, -MARKER_SUFFIX.length);
	return inner.length ? inner : null;
}

export function fileUrl(f: Pick<FileEntry, 'path' | 'mtime'>) {
	return `/api/file/${f.path.split('/').map(encodeURIComponent).join('/')}?v=${Math.round(f.mtime)}`;
}
