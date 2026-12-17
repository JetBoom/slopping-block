// Decode texture formats the browser can't show natively (TGA, EXR, HDR) into a
// PNG object URL that an <img> can use.
import * as THREE from 'three';
import { NATIVE_IMAGE } from '#lib/types.ts';

const cache = new Map<string, Promise<string>>();

export function needsDecode(ext: string) {
	return !NATIVE_IMAGE.has(ext);
}

export function decodedImageUrl(url: string, ext: string): Promise<string> {
	let p = cache.get(url);
	if (!p) {
		p = decode(url, ext);
		p.catch(() => cache.delete(url));
		cache.set(url, p);
	}
	return p;
}

async function decode(url: string, ext: string): Promise<string> {

	let tex: InstanceType<typeof THREE.DataTexture>;
	if (ext === 'tga') {
		const { TGALoader } = await import('three/addons/loaders/TGALoader.js');
		tex = (await new TGALoader().loadAsync(url)) as InstanceType<typeof THREE.DataTexture>;
	} else if (ext === 'exr') {
		const { EXRLoader } = await import('three/addons/loaders/EXRLoader.js');
		tex = await new EXRLoader().setDataType(THREE.FloatType).loadAsync(url);
	} else if (ext === 'hdr') {
		const { HDRLoader } = await import('three/addons/loaders/HDRLoader.js');
		tex = await new HDRLoader().setDataType(THREE.FloatType).loadAsync(url);
	} else {
		throw new Error(`Can't decode .${ext}`);
	}

	const { data, width, height } = tex.image as { data: ArrayLike<number>; width: number; height: number };
	const channels = Math.round(data.length / (width * height));
	const isFloat = !(data instanceof Uint8Array || data instanceof Uint8ClampedArray);
	const out = new ImageData(width, height);
	const toByte = (v: number) => {
		if (!isFloat) return v;
		// Linear HDR → display: clamp, then sRGB transfer.
		const c = Math.min(1, Math.max(0, v));
		const s = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
		return Math.round(s * 255);
	};
	// GL textures are bottom-up unless the loader asked GL to flip them.
	const flip = !tex.flipY;
	for (let y = 0; y < height; y++) {
		const srcRow = flip ? height - 1 - y : y;
		for (let x = 0; x < width; x++) {
			const si = (srcRow * width + x) * channels;
			const di = (y * width + x) * 4;
			const r = data[si];
			out.data[di] = toByte(r);
			out.data[di + 1] = toByte(channels > 1 ? data[si + 1] : r);
			out.data[di + 2] = toByte(channels > 2 ? data[si + 2] : r);
			out.data[di + 3] = channels > 3 ? (isFloat ? Math.round(Math.min(1, data[si + 3]) * 255) : data[si + 3]) : 255;
		}
	}
	tex.dispose();

	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	canvas.getContext('2d')!.putImageData(out, 0, 0);
	const blob = await new Promise<Blob>((res, rej) =>
		canvas.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), 'image/png')
	);
	return URL.createObjectURL(blob);
}
