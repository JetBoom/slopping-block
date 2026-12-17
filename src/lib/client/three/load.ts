import * as THREE from 'three';

export interface ModelStats {
	triangles: number;
	vertices: number;
	meshes: number;
	materials: number;
	/** Bounding box size in model units (x, y, z). */
	size: [number, number, number];
}

export interface LoadedModel {
	object: THREE.Object3D;
	animations: THREE.AnimationClip[];
	stats: ModelStats;
}

let gltfLoader: Promise<import('three/addons/loaders/GLTFLoader.js').GLTFLoader> | null = null;

function getGltfLoader() {
	return (gltfLoader ??= (async () => {
		const [{ GLTFLoader }, { DRACOLoader }, { MeshoptDecoder }] = await Promise.all([
			import('three/addons/loaders/GLTFLoader.js'),
			import('three/addons/loaders/DRACOLoader.js'),
			import('three/addons/libs/meshopt_decoder.module.js')
		]);
		const draco = new DRACOLoader().setDecoderPath('/vendor/draco/');
		return new GLTFLoader().setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder);
	})());
}

const defaultMaterial = () =>
	new THREE.MeshStandardMaterial({ color: 0xb8bcc6, roughness: 0.55, metalness: 0.05 });

function meshFromGeometry(geometry: THREE.BufferGeometry) {
	if (!geometry.attributes.normal) geometry.computeVertexNormals();
	const mat = defaultMaterial();
	if (geometry.attributes.color) mat.vertexColors = true;
	return new THREE.Mesh(geometry, mat);
}

export async function loadModel(url: string, ext: string): Promise<LoadedModel> {
	let object: THREE.Object3D;
	let animations: THREE.AnimationClip[] = [];

	switch (ext) {
		case 'glb':
		case 'gltf': {
			const gltf = await (await getGltfLoader()).loadAsync(url);
			object = gltf.scene;
			animations = gltf.animations;
			break;
		}
		case 'fbx': {
			const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
			object = await new FBXLoader().loadAsync(url);
			animations = object.animations ?? [];
			break;
		}
		case 'obj': {
			const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js');
			object = await new OBJLoader().loadAsync(url);
			object.traverse((o) => {
				const m = o as THREE.Mesh;
				if (m.isMesh) m.material = defaultMaterial();
			});
			break;
		}
		case 'stl': {
			const { STLLoader } = await import('three/addons/loaders/STLLoader.js');
			const mesh = meshFromGeometry(await new STLLoader().loadAsync(url));
			mesh.rotation.x = -Math.PI / 2; // STL is conventionally Z-up
			object = new THREE.Group().add(mesh);
			break;
		}
		case 'ply': {
			const { PLYLoader } = await import('three/addons/loaders/PLYLoader.js');
			const geo = await new PLYLoader().loadAsync(url);
			if (geo.index || geo.attributes.position.count % 3 === 0) object = meshFromGeometry(geo);
			else {
				object = new THREE.Points(
					geo,
					new THREE.PointsMaterial({ size: 0.01, vertexColors: !!geo.attributes.color })
				);
			}
			break;
		}
		case 'dae': {
			const { ColladaLoader } = await import('three/addons/loaders/ColladaLoader.js');
			const dae = await new ColladaLoader().loadAsync(url);
			object = dae!.scene;
			animations = dae!.scene.animations ?? [];
			break;
		}
		case '3mf': {
			const { ThreeMFLoader } = await import('three/addons/loaders/3MFLoader.js');
			object = await new ThreeMFLoader().loadAsync(url);
			object.rotation.x = -Math.PI / 2;
			break;
		}
		default:
			throw new Error(`Unsupported model format: .${ext}`);
	}

	return { object, animations, stats: computeStats(object) };
}

function computeStats(object: THREE.Object3D): ModelStats {
	let triangles = 0;
	let vertices = 0;
	let meshes = 0;
	const materials = new Set<THREE.Material>();
	object.updateMatrixWorld(true);
	object.traverse((o) => {
		const mesh = o as THREE.Mesh;
		if (!mesh.isMesh && !(o as THREE.Points).isPoints) return;
		meshes++;
		const g = mesh.geometry;
		const pos = g.attributes.position;
		if (pos) vertices += pos.count;
		if (mesh.isMesh) triangles += (g.index ? g.index.count : pos ? pos.count : 0) / 3;
		const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
		mats.forEach((m) => m && materials.add(m));
	});
	const box = new THREE.Box3().setFromObject(object);
	const size = box.isEmpty() ? new THREE.Vector3() : box.getSize(new THREE.Vector3());
	return {
		triangles: Math.round(triangles),
		vertices,
		meshes,
		materials: materials.size,
		size: [size.x, size.y, size.z]
	};
}

export function disposeObject(object: THREE.Object3D) {
	object.traverse((o) => {
		const mesh = o as THREE.Mesh;
		mesh.geometry?.dispose();
		const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
		for (const m of mats) {
			for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose();
			m.dispose();
		}
	});
}
