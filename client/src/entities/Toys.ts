// The things people drive, step into and carry: tools/sculta/vehicles, plus the rifle's own magazine. Every model is baked
// into one painted mesh per moving piece and drawn by PartBatch, so none of them costs a draw call of its own.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PartBatch } from './PartBatch';
import { KINDS, paintOf } from './partMaterial';
import { arsenal } from './Weapons';

const _c = new THREE.Color(), _m = new THREE.Matrix4();
/** The third axle and the rear one wear the front wheels' geometry. */
export const WHEELS = ['wheel_fl', 'wheel_fr', 'wheel_ml', 'wheel_mr', 'wheel_rl', 'wheel_rr'] as const;
const MULE = [...WHEELS, 'steering', 'lamps', 'bonnet', 'bumper', 'fender_l', 'whip'], TRAP = ['jaw_a', 'jaw_b'], CORE = ['glow'];

/** One node per moving group, at its pivot, each with one mesh; all the rest becomes `body`. */
function bake(scene: THREE.Object3D, moving: readonly string[], paint: THREE.Material): THREE.Group {
  scene.updateMatrixWorld(true); const out = new THREE.Group(), heaps = new Map<string, THREE.BufferGeometry[]>(), at = new Map<string, THREE.Matrix4>();
  scene.traverse(o => {
    const m = o as THREE.Mesh; if (!m.isMesh) return; let g: THREE.Object3D | null = m; while (g && !moving.includes(g.name)) g = g.parent;
    const name = g?.name ?? 'body', geo = m.geometry.clone(); if (!at.has(name)) at.set(name, g ? g.matrixWorld : new THREE.Matrix4());
    geo.applyMatrix4(_m.copy(at.get(name)!).invert().multiply(m.matrixWorld)); if (!geo.index) geo.setIndex(Array.from({ length: geo.attributes.position.count }, (_, i) => i));
    const n = geo.attributes.position.count, a = new Float32Array(n * 4), finish = paintOf(m.material as THREE.Material, m.name, _c); for (let i = 0; i < n; i++) a.set([_c.r, _c.g, _c.b, finish], i * 4);
    for (const x of Object.keys(geo.attributes)) if (x !== 'position' && x !== 'normal') geo.deleteAttribute(x);
    geo.setAttribute('aPaint', new THREE.BufferAttribute(a, 4)); (heaps.get(name) ?? heaps.set(name, []).get(name)!).push(geo); m.geometry.dispose(); (m.material as THREE.Material).dispose();
  });
  for (const [name, list] of heaps) { const mesh = new THREE.Mesh(mergeGeometries(list)!, paint); for (const g of list) g.dispose(); mesh.name = name; mesh.position.setFromMatrixPosition(at.get(name)!); out.add(mesh); }
  return out;
}

export class Toys {
  /** The lamps' glasses while they are off: same shape, dead glass. */
  private readonly dead: THREE.BufferGeometry; private readonly lit: THREE.BufferGeometry;
  private glows: THREE.Mesh[] = []; private time = 0;

  private constructor(private mule: THREE.Group, private trap: THREE.Group, private cell: THREE.Group, private clip: THREE.Mesh) {
    for (const w of WHEELS) { const m = mule.getObjectByName(w) as THREE.Mesh, twin = mule.getObjectByName(w.endsWith('l') ? 'wheel_fl' : 'wheel_fr') as THREE.Mesh; if (m !== twin) { m.geometry.dispose(); m.geometry = twin.geometry; } }
    this.lit = (mule.getObjectByName('lamps') as THREE.Mesh).geometry; this.dead = this.lit.clone(); const a = this.dead.attributes.aPaint;
    for (let i = 0; i < a.count; i++) a.setXYZW(i, 0.20, 0.19, 0.16, KINDS.indexOf('eye') + 0.2);
  }
  /** `rifle` lends its magazine: what somebody threw away is what sat in the gun. */
  static async load(rifle: THREE.Object3D): Promise<Toys> {
    const l = new GLTFLoader(), paint = new THREE.MeshStandardMaterial({ roughness: 0.6 }); paint.name = 'toy_painted';
    const [mule, trap, core] = await Promise.all(['mule', 'bear_trap', 'fuse_core'].map(k => l.loadAsync(`/assets/vehicles/${k}.glb`)));
    const clip = rifle.getObjectByName('ar_rust_mag') as THREE.Mesh | undefined; if (!clip) throw new Error('the rifle has no magazine');
    return new Toys(bake(mule.scene, MULE, paint), bake(trap.scene, TRAP, paint), bake(core.scene, CORE, paint), clip);
  }
  /** Puts every shape into the batch while the title card is up. The first cart of a match must not grow a vertex buffer in play. */
  upload(parts: PartBatch) { for (const g of [this.mule, this.trap, this.cell, this.clip, ...arsenal()]) g.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) parts.batch.geometryId(m.geometry); }); parts.batch.geometryId(this.dead); }

  cart(): THREE.Object3D { return this.mule.clone(true); }
  jaws(): THREE.Object3D { return this.trap.clone(true); }
  magazine(): THREE.Object3D { const g = new THREE.Group(), m = new THREE.Mesh(this.clip.geometry, this.clip.material), b = m.geometry.boundingBox ?? (m.geometry.computeBoundingBox(), m.geometry.boundingBox!); b.getCenter(m.position).negate(); g.add(m); g.userData.flat = b.max.x - b.min.x; return g; }
  /** Its electrodes breathe until `drop` takes it back. */
  core(): THREE.Object3D { const o = this.cell.clone(true); this.glows.push(o.getObjectByName('glow') as THREE.Mesh); return o; }
  drop(core: THREE.Object3D) { const i = this.glows.indexOf(core.getObjectByName('glow') as THREE.Mesh); if (i >= 0) this.glows.splice(i, 1); core.removeFromParent(); }
  lamps(m: THREE.Mesh, on: boolean) { m.geometry = on ? this.lit : this.dead; }
  /** Once per frame: a slow double beat, like something asleep. */
  breathe(parts: PartBatch, dt: number) {
    if (!this.glows.length) return; this.time = (this.time + dt) % 600; const f = this.time / 1.9 % 1, k = 0.20 + 0.75 * Math.exp(-f * 7) + 0.40 * (f > 0.22 ? Math.exp(-(f - 0.22) * 8) : 0);
    for (let i = 0; i < this.glows.length; i++) parts.tint(this.glows[i], _c.setScalar(k));
  }
}
