#!/usr/bin/env node
// Generate seamless (tileable) 512x512 RGB PNG game textures.
// No dependencies: the PNG encoder below uses node:zlib deflateSync + a CRC32 table.
// Deterministic (seeded hashes / PRNG), so reruns produce identical bytes.
//
//   node scripts/samples/textures.mjs
//
// Outputs (relative to the project root):
//   samples/textures/bricks.png       red running-bond bricks, mortar, per-brick variation
//   samples/textures/wood_planks.png  horizontal planks with grain, seams and knots
//   samples/textures/grass_noise.png  tileable fBm value noise + painted grass blades

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT_DIR = join(ROOT, 'samples', 'textures');
const SIZE = 512;

// ---------------------------------------------------------------------------
// PNG encoder (8-bit RGB, color type 2)
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData), 0);
  return Buffer.concat([len, typeAndData, crc]);
}

/** rgb: Uint8Array of width*height*3 */
function encodePng(width, height, rgb) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: truecolor RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter method
  ihdr[12] = 0; // no interlace
  // Each scanline: filter byte (1 = Sub) + pixels. Sub filter compresses noise a bit better.
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const o = y * (stride + 1);
    raw[o] = 1;
    for (let x = 0; x < stride; x++) {
      const cur = rgb[y * stride + x];
      const left = x >= 3 ? rgb[y * stride + x - 3] : 0;
      raw[o + 1 + x] = (cur - left) & 0xff;
    }
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// Noise helpers (all periodic over the tile so output is seamless)
// ---------------------------------------------------------------------------

function hash2(x, y, seed) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const mod = (a, n) => ((a % n) + n) % n;
const smooth = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothstep = (e0, e1, x) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

/**
 * Periodic value noise. (px, py) in pixels; the lattice has cx x cy cells across the
 * tile, so the result repeats exactly every SIZE pixels in both directions.
 */
function vnoise(px, py, cx, cy, seed) {
  const x = (px / SIZE) * cx;
  const y = (py / SIZE) * cy;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = smooth(x - x0);
  const ty = smooth(y - y0);
  const ix0 = mod(x0, cx), ix1 = mod(x0 + 1, cx);
  const iy0 = mod(y0, cy), iy1 = mod(y0 + 1, cy);
  const a = hash2(ix0, iy0, seed);
  const b = hash2(ix1, iy0, seed);
  const c = hash2(ix0, iy1, seed);
  const d = hash2(ix1, iy1, seed);
  return lerp(lerp(a, b, tx), lerp(c, d, tx), ty);
}

/** Periodic fBm in [0,1]. Cell counts double per octave (stays periodic). */
function fbm(px, py, cx, cy, octaves, seed, gain = 0.5) {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * vnoise(px, py, cx << o, cy << o, seed + o * 101);
    norm += amp;
    amp *= gain;
  }
  return sum / norm;
}

class Canvas {
  constructor(size) {
    this.size = size;
    this.data = new Float32Array(size * size * 3);
  }
  set(x, y, r, g, b) {
    const i = (y * this.size + x) * 3;
    this.data[i] = r;
    this.data[i + 1] = g;
    this.data[i + 2] = b;
  }
  /** Alpha-blend a color into a wrapped pixel. */
  blend(x, y, r, g, b, a) {
    const s = this.size;
    const i = (mod(Math.round(y), s) * s + mod(Math.round(x), s)) * 3;
    this.data[i] += (r - this.data[i]) * a;
    this.data[i + 1] += (g - this.data[i + 1]) * a;
    this.data[i + 2] += (b - this.data[i + 2]) * a;
  }
  toBytes() {
    const out = new Uint8Array(this.data.length);
    for (let i = 0; i < this.data.length; i++) out[i] = Math.max(0, Math.min(255, Math.round(this.data[i])));
    return out;
  }
}

// ---------------------------------------------------------------------------
// Bricks
// ---------------------------------------------------------------------------

function bricks() {
  const c = new Canvas(SIZE);
  const cols = 4; // bricks per row
  const rows = 10; // must be even for the running-bond offset to tile
  const bw = SIZE / cols; // 128
  const bh = SIZE / rows; // 51.2
  const mortar = 3.2; // half-width of mortar joint (px)

  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const row = Math.floor(y / bh);
      const shift = (row % 2) * (bw / 2);
      const sx = mod(x + shift, SIZE);
      const col = Math.floor(sx / bw);
      const u = sx - col * bw; // 0..bw inside brick cell
      const v = y - row * bh; // 0..bh inside brick cell

      // Jitter the joint edges so mortar lines are not ruler-straight.
      const jitter = (fbm(x, y, 32, 32, 3, 7) - 0.5) * 3.0;
      const d = Math.min(u, bw - u, v, bh - v) + jitter; // distance to joint centre-line
      const grain = fbm(x, y, 64, 64, 3, 11);

      if (d < mortar) {
        // Mortar: light grey-beige, sandy, darker (shadowed) deeper in the joint.
        const m = 0.82 + 0.3 * (grain - 0.5) + 0.12 * (hash2(x, y, 3) - 0.5);
        const ao = 0.75 + 0.25 * smoothstep(0, mortar, d);
        const k = m * ao;
        c.set(x, y, 168 * k, 158 * k, 142 * k);
        continue;
      }

      // Brick: per-brick tint (hash of wrapped cell id) + mottling + speckles.
      const id = mod(col, cols) + mod(row, rows) * cols;
      const tone = 0.78 + 0.32 * hash2(id, 1, 21);
      const hue = hash2(id, 2, 21);
      let r = lerp(150, 172, hue) * tone;
      let g = lerp(52, 72, hash2(id, 3, 21)) * tone;
      let b = lerp(38, 50, hash2(id, 4, 21)) * tone;

      const mottle = fbm(x, y, 16, 16, 4, 31 + id); // large soft blotches per brick
      const fine = fbm(x, y, 128, 128, 2, 41);
      const shade = 0.82 + 0.3 * (mottle - 0.5) + 0.22 * (fine - 0.5);
      r *= shade;
      g *= shade;
      b *= shade;

      // Occasional dark burnt spots and light sandy pits.
      const spot = hash2(x, y, 51);
      if (spot > 0.985) { r *= 0.6; g *= 0.6; b *= 0.6; }
      else if (spot < 0.012) { r = lerp(r, 190, 0.5); g = lerp(g, 150, 0.5); b = lerp(b, 120, 0.5); }

      // Bevel lighting: light from top-left, darker toward bottom/right edges.
      const e = d - mortar;
      const edge = smoothstep(0, 5, e);
      let light = 0.78 + 0.22 * edge;
      if (v - mortar < 5 || u - mortar < 5) light += 0.12 * (1 - edge); // top/left highlight
      r *= light;
      g *= light;
      b *= light;
      c.set(x, y, r, g, b);
    }
  }
  return c;
}

// ---------------------------------------------------------------------------
// Wood planks
// ---------------------------------------------------------------------------

function woodPlanks() {
  const c = new Canvas(SIZE);
  const planks = 5; // horizontal boards
  const ph = SIZE / planks; // 102.4 px
  const gapPx = 2.4; // dark gap between boards
  const rand = mulberry32(1234);

  // Per-plank butt-joint (seam) x positions; each plank has 1 or 2 seams.
  const seams = [];
  for (let p = 0; p < planks; p++) {
    const s1 = Math.floor(rand() * SIZE);
    const list = [s1];
    if (rand() > 0.4) list.push(mod(s1 + 180 + Math.floor(rand() * 150), SIZE));
    seams.push(list.sort((a, b) => a - b));
  }
  // Knots: (x, y, radius) with wrapped distance.
  const knots = [];
  for (let k = 0; k < 5; k++) knots.push([rand() * SIZE, rand() * SIZE, 6 + rand() * 7]);

  const light = [184, 128, 76];
  const dark = [112, 66, 34];

  for (let y = 0; y < SIZE; y++) {
    const p = Math.floor(y / ph);
    const v = y - p * ph; // 0..ph within plank
    for (let x = 0; x < SIZE; x++) {
      // Which board segment along the plank (segments between seams, wrapping).
      const ss = seams[p];
      let seg = 0;
      for (const s of ss) if (x >= s) seg++;
      if (seg === ss.length) seg = 0; // wrap: last segment continues across x=0
      const segId = p * 8 + seg;

      // Grain: stripes along X, warped by stretched noise + knot swirls.
      const warp = fbm(x, y, 2, 8, 3, 300 + segId) - 0.5;
      let knotWarp = 0;
      let knotDark = 0;
      for (const [kx, ky, kr] of knots) {
        let dx = Math.abs(x - kx); dx = Math.min(dx, SIZE - dx);
        let dy = Math.abs(y - ky); dy = Math.min(dy, SIZE - dy);
        const dd = Math.sqrt((dx * dx) / 4 + dy * dy); // elliptical along grain
        knotWarp += 18 * Math.exp(-(dd * dd) / (kr * kr * 4));
        knotDark += Math.exp(-(dd * dd) / (kr * kr * 0.35));
      }
      const g = (v + segId * 37.3) * 0.17 + warp * 7 + knotWarp * 0.35;
      const ring = Math.pow(Math.abs(Math.sin(g * Math.PI)), 0.55); // sharp dark lines
      const fiber = fbm(x, y, 8, 256, 2, 500 + segId); // fine streaks along the grain
      let t = 0.25 + 0.55 * ring + 0.35 * (fiber - 0.5);
      t = clamp01(t);

      const tone = 0.85 + 0.25 * hash2(segId, 0, 77);
      let r = lerp(dark[0], light[0], t) * tone;
      let gr = lerp(dark[1], light[1], t) * tone;
      let b = lerp(dark[2], light[2], t) * tone;

      // Knots: dark core.
      const kd = clamp01(knotDark);
      r = lerp(r, 70, kd * 0.85);
      gr = lerp(gr, 38, kd * 0.85);
      b = lerp(b, 18, kd * 0.85);

      // Board edges: dark gap + soft bevel shading.
      let shade = 1;
      const top = v;
      const bottom = ph - v;
      shade *= 0.72 + 0.28 * smoothstep(0, 6, top);
      shade *= 0.78 + 0.22 * smoothstep(0, 5, bottom);
      for (const s of ss) {
        let dx = Math.abs(x - s); dx = Math.min(dx, SIZE - dx);
        shade *= 0.7 + 0.3 * smoothstep(0, 5, dx);
        if (dx < 1.2) shade *= 0.25;
      }
      if (top < gapPx) shade *= 0.22;
      r *= shade;
      gr *= shade;
      b *= shade;
      c.set(x, y, r, gr, b);
    }
  }
  return c;
}

// ---------------------------------------------------------------------------
// Grass
// ---------------------------------------------------------------------------

function grassNoise() {
  const c = new Canvas(SIZE);
  // Base: multi-octave tileable value noise mapped to a green ramp.
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const n = fbm(x, y, 8, 8, 6, 900, 0.55);
      const detail = fbm(x, y, 64, 64, 2, 950);
      const dry = smoothstep(0.55, 0.8, fbm(x, y, 4, 4, 3, 975)); // patches of yellower grass
      const t = clamp01(0.15 + 0.9 * (n - 0.25) + 0.25 * (detail - 0.5));
      let r = lerp(28, 92, t);
      let g = lerp(62, 150, t);
      let b = lerp(18, 42, t);
      r = lerp(r, r * 1.35 + 18, dry * 0.6);
      g = lerp(g, g * 1.05 + 8, dry * 0.6);
      c.set(x, y, r, g, b);
    }
  }
  // Painted blades: short tapered strokes, wrapped across edges -> still seamless.
  const rand = mulberry32(4242);
  const blades = 14000;
  for (let i = 0; i < blades; i++) {
    const x0 = rand() * SIZE;
    const y0 = rand() * SIZE;
    const len = 6 + rand() * 16;
    const ang = -Math.PI / 2 + (rand() - 0.5) * 1.1; // mostly upward
    const bend = (rand() - 0.5) * 0.08;
    const n = fbm(x0, y0, 8, 8, 4, 900, 0.55);
    const bright = 0.6 + 0.6 * n + 0.25 * rand();
    const dry = rand() < 0.08;
    const tip = dry ? [150 * bright, 160 * bright, 70 * bright] : [70 * bright, 150 * bright, 40 * bright];
    const base = [22, 50, 14];
    const steps = Math.ceil(len * 1.5);
    let a = ang;
    let x = x0;
    let y = y0;
    for (let s = 0; s <= steps; s++) {
      const f = s / steps;
      const col = [lerp(base[0], tip[0], f), lerp(base[1], tip[1], f), lerp(base[2], tip[2], f)];
      const alpha = 0.55 * (1 - f * 0.5);
      c.blend(x, y, col[0], col[1], col[2], alpha);
      if (f < 0.5) c.blend(x + 1, y, col[0], col[1], col[2], alpha * 0.5); // thicker base
      a += bend;
      x += Math.cos(a) * (len / steps);
      y += Math.sin(a) * (len / steps);
    }
  }
  return c;
}

// ---------------------------------------------------------------------------

const TEXTURES = [
  ['bricks.png', bricks],
  ['wood_planks.png', woodPlanks],
  ['grass_noise.png', grassNoise],
];

mkdirSync(OUT_DIR, { recursive: true });
for (const [name, fn] of TEXTURES) {
  const canvas = fn();
  const png = encodePng(SIZE, SIZE, canvas.toBytes());
  const file = join(OUT_DIR, name);
  writeFileSync(file, png);
  console.log(`[textures] wrote ${file} (${png.length} bytes, ${SIZE}x${SIZE} RGB)`);
}
