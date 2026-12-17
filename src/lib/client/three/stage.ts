import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export interface Stage {
	scene: THREE.Scene;
	camera: THREE.PerspectiveCamera;
	/** Rotate this for a turntable; the model sits centered on it. */
	pivot: THREE.Group;
	/** Where the camera should look. */
	target: THREE.Vector3;
	radius: number;
	height: number;
	/** Put the camera back to its framed position. */
	reset(): void;
}

const envCache = new WeakMap<THREE.WebGLRenderer, THREE.Texture>();

/** A soft studio environment map, built once per renderer. */
export function studioEnvironment(renderer: THREE.WebGLRenderer) {
	let env = envCache.get(renderer);
	if (!env) {
		const pmrem = new THREE.PMREMGenerator(renderer);
		env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
		pmrem.dispose();
		envCache.set(renderer, env);
	}
	return env;
}

export function configureRenderer(renderer: THREE.WebGLRenderer) {
	renderer.outputColorSpace = THREE.SRGBColorSpace;
	renderer.toneMapping = THREE.NeutralToneMapping;
	renderer.toneMappingExposure = 1;
}

/** Wrap a model in a scene with lights and a camera framed to fit it. */
export function createStage(object: THREE.Object3D, env: THREE.Texture | null): Stage {
	const scene = new THREE.Scene();
	scene.environment = env;
	scene.environmentIntensity = 0.9;
	scene.add(new THREE.HemisphereLight(0xffffff, 0x3a3f4a, 1.1));
	const key = new THREE.DirectionalLight(0xffffff, 1.8);
	key.position.set(3, 6, 4);
	scene.add(key);
	const rim = new THREE.DirectionalLight(0xbfd4ff, 0.8);
	rim.position.set(-4, 3, -5);
	scene.add(rim);

	// Center the model on the origin, resting on y = 0.
	const box = new THREE.Box3().setFromObject(object);
	const pivot = new THREE.Group();
	const holder = new THREE.Group();
	holder.add(object);
	pivot.add(holder);
	scene.add(pivot);

	let height = 1;
	let radius = 1;
	if (!box.isEmpty()) {
		const center = box.getCenter(new THREE.Vector3());
		const size = box.getSize(new THREE.Vector3());
		holder.position.set(-center.x, -box.min.y, -center.z);
		height = size.y;
		radius = Math.max(size.length() / 2, 1e-3);
	}

	const camera = new THREE.PerspectiveCamera(35, 1, radius / 100, radius * 100);
	const target = new THREE.Vector3(0, height / 2, 0);
	const reset = () => {
		// Fit the bounding sphere vertically, and horizontally on portrait screens.
		const dist =
			(radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2))) * 1.05 / Math.min(1, camera.aspect);
		const dir = new THREE.Vector3(0.9, 0.55, 1.25).normalize();
		camera.position.copy(target).addScaledVector(dir, dist);
		camera.lookAt(target);
		camera.updateProjectionMatrix();
	};
	reset();

	return { scene, camera, pivot, target, radius, height, reset };
}
