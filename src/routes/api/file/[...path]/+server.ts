import fs from 'node:fs';
import { Readable } from 'node:stream';
import { error } from '@sveltejs/kit';
import { getHub } from '#lib/server/hub.ts';
import { requireView } from '#lib/server/guard.ts';
import { extOf } from '#lib/types.ts';
import type { RequestHandler } from './$types';

const MIME: Record<string, string> = {
	glb: 'model/gltf-binary',
	gltf: 'model/gltf+json',
	bin: 'application/octet-stream',
	fbx: 'application/octet-stream',
	obj: 'text/plain; charset=utf-8',
	mtl: 'text/plain; charset=utf-8',
	stl: 'model/stl',
	ply: 'application/octet-stream',
	dae: 'model/vnd.collada+xml',
	'3mf': 'model/3mf',
	wav: 'audio/wav',
	mp3: 'audio/mpeg',
	ogg: 'audio/ogg',
	oga: 'audio/ogg',
	opus: 'audio/ogg',
	flac: 'audio/flac',
	m4a: 'audio/mp4',
	aac: 'audio/aac',
	weba: 'audio/webm',
	png: 'image/png',
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg',
	webp: 'image/webp',
	gif: 'image/gif',
	avif: 'image/avif',
	bmp: 'image/bmp',
	ico: 'image/x-icon',
	// SVGs are served as images only; see the CSP header below.
	svg: 'image/svg+xml',
	tga: 'application/octet-stream',
	exr: 'application/octet-stream',
	hdr: 'application/octet-stream',
	ktx2: 'image/ktx2',
	mp4: 'video/mp4',
	m4v: 'video/mp4',
	webm: 'video/webm',
	mov: 'video/quicktime',
	txt: 'text/plain; charset=utf-8',
	md: 'text/plain; charset=utf-8',
	log: 'text/plain; charset=utf-8',
	csv: 'text/plain; charset=utf-8',
	json: 'application/json; charset=utf-8',
	yaml: 'text/plain; charset=utf-8',
	yml: 'text/plain; charset=utf-8',
	xml: 'text/plain; charset=utf-8'
};

export const GET: RequestHandler = ({ params, request, url, locals }) => {
	const hub = getHub();
	const abs = hub.resolve(requireView(locals.user, params.path));
	if (!abs) error(400, 'Bad path');

	let stat: fs.Stats;
	try {
		stat = fs.statSync(abs);
	} catch {
		error(404, 'Not found');
	}
	if (!stat.isFile()) error(404, 'Not found');

	const etag = `W/"${stat.size.toString(16)}-${Math.round(stat.mtimeMs).toString(16)}"`;
	const headers = new Headers({
		'content-type': MIME[extOf(abs)] ?? 'application/octet-stream',
		'accept-ranges': 'bytes',
		etag,
		'last-modified': stat.mtime.toUTCString(),
		// Asset URLs carry ?v=<mtime>, so a changed file gets a new URL.
		'cache-control': url.searchParams.has('v')
			? 'private, max-age=31536000, immutable'
			: 'no-cache',
		// Asset files are untrusted: never let one run script on this origin.
		'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
		'x-content-type-options': 'nosniff'
	});
	if (url.searchParams.has('download')) {
		headers.set(
			'content-disposition',
			`attachment; filename*=UTF-8''${encodeURIComponent(abs.split(/[\\/]/).pop()!)}`
		);
	}

	if (request.headers.get('if-none-match') === etag) {
		return new Response(null, { status: 304, headers });
	}

	const size = stat.size;
	const range = request.headers.get('range');
	if (range) {
		const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
		let start = m && m[1] !== '' ? Number(m[1]) : NaN;
		let end = m && m[2] !== '' ? Number(m[2]) : NaN;
		if (m && m[1] === '' && m[2] !== '') {
			// suffix range: last N bytes
			start = Math.max(0, size - Number(m[2]));
			end = size - 1;
		} else if (Number.isNaN(end)) {
			end = size - 1;
		}
		if (!m || Number.isNaN(start) || start > end || start >= size) {
			headers.set('content-range', `bytes */${size}`);
			return new Response(null, { status: 416, headers });
		}
		end = Math.min(end, size - 1);
		headers.set('content-range', `bytes ${start}-${end}/${size}`);
		headers.set('content-length', String(end - start + 1));
		if (request.method === 'HEAD') return new Response(null, { status: 206, headers });
		return new Response(stream(abs, start, end), { status: 206, headers });
	}

	headers.set('content-length', String(size));
	if (request.method === 'HEAD' || size === 0) return new Response(null, { status: 200, headers });
	return new Response(stream(abs, 0, size - 1), { status: 200, headers });
};

function stream(abs: string, start: number, end: number) {
	return Readable.toWeb(fs.createReadStream(abs, { start, end })) as ReadableStream;
}
