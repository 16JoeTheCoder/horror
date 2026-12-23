// Weapon models (tools/sculta/weapons, built by build.mjs there). Each comes as dozens of small parts in a few finishes; they
// are baked into one painted mesh per moving piece (gun, magazine, torch, pump), so a detailed rifle costs the batch three
// instances. What somebody has screwed onto a gun hangs in the gun's own mounts: `dress` puts it there from PlayerSnap.atts.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PickupKind } from '../../../shared/protocol';
import { paintOf } from './partMaterial';

/** In slot order. */
export const WEAPON_KEYS = ['ar_rust', 'pistol_silenced', 'melee_pipe', 'shotgun_pump'] as const;
/** In the order of the bits in PlayerSnap.atts, and the node of the gun each one hangs in. */
export const PART_KEYS = ['suppressor', 'extmag', 'reddot', 'torch'] as const;
const MOUNTS = ['muzzleMount', 'magSocket', 'opticMount', 'flashlightMount'] as const;
/** Groups of the GLB that hold geometry, and what their one mesh is called. Everything else in there is an empty node. */
const PIECES: Record<string, string> = { body: 'body', magSocket: 'mag', flashlightMount: 'flashlight', pump: 'pump', lens: 'lens', rifle: 'rifle', pistol: 'pistol' };
/** How far the pump of the shotgun goes back, metres, and its beats in seconds after the shot. */
export const PUMP = { travel: 0.075, from: 0.24, back: 0.38, hold: 0.46, shut: 0.62 } as const;
/** Contact shade: how dark a buried corner gets. */
const DEEP = 0.22;
const _c = new THREE.Color(), _m = new THREE.Matrix4();

let guns: THREE.Object3D[] = [], parts: THREE.Object3D[] = [];
/** Every shape there is, for whoever wants them in a vertex buffer before they are needed. */
export const arsenal = () => [...guns, ...parts];
/** All weapons, in slot order. Clone them; geometry and material are shared. Never dress these: a clone copies what it wears. */
export async function loadWeapons(): Promise<THREE.Object3D[]> {
  const l = new GLTFLoader(), paint = new THREE.MeshStandardMaterial({ color: 0x565a60, roughness: 0.5 }); paint.name = 'gun_painted';
  const load = (k: string) => l.loadAsync(`/assets/weapons/${k}.glb`).then(g => { bake(k, g.scene, paint); g.scene.userData = { key: k }; return g.scene as THREE.Object3D; });
  const all = await Promise.all([...WEAPON_KEYS, ...PART_KEYS].map(load)); parts = all.splice(WEAPON_KEYS.length); return guns = all;
}

/** Puts on the gun what the bits of `atts` say, and takes the rest off. A magazine or torch it replaces is hidden, and the flash moves to the front of a
 *  suppressor. Call it as often as you like. The optic is `reddot_lens` in a node `lens`, whose origin is the middle of the glass. */
export function dress(w: THREE.Object3D, atts: number) {
  const u = w.userData as { key?: string; atts?: number; muzzle?: number[] }; if ((u.atts ?? 0) === atts) return; u.atts = atts;
  PART_KEYS.forEach((k, i) => {
    const at = w.getObjectByName(MOUNTS[i]); if (!at) return; const on = !!(atts & 1 << i); let o = at.children.find(c => c.userData.key === k);
    if (!o) { if (!on) return; o = parts[i].clone(true); o.traverse(m => { m.castShadow = true; m.layers.mask = 1; }); at.add(o); }
    o.visible = on; const own = w.getObjectByName(`${u.key}_${k === 'extmag' ? 'mag' : 'flashlight'}`);
    if (k === 'extmag') { const rifle = u.key !== 'pistol_silenced'; o.getObjectByName('rifle')!.visible = rifle; o.getObjectByName('pistol')!.visible = !rifle; }
    if (own && (k === 'extmag' || k === 'torch')) own.visible = !on;
    const m = k === 'suppressor' ? w.getObjectByName('muzzleSocket') : null; if (m) { u.muzzle ??= m.position.toArray(); m.position.fromArray(u.muzzle); if (on) m.position.copy(at.position).add(o.getObjectByName('muzzleTip')!.position); }
  });
}
/** 0..1: how far back the pump is, `t` seconds after the shot. */
export function pumpAt(t: number): number { const s = THREE.MathUtils.smoothstep; return s(t, PUMP.from, PUMP.back) * (1 - s(t, PUMP.hold, PUMP.shut)); }
/** Slides the pump of a shotgun, and the support hand's `leftHandGrip` with it. */
export function rack(w: THREE.Object3D, k: number) { const p = w.getObjectByName('pump'); if (!p) return; const u = w.userData as { pump?: number }; u.pump ??= p.position.z; p.position.z = u.pump - k * PUMP.travel; }

/** What lies in the world for this kind of pickup: the thing itself, its middle at the origin, on its side. null = Drops.ts or nobody draws it. */
export function lying(kind: PickupKind): THREE.Object3D | null {
  const i = kind.startsWith('att_') ? PART_KEYS.indexOf(kind.slice(4) as typeof PART_KEYS[number]) : -1, gun = kind === 'shotgun'; if (!gun && i < 0) return null;
  const o = (gun ? guns[3] : parts[i]).clone(true), out = new THREE.Group(); if (kind === 'att_extmag') o.getObjectByName('pistol')!.visible = false;
  // The gun lies on its right side, shells up, and the magazine flat. The rest stands as it is mounted.
  if (kind === 'att_extmag' || gun) o.rotation.z = gun ? Math.PI / 2 - 0.06 : Math.PI / 2; o.updateMatrixWorld(true); const b = new THREE.Box3(), one = new THREE.Box3();
  o.traverse(m => { m.castShadow = true; if ((m as THREE.Mesh).isMesh && !(kind === 'att_extmag' && m.parent!.name === 'pistol')) b.union(one.setFromObject(m)); }); b.getCenter(o.position).negate(); o.position.y = -b.min.y; out.add(o); return out;
}

function bake(key: string, scene: THREE.Object3D, paint: THREE.Material) {
  scene.updateMatrixWorld(true);
  for (const name in PIECES) {
    const root = scene.getObjectByName(name); if (!root) continue; const inv = root.matrixWorld.clone().invert(), parts: THREE.BufferGeometry[] = [], old: THREE.Object3D[] = [];
    root.traverse(o => {
      const m = o as THREE.Mesh; if (!m.isMesh) return; old.push(m);
      const g = m.geometry.clone().applyMatrix4(_m.multiplyMatrices(inv, m.matrixWorld)), n = g.attributes.position.count, a = new Float32Array(n * 4), open = g.attributes.color, finish = paintOf(m.material as THREE.Material, m.name, _c), lit = /lamp|glow/.test((m.material as THREE.Material).name);
      for (let i = 0; i < n; i++) { const k = open && !lit ? DEEP + (1 - DEEP) * open.getX(i) : 1; a.set([_c.r * k, _c.g * k, _c.b * k, finish], i * 4); }
      for (const x of Object.keys(g.attributes)) if (x !== 'position' && x !== 'normal') g.deleteAttribute(x);
      g.setAttribute('aPaint', new THREE.BufferAttribute(a, 4)); parts.push(g); m.geometry.dispose(); (m.material as THREE.Material).dispose();
    });
    if (!parts.length) continue; // the shotgun is fed by hand: its magSocket is empty
    const mesh = new THREE.Mesh(mergeGeometries(parts)!, paint); mesh.name = `${key}_${PIECES[name]}`; for (const g of parts) g.dispose(); for (const o of old) o.removeFromParent(); root.add(mesh); // empty nodes inside stay
  }
}
