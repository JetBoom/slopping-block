#!/usr/bin/env node
// Synthesize sample game sound effects as 16-bit PCM mono 44.1 kHz WAV files.
// No dependencies. Deterministic (seeded PRNG), so reruns produce identical bytes.
//
//   node scripts/samples/sounds.mjs
//
// Outputs (relative to the project root):
//   samples/sounds/laser_zap.wav    descending pitch sweep        (~0.5 s)
//   samples/sounds/coin_pickup.wav  two quick rising square tones (~0.5 s)
//   samples/sounds/explosion.wav    filtered noise burst + rumble (~1.4 s)
//
// Every file gets a short fade in/out (no clicks) and is normalized to -3 dBFS peak.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT_DIR = join(ROOT, 'samples', 'sounds');

const SR = 44100;
const PEAK_DBFS = -3;
const TAU = Math.PI * 2;

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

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

/** Band-limited square wave from a phase (radians), additive odd harmonics. */
function bandLimitedSquare(phase, freq) {
  let s = 0;
  for (let k = 1; k * freq < SR * 0.45; k += 2) s += Math.sin(k * phase) / k;
  return (4 / Math.PI) * s;
}

/** Band-limited triangle wave from a phase (radians). */
function bandLimitedTriangle(phase, freq) {
  let s = 0;
  let sign = 1;
  for (let k = 1; k * freq < SR * 0.45; k += 2) {
    s += (sign * Math.sin(k * phase)) / (k * k);
    sign = -sign;
  }
  return (8 / (Math.PI * Math.PI)) * s;
}

/** RBJ biquad low-pass; coefficients recomputed when cutoff changes. */
function makeLowpass() {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x, cutoff, q = 0.707) => {
    const w0 = (TAU * Math.min(cutoff, SR * 0.45)) / SR;
    const cos = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    const b0 = (1 - cos) / 2 / a0;
    const b1 = (1 - cos) / a0;
    const b2 = b0;
    const a1 = (-2 * cos) / a0;
    const a2 = (1 - alpha) / a0;
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
}

/** One-pole DC blocker / gentle high-pass. */
function makeDcBlock(r = 0.995) {
  let px = 0, py = 0;
  return (x) => {
    const y = x - px + r * py;
    px = x; py = y;
    return y;
  };
}

function applyFades(buf, fadeInSec, fadeOutSec) {
  const nIn = Math.max(1, Math.round(fadeInSec * SR));
  const nOut = Math.max(1, Math.round(fadeOutSec * SR));
  for (let i = 0; i < nIn && i < buf.length; i++) {
    buf[i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / nIn); // raised-cosine
  }
  for (let i = 0; i < nOut && i < buf.length; i++) {
    const j = buf.length - 1 - i;
    buf[j] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / nOut);
  }
  return buf;
}

function normalize(buf, peakDb = PEAK_DBFS) {
  let peak = 0;
  for (const v of buf) peak = Math.max(peak, Math.abs(v));
  const gain = peak > 0 ? 10 ** (peakDb / 20) / peak : 1;
  for (let i = 0; i < buf.length; i++) buf[i] *= gain;
  return buf;
}

function encodeWav(samples) {
  const dataBytes = samples.length * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16); // fmt chunk size
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 2, 28); // byte rate
  buf.writeUInt16LE(2, 32); // block align
  buf.writeUInt16LE(16, 34); // bits per sample
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  return buf;
}

// ---------------------------------------------------------------------------
// Sounds
// ---------------------------------------------------------------------------

function laserZap() {
  const dur = 0.5;
  const n = Math.round(dur * SR);
  const out = new Float64Array(n);
  const f0 = 2400;
  const f1 = 160;
  let phase = 0;
  let phase2 = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const p = t / dur;
    // Exponential downward sweep with a slight fast wobble.
    const f = f0 * (f1 / f0) ** p * (1 + 0.025 * Math.sin(TAU * 38 * t));
    phase += (TAU * f) / SR;
    phase2 += (TAU * f * 1.502) / SR; // detuned fifth-ish partner voice
    const core = 0.55 * Math.sin(phase) + 0.45 * Math.tanh(3.2 * Math.sin(phase));
    const partner = 0.25 * Math.sin(phase2);
    const env = Math.min(1, t / 0.004) * Math.exp(-3.2 * t);
    out[i] = (core + partner) * env;
  }
  return normalize(applyFades(out, 0.004, 0.04));
}

function coinPickup() {
  const dur = 0.52;
  const n = Math.round(dur * SR);
  const out = new Float64Array(n);
  const t1 = 0.075; // first note length
  const fA = 987.77; // B5
  const fB = 1318.51; // E6
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const second = t >= t1;
    const f = second ? fB : fA;
    phase += (TAU * f) / SR; // phase-continuous pitch jump -> no click
    const wave = 0.75 * bandLimitedSquare(phase, f) + 0.25 * bandLimitedTriangle(phase, f);
    let env;
    if (!second) {
      env = 0.8;
    } else {
      const tt = t - t1;
      env = 0.8 + 0.2 * Math.min(1, tt / 0.003); // tiny accent on the 2nd note
      env *= tt < 0.06 ? 1 : Math.exp(-(tt - 0.06) * 9);
    }
    out[i] = wave * env;
  }
  return normalize(applyFades(out, 0.003, 0.03));
}

function explosion() {
  const dur = 1.4;
  const n = Math.round(dur * SR);
  const out = new Float64Array(n);
  const rand = mulberry32(0xb00b5);
  const lpNoise = makeLowpass();
  const lpRumble = makeLowpass();
  const lpRumble2 = makeLowpass();
  const dc = makeDcBlock(0.998);
  let brown = 0;
  let rumblePhase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const white = rand() * 2 - 1;

    // Main body: low-passed noise whose cutoff falls from ~5 kHz to ~180 Hz.
    const cutoff = 5000 * Math.exp(-t * 3.2) + 180;
    const body = lpNoise(white, cutoff, 0.9) * Math.exp(-t * 3.0);

    // Initial crack: bright, very short noise transient.
    const crack = white * Math.exp(-t * 40) * 0.6;

    // Low rumble: brown noise low-passed + a sinking sub sine.
    brown = 0.985 * brown + 0.15 * white;
    const rumbleNoise = lpRumble2(lpRumble(brown, 140, 0.8), 140, 0.8);
    const subF = 58 - 20 * Math.min(1, t / dur);
    rumblePhase += (TAU * subF) / SR;
    const sub = Math.sin(rumblePhase) * 0.35;
    const rumble = (rumbleNoise * 1.6 + sub) * Math.exp(-t * 2.2);

    const attack = Math.min(1, t / 0.003);
    const mix = (body * 1.1 + crack + rumble) * attack;
    out[i] = dc(Math.tanh(mix * 1.8)); // soft saturation for punch, then DC removal
  }
  return normalize(applyFades(out, 0.003, 0.08));
}

// ---------------------------------------------------------------------------

const SOUNDS = [
  ['laser_zap.wav', laserZap],
  ['coin_pickup.wav', coinPickup],
  ['explosion.wav', explosion],
];

mkdirSync(OUT_DIR, { recursive: true });
for (const [name, fn] of SOUNDS) {
  const samples = fn();
  const wav = encodeWav(samples);
  const file = join(OUT_DIR, name);
  writeFileSync(file, wav);
  let peak = 0;
  for (const v of samples) peak = Math.max(peak, Math.abs(v));
  console.log(
    `[sounds] wrote ${file} (${wav.length} bytes, ${(samples.length / SR).toFixed(3)} s, ` +
      `peak ${(20 * Math.log10(peak)).toFixed(2)} dBFS)`,
  );
}
