// One shared audio player (only one sound plays at a time) and a waveform cache.

class Player {
	current = $state<string | null>(null);
	playing = $state(false);
	time = $state(0);
	duration = $state(0);
	private el: HTMLAudioElement | null = null;
	private raf = 0;

	private audio() {
		if (this.el) return this.el;
		const el = new Audio();
		el.preload = 'auto';
		el.addEventListener('play', () => {
			this.playing = true;
			this.tick();
		});
		el.addEventListener('pause', () => (this.playing = false));
		el.addEventListener('ended', () => {
			this.playing = false;
			this.time = this.duration;
		});
		el.addEventListener('loadedmetadata', () => (this.duration = el.duration || 0));
		this.el = el;
		return el;
	}

	private tick = () => {
		cancelAnimationFrame(this.raf);
		const step = () => {
			if (!this.el) return;
			this.time = this.el.currentTime;
			if (!this.el.paused) this.raf = requestAnimationFrame(step);
		};
		step();
	};

	toggle(url: string) {
		const el = this.audio();
		if (this.current === url) {
			if (el.paused) {
				if (el.ended || el.currentTime >= el.duration - 0.01) el.currentTime = 0;
				void el.play();
			} else el.pause();
			return;
		}
		this.play(url, 0);
	}

	play(url: string, at = 0) {
		const el = this.audio();
		if (this.current !== url) {
			el.pause();
			this.current = url;
			this.time = 0;
			this.duration = 0;
			el.src = url;
		}
		el.currentTime = at;
		void el.play().catch((e) => console.warn('play failed', e));
	}

	/** Seek to a 0..1 position in `url`, starting playback if needed. */
	seek(url: string, fraction: number) {
		const el = this.audio();
		if (this.current === url && el.duration) {
			el.currentTime = fraction * el.duration;
			if (el.paused) void el.play();
		} else {
			this.play(url, 0);
			el.addEventListener('loadedmetadata', () => (el.currentTime = fraction * el.duration), { once: true });
		}
	}

	stop() {
		this.el?.pause();
	}
}

export const player = new Player();

// ── waveforms ──────────────────────────────────────────────────────────────

export interface Waveform {
	/** Interleaved min/max per bucket, range -1..1. */
	peaks: Float32Array;
	duration: number;
	sampleRate: number;
	channels: number;
}

const BUCKETS = 400;
const cache = new Map<string, Promise<Waveform>>();
let ctx: BaseAudioContext | null = null;
let active = 0;
const queue: (() => void)[] = [];

function audioContext(): BaseAudioContext {
	// An OfflineAudioContext can decode without a user gesture.
	ctx ??= new OfflineAudioContext(1, 1, 44100);
	return ctx;
}

async function limited<T>(fn: () => Promise<T>): Promise<T> {
	if (active >= 3) await new Promise<void>((r) => queue.push(r));
	active++;
	try {
		return await fn();
	} finally {
		active--;
		queue.shift()?.();
	}
}

export function getWaveform(url: string): Promise<Waveform> {
	let p = cache.get(url);
	if (!p) {
		p = limited(async () => {
			const buf = await (await fetch(url)).arrayBuffer();
			const audio = await audioContext().decodeAudioData(buf);
			return computePeaks(audio);
		});
		p.catch(() => cache.delete(url));
		cache.set(url, p);
	}
	return p;
}

function computePeaks(audio: AudioBuffer): Waveform {
	const peaks = new Float32Array(BUCKETS * 2);
	const len = audio.length;
	const per = Math.max(1, Math.floor(len / BUCKETS));
	const chans = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
	for (let b = 0; b < BUCKETS; b++) {
		let min = 0;
		let max = 0;
		const start = Math.floor((b * len) / BUCKETS);
		const end = Math.min(len, start + per);
		for (const data of chans) {
			for (let i = start; i < end; i++) {
				const v = data[i];
				if (v < min) min = v;
				if (v > max) max = v;
			}
		}
		peaks[b * 2] = min;
		peaks[b * 2 + 1] = max;
	}
	return { peaks, duration: audio.duration, sampleRate: audio.sampleRate, channels: audio.numberOfChannels };
}

export function drawWaveform(
	canvas: HTMLCanvasElement,
	wf: Waveform | null,
	progress: number,
	colors: { base: string; played: string }
) {
	const dpr = Math.min(window.devicePixelRatio || 1, 2);
	const w = canvas.clientWidth;
	const h = canvas.clientHeight;
	if (!w || !h) return;
	if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
		canvas.width = Math.round(w * dpr);
		canvas.height = Math.round(h * dpr);
	}
	const g = canvas.getContext('2d')!;
	g.setTransform(dpr, 0, 0, dpr, 0, 0);
	g.clearRect(0, 0, w, h);
	const mid = h / 2;
	if (!wf) {
		g.fillStyle = colors.base;
		g.fillRect(0, mid - 0.5, w, 1);
		return;
	}
	// Normalize so quiet files are still readable.
	let peak = 0.0001;
	for (const v of wf.peaks) peak = Math.max(peak, Math.abs(v));
	const scale = (h / 2 - 2) / peak;
	const bars = Math.max(1, Math.floor(w / 3));
	for (let i = 0; i < bars; i++) {
		const b0 = Math.floor((i / bars) * BUCKETS);
		const b1 = Math.max(b0 + 1, Math.floor(((i + 1) / bars) * BUCKETS));
		let min = 0;
		let max = 0;
		for (let b = b0; b < b1; b++) {
			min = Math.min(min, wf.peaks[b * 2]);
			max = Math.max(max, wf.peaks[b * 2 + 1]);
		}
		const x = (i / bars) * w;
		const top = mid - max * scale;
		const bh = Math.max(1, (max - min) * scale);
		g.fillStyle = i / bars < progress ? colors.played : colors.base;
		g.fillRect(x, top, Math.max(1, w / bars - 1), bh);
	}
}

export function formatTime(s: number) {
	if (!Number.isFinite(s)) return '0:00';
	const m = Math.floor(s / 60);
	const sec = s - m * 60;
	return s < 10 ? `${sec.toFixed(2)}s` : `${m}:${Math.floor(sec).toString().padStart(2, '0')}`;
}
