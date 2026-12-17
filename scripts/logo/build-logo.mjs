// Builds The Slopping Block logo, favicon and home-screen icon.
//
//   node scripts/logo/build-logo.mjs [--preview <dir>]
//
// The scene is pixel art on a 64×40 grid (drawn from pixel maps and simple
// shapes below), emitted as crisp SVG rects. The wordmark is Comic Neue Bold
// turned into paths with opentype.js, so the slime drips can hang from the real
// bottoms of the letters.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import otDefault, * as otNs from 'opentype.js';

const ot = otNs.parse ? otNs : otDefault;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const previewDir = process.argv.includes('--preview') ? process.argv[process.argv.indexOf('--preview') + 1] : null;

// ── palette ──────────────────────────────────────────────────────────────
const PAL = {
	K: '#211f1b', // outline
	O: '#d97757', // Claude orange
	o: '#b5583a', // orange shade
	h: '#f0a587', // orange highlight
	C: '#f0eee6', // cream
	c: '#cfc8b6', // cream shade
	V: '#2c2a26', // visor
	G: '#a9a49a', // metal
	g: '#77726a', // metal shade
	W: '#faf9f5', // paper
	w: '#e4dfd2', // paper edge
	l: '#bdb6a6', // paper bundle line
	D: '#9a6a47', // desk
	d: '#714629', // desk shade
	e: '#be8a63', // desk highlight
	S: '#f3c8a2', // skin
	s: '#d69d77', // skin shade
	B: '#3a4254', // suit sleeve
	b: '#56607a', // sleeve highlight
	X: '#ffffff', // shirt cuff
	x: '#d9dde6', // cuff shade
	R: '#ef3b3b', // anger red
	r: '#a81f2a', // anger dark
	A: '#8fd0ff', // sweat
	Y: '#f3c44f', // pencil
	y: '#c7952c', // pencil shade
	P: '#3b3833', // pencil lead
	M: '#3d3831', // wall
	m: '#45403868', // wall stripe (placeholder, replaced below)
	F: '#2c2925', // floor
	f: '#34302b' // floor board line
};
PAL.m = '#443f37';

const W = 64;
const H = 40;
const grid = Array.from({ length: H }, () => Array(W).fill(null));
const set = (x, y, c) => {
	if (c && x >= 0 && x < W && y >= 0 && y < H) grid[y][x] = c;
};

function sprite(x0, y0, rows) {
	const w = rows[0].length;
	rows.forEach((row, y) => {
		if (row.length !== w) throw new Error(`sprite row ${y} is ${row.length} wide, expected ${w}: ${row}`);
		[...row].forEach((ch, x) => {
			if (ch === '.') return;
			if (!PAL[ch]) throw new Error(`no palette entry for "${ch}"`);
			set(x0 + x, y0 + y, ch);
		});
	});
}

/** Rasterize a shape (pixel-center test) into a mask, then paint it with an outline. */
function shape(test, paint, { outline = 'K' } = {}) {
	const mask = Array.from({ length: H }, (_, y) => Array.from({ length: W }, (_, x) => test(x + 0.5, y + 0.5)));
	if (outline) {
		for (let y = 0; y < H; y++)
			for (let x = 0; x < W; x++) {
				if (mask[y][x]) continue;
				const n = [
					[1, 0],
					[-1, 0],
					[0, 1],
					[0, -1]
				].some(([dx, dy]) => mask[y + dy]?.[x + dx]);
				if (n) set(x, y, outline);
			}
	}
	for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mask[y][x]) set(x, y, paint(x, y, mask));
	return mask;
}

const capsule = (ax, ay, bx, by, r) => (px, py) => {
	const dx = bx - ax;
	const dy = by - ay;
	const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
	return Math.hypot(px - (ax + t * dx), py - (ay + t * dy)) <= r;
};
const ellipse = (cx, cy, rx, ry) => (px, py) => ((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2 <= 1;
const union =
	(...fs) =>
	(x, y) =>
		fs.some((f) => f(x, y));
/** Shade from a highlight edge (top-left) to a shadow edge (bottom-right) of a mask. */
const lit = (base, hi, lo) => (x, y, m) => {
	if (!m[y - 1]?.[x] || !m[y]?.[x - 1]) return hi;
	if (!m[y + 1]?.[x] || !m[y]?.[x + 1]) return lo;
	return base;
};

// ── scene ────────────────────────────────────────────────────────────────

// A teetering stack of paper. i = 0 is the bottom sheet.
function paperStack(x, bottom, count, width, wobble, lean, seed) {
	let top = bottom;
	for (let i = 0; i < count; i++) {
		const y = bottom - i;
		top = y;
		const off = Math.round(lean * i + wobble * Math.sin(i * 0.55 + seed));
		const stickL = (i * 7 + seed * 3) % 9 === 0 ? 1 : 0;
		const stickR = (i * 5 + seed) % 7 === 0 ? 1 : 0;
		const x0 = x + off - stickL;
		const x1 = x + off + width - 1 + stickR;
		set(x0, y, 'K');
		set(x1, y, 'K');
		const bundle = i % 9 === 4;
		for (let xx = x0 + 1; xx < x1; xx++) set(xx, y, bundle ? 'l' : i % 2 ? 'W' : 'w');
		if (stickL) set(x0 + 1, y, 'W');
		if (stickR) set(x1 - 1, y, 'W');
	}
	return top;
}

// Back wall with faint panelling, and a floor
for (let y = 0; y < H; y++)
	for (let x = 0; x < W; x++) set(x, y, y >= 36 ? (y === 36 ? 'f' : 'F') : x % 8 === 3 ? 'm' : 'M');

// Desk
shape(
	(px, py) => (px > 2 && px < 62 && py > 28 && py < 38) || ((px > 4 && px < 7) || (px > 57 && px < 60)) && py > 37,
	(x, y) => {
		if (y === 28) return 'e';
		if (y === 29) return 'D';
		if (y === 30) return 'd';
		if (y >= 38) return 'd';
		if (y === 37) return 'd';
		// drawer outlines
		const inDrawer = (x0, x1) => x >= x0 && x <= x1 && y >= 32 && y <= 35;
		const edge = (x0, x1) => inDrawer(x0, x1) && (x === x0 || x === x1 || y === 32 || y === 35);
		if (edge(6, 19) || edge(44, 57)) return 'd';
		if ((x === 12 || x === 13 || x === 50 || x === 51) && y === 33) return 'G';
		return 'D';
	}
);

// Robot (20 wide). Placed so its torso disappears behind the desk.
const RX = 23;
const RY = 3;
sprite(RX, RY, [
	'........KKKK........',
	'.......KhhOoK.......',
	'.......KOOooK.......',
	'........KKKK........',
	'.........KK.........',
	'..KKKKKKKKKKKKKKKK..',
	'..KhhhhhhhhhhhhhOK..',
	'..KhKKKKKKKKKKKKoK..',
	'.KKOKVVVVVVVVVVKoKK.',
	'KGKOKVVVVVVVVVVKoKGK',
	'KgKOKVCCVVVVCCVKoKgK',
	'.KKOKKKKKKKKKKKKoKK.',
	'..KOOOgOgOgOgOOOoK..',
	'..KooooooooooooooK..',
	'..KKKKKKKKKKKKKKKK..',
	'........KGGK........',
	'...KKKKKKKKKKKKKK...',
	'..KhOOOOOOOOOOOOoK..',
	'..KOOOOKCCCCKOOOoK..',
	'..KOOOOKCOOCKOOOoK..',
	'..KOOOOKKKKKKOOOoK..',
	'..KOOOOOOOOOOOOOoK..',
	'..KooooooooooooooK..',
	'..KooooooooooooooK..',
	'..KooooooooooooooK..',
	'..KooooooooooooooK..'
]);
// Desk top edge goes back over the robot's lap.
for (let x = 3; x < 62; x++) set(x, 28, 'e');
for (let x = 3; x < 62; x++) set(x, 27, 'K');

// The sheet he's working on
for (let x = 28; x <= 39; x++) {
	set(x, 28, 'W');
	set(x, 29, x % 3 === 0 ? 'l' : 'w');
}
set(27, 28, 'K');
set(40, 28, 'K');

// Arms reaching down to the paper; hands on it, one holding a pencil.
shape(capsule(25.2, 21.5, 27.6, 26.2, 1.25), lit('G', 'G', 'g'));
shape(capsule(41.8, 21.5, 39.4, 26.2, 1.25), lit('G', 'G', 'g'));
shape(capsule(41.3, 23.0, 38.2, 28.2, 0.75), (x, y) => (y >= 27 ? 'P' : (x + y) % 2 ? 'Y' : 'y'));
shape(ellipse(28.4, 27.6, 2.1, 1.35), lit('O', 'h', 'o'));
shape(ellipse(38.8, 27.6, 2.1, 1.35), lit('O', 'h', 'o'));

// Paper: a comically tall stack running off the top, and a smaller one.
paperStack(5, 26, 27, 14, 1.2, 0.1, 0);
const smallTop = paperStack(45, 26, 3, 9, 0.4, 0.0, 2);
for (let x = 46; x <= 52; x++) set(x, smallTop - 1, 'K');

// Wall clock: quarter to midnight
sprite(38, 1, ['..KKK..', '.KCKCK.', 'KCCKCCK', 'KCKKCCK', 'KCCCCCK', '.KCCCK.', '..KKK..']);
paperStack(3, 26, 4, 9, 0.3, 0, 5);
for (let x = 4; x <= 10; x++) set(x, 22, 'K');

// Sweat drop
sprite(RX + 20, RY + 7, ['.K.', 'KAK', 'KAK', '.K.']);

// The overseer's hand: sleeve and cuff from the top-right corner, index finger
// jabbing down-left at the robot.
// Points within r of the arm's axis, between s0 and s1 px back from the fist.
const armBand = (r, s0, s1) => (px, py) => {
	const [ax, ay, bx, by] = [70, -8, 51.6, 9.9];
	const len = Math.hypot(ax - bx, ay - by);
	const ux = (ax - bx) / len;
	const uy = (ay - by) / len;
	const s = (px - bx) * ux + (py - by) * uy;
	const d = Math.abs((px - bx) * uy - (py - by) * ux);
	return s >= s0 && s < s1 && d <= r;
};
shape(armBand(3.8, 7.2, 40), (x, y, m) => (!m[y - 1]?.[x] || !m[y]?.[x - 1] ? 'b' : 'B'));
shape(armBand(4.1, 4.6, 7.2), lit('X', 'X', 'x'));
const fist = union(ellipse(51.6, 9.9, 3.3, 2.8), capsule(53.6, 8.1, 50.6, 11.1, 2.2));
shape(fist, lit('S', 'S', 's'));
shape(capsule(49.0, 12.0, 45.4, 15.6, 1.1), lit('S', 'S', 's'));
// thumb tucked over the fist, knuckle creases
set(53, 11, 's');
set(52, 12, 's');
set(50, 8, 's');
set(52, 8, 's');

// Anime anger mark: four rounded corners pointing at the centre.
{
	const mark = [
		'...RR..RR...',
		'...RR..RR...',
		'..RRR..RRR..',
		'RRRR....RRRR',
		'RRR......RRR',
		'............',
		'............',
		'RRR......RRR',
		'RRRR....RRRR',
		'..RRR..RRR..',
		'...RR..RR...',
		'...RR..RR...'
	];
	const mx = 52;
	const my = 12;
	mark.forEach((row, y) =>
		[...row].forEach((ch, x) => {
			if (ch !== 'R') return;
			const below = mark[y + 1]?.[x] === 'R';
			set(mx + x, my + y, below ? 'R' : 'r');
		})
	);
}

// ── emit the pixel layer as SVG rects (runs merged per row) ──────────────
function pixelRects(g, scale, x0 = 0, y0 = 0, rows = g.length, cols = g[0].length) {
	const out = [];
	for (let y = y0; y < y0 + rows; y++) {
		let x = x0;
		while (x < x0 + cols) {
			const c = g[y][x];
			if (!c) {
				x++;
				continue;
			}
			let x2 = x;
			while (x2 + 1 < x0 + cols && g[y][x2 + 1] === c) x2++;
			out.push(
				`<rect x="${(x - x0) * scale}" y="${(y - y0) * scale}" width="${(x2 - x + 1) * scale}" height="${scale}" fill="${PAL[c]}"/>`
			);
			x = x2 + 1;
		}
	}
	return out.join('');
}

// ── wordmark ─────────────────────────────────────────────────────────────
const fontBuf = fs.readFileSync(
	path.join(ROOT, 'node_modules/@fontsource/comic-neue/files/comic-neue-latin-700-normal.woff')
);
const font = ot.parse(fontBuf.buffer.slice(fontBuf.byteOffset, fontBuf.byteOffset + fontBuf.byteLength));

const S = 4; // scene pixel size in SVG units
const VW = W * S; // 256
const n = (v) => +v.toFixed(2);

function glyphs(text, x, baseline, size, tracking = 0) {
	const list = [];
	let i = 0;
	font.forEachGlyph(text, x, baseline, size, { kerning: true }, (g, gx, gy, gs) => {
		const p = g.getPath(gx + i * tracking, gy, gs);
		list.push({ ch: text[i], path: p, d: p.toPathData(2), box: p.getBoundingBox() });
		i++;
	});
	return list.filter((g) => g.ch !== ' ');
}

/** Points on a glyph outline, flattened. */
function outlineSegments(p) {
	const segs = [];
	let sx = 0;
	let sy = 0;
	let cx = 0;
	let cy = 0;
	for (const c of p.commands) {
		if (c.type === 'M') {
			sx = cx = c.x;
			sy = cy = c.y;
		} else if (c.type === 'L') {
			segs.push([cx, cy, c.x, c.y]);
			cx = c.x;
			cy = c.y;
		} else if (c.type === 'Q' || c.type === 'C') {
			const N = 12;
			let px = cx;
			let py = cy;
			for (let k = 1; k <= N; k++) {
				const t = k / N;
				const u = 1 - t;
				let x;
				let y;
				if (c.type === 'Q') {
					x = u * u * cx + 2 * u * t * c.x1 + t * t * c.x;
					y = u * u * cy + 2 * u * t * c.y1 + t * t * c.y;
				} else {
					x = u * u * u * cx + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x;
					y = u * u * u * cy + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t * t * t * c.y;
				}
				segs.push([px, py, x, y]);
				px = x;
				py = y;
			}
			cx = c.x;
			cy = c.y;
		} else if (c.type === 'Z') {
			segs.push([cx, cy, sx, sy]);
			cx = sx;
			cy = sy;
		}
	}
	return segs;
}

/** Lowest outline point of a glyph at x (SVG y grows downward). */
function bottomAt(g, x) {
	let best = -Infinity;
	for (const [x1, y1, x2, y2] of (g.segs ??= outlineSegments(g.path))) {
		if ((x1 <= x && x <= x2) || (x2 <= x && x <= x1)) {
			const y = x1 === x2 ? Math.max(y1, y2) : y1 + ((x - x1) / (x2 - x1)) * (y2 - y1);
			best = Math.max(best, y);
		}
	}
	return best;
}

/** The lowest point of the glyph within a horizontal slice of its box. */
function lowestIn(g, from, to) {
	const { x1, x2 } = g.box;
	let bx = x1;
	let by = -Infinity;
	for (let x = x1 + (x2 - x1) * from; x <= x1 + (x2 - x1) * to; x += 0.25) {
		const y = bottomAt(g, x);
		if (y > by) {
			by = y;
			bx = x;
		}
	}
	return [bx, by];
}

function drip(x, y, len, w) {
	const r = w * 0.72;
	const top = y - 4;
	const neck = y + len - r * 1.6;
	const c = y + len;
	return [
		`M${n(x - w / 2 - 2.2)} ${n(top)}`,
		`Q${n(x - w / 2)} ${n(y)} ${n(x - w / 2)} ${n(y + 2.5)}`,
		`L${n(x - w / 2)} ${n(neck)}`,
		`C${n(x - w / 2)} ${n(neck + r * 0.6)} ${n(x - r)} ${n(c - r * 0.7)} ${n(x - r)} ${n(c)}`,
		`A${n(r)} ${n(r)} 0 0 0 ${n(x + r)} ${n(c)}`,
		`C${n(x + r)} ${n(c - r * 0.7)} ${n(x + w / 2)} ${n(neck + r * 0.6)} ${n(x + w / 2)} ${n(neck)}`,
		`L${n(x + w / 2)} ${n(y + 2.5)}`,
		`Q${n(x + w / 2)} ${n(y)} ${n(x + w / 2 + 2.2)} ${n(top)}`,
		'Z'
	].join(' ');
}
const droplet = (x, y, r) =>
	`M${n(x)} ${n(y - r * 1.5)} C${n(x + r * 0.4)} ${n(y - r * 0.9)} ${n(x + r)} ${n(y - r * 0.4)} ${n(x + r)} ${n(y)} A${n(r)} ${n(r)} 0 0 1 ${n(x - r)} ${n(y)} C${n(x - r)} ${n(y - r * 0.4)} ${n(x - r * 0.4)} ${n(y - r * 0.9)} ${n(x)} ${n(y - r * 1.5)} Z`;

// Main words, fitted to the width.
const MAIN = 'Slopping Block';
const mainWidth = VW - 22;
const mainSize = (mainWidth / font.getAdvanceWidth(MAIN, 100)) * 100;
const baseline = 182;
const mainX = (VW - font.getAdvanceWidth(MAIN, mainSize)) / 2;
const main = glyphs(MAIN, mainX, baseline, mainSize);
const the = glyphs('The', 8, 150, mainSize * 0.5);

// Drips: [glyph index in MAIN without spaces, slice from, slice to, length, width]
const DRIPS = [
	[0, 0.3, 0.7, 13, 5.2], // S
	[3, 0, 0.35, 16, 4.6], // p (descender)
	[5, 0, 1, 8, 4.2], // i
	[6, 0.6, 1, 12, 4.6], // n
	[7, 0.2, 0.8, 7, 4.4], // g
	[8, 0, 0.35, 18, 5.4], // B
	[12, 0.6, 1, 10, 4.4] // k
];
const drips = [];
const drops = [];
for (const [gi, a, b, len, w] of DRIPS) {
	const [x, y] = lowestIn(main[gi], a, b);
	drips.push(drip(x, y, len, w));
	if (len >= 12) drops.push(droplet(x + 0.4, y + len + w * 1.9, w * 0.42));
}

// Glossy highlights on a few letters
const shines = [0, 2, 6, 8, 10].map((gi) => {
	const { x1, y1, x2 } = main[gi].box;
	return `<ellipse cx="${n(x1 + (x2 - x1) * 0.3)}" cy="${n(y1 + 4)}" rx="${n((x2 - x1) * 0.14)}" ry="1.6" transform="rotate(-20 ${n(x1 + (x2 - x1) * 0.3)} ${n(y1 + 4)})"/>`;
});

const theAngle = -9;
const theBox = { x: 8, y: 150 };
const slime = [...main.map((g) => g.d), ...drips, ...drops];

// Tagline, as a rubber stamp
const TAG = 'MAKE NO MISTAKES';
const tagSize = 12.5;
const tagTracking = 1.6;
const tagWidth = font.getAdvanceWidth(TAG, tagSize) + tagTracking * (TAG.length - 1);
const tagBase = 223;
const tagX = (VW - tagWidth) / 2;
const tag = glyphs(TAG, tagX, tagBase, tagSize, tagTracking);
const stampPad = { x: 8, y: 6 };
const stamp = {
	x: tagX - stampPad.x,
	y: tagBase - tagSize * 0.72 - stampPad.y,
	w: tagWidth + stampPad.x * 2,
	h: tagSize * 0.72 + stampPad.y * 2
};
// Speckle so it reads as ink, not a font (deterministic).
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const speckles = Array.from({ length: 55 }, () => {
	const x = stamp.x + rnd() * stamp.w;
	const y = stamp.y + rnd() * stamp.h;
	return `<circle cx="${n(x)}" cy="${n(y)}" r="${n(0.35 + rnd() * 0.75)}"/>`;
}).join('');

const VH = 238;
const logoSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VW} ${VH}" role="img" aria-labelledby="t">
<title id="t">The Slopping Block — Make no mistakes</title>
<defs>
<linearGradient id="slime" gradientUnits="userSpaceOnUse" x1="0" y1="${baseline - mainSize * 0.72}" x2="0" y2="${baseline + 22}">
<stop offset="0" stop-color="#c6f56b"/><stop offset="0.45" stop-color="#7ed63a"/><stop offset="1" stop-color="#3f9a1c"/>
</linearGradient>
<mask id="ink"><rect x="0" y="0" width="${VW}" height="${VH}" fill="#fff"/><g fill="#000">${speckles}</g></mask>
</defs>
<clipPath id="frame"><rect width="${VW}" height="${H * S}" rx="12"/></clipPath>
<g shape-rendering="crispEdges" clip-path="url(#frame)">${pixelRects(grid, S)}</g>
<g transform="rotate(${theAngle} ${theBox.x} ${theBox.y})">
<g fill="#0e1f08" stroke="#0e1f08" stroke-width="5" stroke-linejoin="round" transform="translate(1.5 2)" opacity="0.55">${the.map((g) => `<path d="${g.d}"/>`).join('')}</g>
<g fill="none" stroke="#10260a" stroke-width="4.5" stroke-linejoin="round">${the.map((g) => `<path d="${g.d}"/>`).join('')}</g>
<g fill="#f0eee6">${the.map((g) => `<path d="${g.d}"/>`).join('')}</g>
</g>
<g fill="#0e1f08" stroke="#0e1f08" stroke-width="5" stroke-linejoin="round" transform="translate(2 2.5)" opacity="0.55">${slime.map((d) => `<path d="${d}"/>`).join('')}</g>
<g fill="none" stroke="#10260a" stroke-width="5" stroke-linejoin="round">${slime.map((d) => `<path d="${d}"/>`).join('')}</g>
<g fill="url(#slime)">${slime.map((d) => `<path d="${d}"/>`).join('')}</g>
<g fill="#f2ffd9" opacity="0.75">${shines.join('')}</g>
<g mask="url(#ink)" transform="rotate(-3 ${n(VW / 2)} ${n(tagBase - 4)})" fill="#e5484d">
<rect x="${n(stamp.x)}" y="${n(stamp.y)}" width="${n(stamp.w)}" height="${n(stamp.h)}" rx="3" fill="none" stroke="#e5484d" stroke-width="2"/>
${tag.map((g) => `<path d="${g.d}"/>`).join('')}
</g>
</svg>
`;

// ── favicon: the robot's head ────────────────────────────────────────────
const head = { x: RX, y: RY, w: 20, h: 15 };
const favScale = 1;
const pad = 3;
const favSize = head.w + pad * 2;
const favSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${favSize} ${favSize}" shape-rendering="crispEdges">
<rect width="${favSize}" height="${favSize}" rx="5" fill="${PAL.M}"/>
<g transform="translate(${pad} ${pad + (head.w - head.h) / 2})">${pixelRects(headOnly(), favScale, head.x, head.y, head.h, head.w)}</g>
</svg>
`;

/** The scene grid with everything but the robot's head removed. */
function headOnly() {
	const g = Array.from({ length: H }, () => Array(W).fill(null));
	const rows = [
		'........KKKK........',
		'.......KhhOoK.......',
		'.......KOOooK.......',
		'........KKKK........',
		'.........KK.........',
		'..KKKKKKKKKKKKKKKK..',
		'..KhhhhhhhhhhhhhOK..',
		'..KhKKKKKKKKKKKKoK..',
		'.KKOKVVVVVVVVVVKoKK.',
		'KGKOKVVVVVVVVVVKoKGK',
		'KgKOKVCCVVVVCCVKoKgK',
		'.KKOKKKKKKKKKKKKoKK.',
		'..KOOOgOgOgOgOOOoK..',
		'..KooooooooooooooK..',
		'..KKKKKKKKKKKKKKKK..'
	];
	rows.forEach((row, y) => [...row].forEach((ch, x) => ch !== '.' && (g[RY + y][RX + x] = ch)));
	return g;
}

// ── PNG writer (for the iOS home-screen icon and previews) ───────────────
const CRC = new Int32Array(256).map((_, n) => {
	let c = n;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c;
});
function crc32(buf) {
	let c = -1;
	for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
	return (c ^ -1) >>> 0;
}
function png(w, h, rgba) {
	const chunk = (type, data) => {
		const len = Buffer.alloc(4);
		len.writeUInt32BE(data.length);
		const td = Buffer.concat([Buffer.from(type), data]);
		const crc = Buffer.alloc(4);
		crc.writeUInt32BE(crc32(td));
		return Buffer.concat([len, td, crc]);
	};
	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(w, 0);
	ihdr.writeUInt32BE(h, 4);
	ihdr[8] = 8;
	ihdr[9] = 6;
	const raw = Buffer.alloc((w * 4 + 1) * h);
	for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
	return Buffer.concat([
		Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
		chunk('IHDR', ihdr),
		chunk('IDAT', zlib.deflateSync(raw)),
		chunk('IEND', Buffer.alloc(0))
	]);
}
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
function rasterPng(g, scale, bg, x0 = 0, y0 = 0, cols = W, rows = H, size = null, offX = 0, offY = 0) {
	const w = size ?? cols * scale;
	const h = size ?? rows * scale;
	const buf = Buffer.alloc(w * h * 4);
	const [br, bgc, bb] = bg ? hex(bg) : [0, 0, 0];
	for (let i = 0; i < w * h; i++) buf.set([br, bgc, bb, bg ? 255 : 0], i * 4);
	for (let y = 0; y < rows; y++)
		for (let x = 0; x < cols; x++) {
			const c = g[y0 + y]?.[x0 + x];
			if (!c) continue;
			const [r, gg, b] = hex(PAL[c]);
			for (let yy = 0; yy < scale; yy++)
				for (let xx = 0; xx < scale; xx++) {
					const px = offX + x * scale + xx;
					const py = offY + y * scale + yy;
					if (px < w && py < h) buf.set([r, gg, b, 255], (py * w + px) * 4);
				}
		}
	return png(w, h, buf);
}

// ── write ────────────────────────────────────────────────────────────────
const assets = path.join(ROOT, 'src/lib/assets');
fs.writeFileSync(path.join(assets, 'logo.svg'), logoSvg);
fs.writeFileSync(path.join(assets, 'favicon.svg'), favSvg);
// iOS ignores SVG touch icons: 180×180 PNG, head at 7× on the dark tile.
const touchScale = 7;
fs.writeFileSync(
	path.join(ROOT, 'static/apple-touch-icon.png'),
	rasterPng(headOnly(), touchScale, PAL.M, RX, RY, head.w, head.h, 180, Math.round((180 - head.w * touchScale) / 2), Math.round((180 - head.h * touchScale) / 2))
);
if (previewDir) {
	fs.mkdirSync(previewDir, { recursive: true });
	fs.writeFileSync(path.join(previewDir, 'scene.png'), rasterPng(grid, 8, '#18181b'));
}
console.log(`logo.svg (${(logoSvg.length / 1024).toFixed(1)} KB), favicon.svg, apple-touch-icon.png written; title size ${mainSize.toFixed(1)}`);
