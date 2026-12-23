// Weapon models (tools/sculta/weapons, built by build.mjs there). Each comes as dozens of small parts in a few finishes; they
// are baked into one painted mesh per moving piece (gun, magazine, torch), so a detailed rifle costs the batch three instances.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { paintOf } from './partMaterial';

export const WEAPON_KEYS = ['ar_rust', 'pistol_silenced', 'melee_pipe'] as const;
/** Groups of the GLB that hold geometry, and what their one mesh is called. Everything else in there is an empty node. */
const PIECES: Record<string, string> = { body: 'body', magSocket: 'mag', flashlightMount: 'flashlight' };
/** Contact shade: how dark a buried corner gets. */
const DEEP = 0.22;
const _c = new THREE.Color(), _m = new THREE.Matrix4();

/** All weapons, in slot order. Clone them; geometry and material are shared. */
export async function loadWeapons(): Promise<THREE.Object3D[]> {
  const l = new GLTFLoader(), paint = new THREE.MeshStandardMaterial({ color: 0x565a60, roughness: 0.5 }); paint.name = 'gun_painted';
  return Promise.all(WEAPON_KEYS.map(k => l.loadAsync(`/assets/weapons/${k}.glb`).then(g => { bake(k, g.scene, paint); return g.scene as THREE.Object3D; })));
}

function bake(key: string, scene: THREE.Object3D, paint: THREE.Material) {
  scene.updateMatrixWorld(true);
  for (const name in PIECES) {
    const root = scene.getObjectByName(name); if (!root) continue; const inv = root.matrixWorld.clone().invert(), parts: THREE.BufferGeometry[] = [];
    root.traverse(o => {
      const m = o as THREE.Mesh; if (!m.isMesh) return;
      const g = m.geometry.clone().applyMatrix4(_m.multiplyMatrices(inv, m.matrixWorld)), n = g.attributes.position.count, a = new Float32Array(n * 4), open = g.attributes.color, finish = paintOf(m.material as THREE.Material, m.name, _c), lit = /lamp|glow/.test((m.material as THREE.Material).name);
      for (let i = 0; i < n; i++) { const k = open && !lit ? DEEP + (1 - DEEP) * open.getX(i) : 1; a.set([_c.r * k, _c.g * k, _c.b * k, finish], i * 4); }
      for (const x of Object.keys(g.attributes)) if (x !== 'position' && x !== 'normal') g.deleteAttribute(x);
      g.setAttribute('aPaint', new THREE.BufferAttribute(a, 4)); parts.push(g); m.geometry.dispose(); (m.material as THREE.Material).dispose();
    });
    const mesh = new THREE.Mesh(mergeGeometries(parts)!, paint); mesh.name = `${key}_${PIECES[name]}`; for (const g of parts) g.dispose(); root.clear(); root.add(mesh);
  }
}
