// Every model card in the grid draws through this ONE WebGL renderer: it renders
// a card's scene into a corner of its own offscreen canvas, then copies the pixels
// into the card's 2D canvas. Browsers cap WebGL contexts at ~8-16, so one context
// per card would fall over as soon as a folder has a few dozen models.
import * as THREE from 'three';
import { configureRenderer, studioEnvironment } from './stage';

export interface ThumbView {
	canvas: HTMLCanvasElement;
	scene: THREE.Scene;
	camera: THREE.PerspectiveCamera;
	pivot: THREE.Group;
	visible: boolean;
	/** Needs a redraw even if nothing is spinning. */
	dirty: boolean;
	/** The user is dragging it: don't auto-spin. */
	held: boolean;
	mixer?: THREE.AnimationMixer;
}

class ThumbRenderer {
	private renderer: THREE.WebGLRenderer | null = null;
	private views = new Set<ThumbView>();
	private raf = 0;
	private last = 0;
	private w = 0;
	private h = 0;
	spin = true;

	get env() {
		return studioEnvironment(this.gl());
	}

	private gl() {
		if (!this.renderer) {
			this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
			this.renderer.setPixelRatio(1);
			this.renderer.setClearColor(0x000000, 0);
			configureRenderer(this.renderer);
			this.renderer.domElement.addEventListener('webglcontextrestored', () => {
				for (const v of this.views) v.dirty = true;
			});
		}
		return this.renderer;
	}

	add(view: ThumbView) {
		this.views.add(view);
		view.dirty = true;
		this.kick();
	}

	remove(view: ThumbView) {
		this.views.delete(view);
	}

	setSpin(on: boolean) {
		this.spin = on;
		for (const v of this.views) v.dirty = true;
		this.kick();
	}

	kick() {
		if (!this.raf) this.raf = requestAnimationFrame(this.frame);
	}

	private frame = (now: number) => {
		this.raf = 0;
		const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0;
		// ~30 fps is plenty for a turntable and halves the GPU work on phones.
		if (this.spin && now - this.last < 30) {
			this.kick();
			return;
		}
		this.last = now;

		let animating = false;
		for (const v of this.views) {
			if (!v.visible) continue;
			const moving = (this.spin && !v.held) || !!v.mixer;
			if (moving) {
				if (this.spin && !v.held) v.pivot.rotation.y += dt * 0.5;
				v.mixer?.update(dt);
				animating = true;
			}
			if (moving || v.dirty) {
				this.draw(v);
				v.dirty = false;
			}
		}
		if (animating || [...this.views].some((v) => v.visible && v.dirty)) this.kick();
		else this.last = 0;
	};

	private draw(v: ThumbView) {
		const cw = v.canvas.clientWidth;
		const ch = v.canvas.clientHeight;
		if (!cw || !ch) return;
		const dpr = Math.min(window.devicePixelRatio || 1, 2);
		const pw = Math.round(cw * dpr);
		const ph = Math.round(ch * dpr);
		if (v.canvas.width !== pw || v.canvas.height !== ph) {
			v.canvas.width = pw;
			v.canvas.height = ph;
		}

		const r = this.gl();
		if (pw > this.w || ph > this.h) {
			this.w = Math.max(this.w, pw);
			this.h = Math.max(this.h, ph);
			r.setSize(this.w, this.h, false);
		}
		r.setViewport(0, 0, pw, ph);
		r.setScissor(0, 0, pw, ph);
		r.setScissorTest(true);
		v.camera.aspect = cw / ch;
		v.camera.updateProjectionMatrix();
		r.render(v.scene, v.camera);

		const ctx = v.canvas.getContext('2d');
		if (!ctx) return;
		ctx.clearRect(0, 0, pw, ph);
		// WebGL's viewport origin is bottom-left; drawImage's is top-left.
		ctx.drawImage(r.domElement, 0, this.h - ph, pw, ph, 0, 0, pw, ph);
	}
}

export const thumbs = new ThumbRenderer();
