// Everything that is made of boards and tin and stands still: doors, lamps, player-built structures, wrecks. All of it is
// one batch (one draw call per pass, however many kinds), and all lamps share two lights that exist from load.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { KINDS, paintOf, partMaterial } from '../entities/partMaterial';
import { RigidBatch } from '../entities/RigidBatch';

const LAMPS = 2;
/** Lamps in the torch's own units (Forest.ts). They look a little down. */
const LAMP = { color: new THREE.Color(0xffe2b4).multiplyScalar(0.088), power: 150, reach: 42, angle: 0.72, tilt: -0.36 };
const GLASS_ON = new THREE.Color(1.0, 0.86, 0.62), GLASS_OFF = new THREE.Color(0.10, 0.10, 0.10), PILOT_ON = new THREE.Color(0.10, 0.80, 0.28), PILOT_OFF = new THREE.Color(0.05, 0.10, 0.06);
const GLOW = KINDS.indexOf('glow') + 0.5, WOOD = KINDS.indexOf('wood');
/** Finish of a glass that is off: smooth and dark. */
export const DULL = KINDS.indexOf('eye') + 0.2;
const _c = new THREE.Color(), _m = new THREE.Matrix4(), _v = new THREE.Vector3();

/** Named groups of a GLB, each as one painted geometry in the space of its own foot. `null` = the file has no such group. */
export type Groups = (name: string) => THREE.BufferGeometry | null;
export async function loadGroups(url: string): Promise<Groups> {
  const scene = (await new GLTFLoader().loadAsync(url)).scene; scene.updateMatrixWorld(true);
  return name => {
    const root = scene.getObjectByName(name), parts: THREE.BufferGeometry[] = []; if (!root) return null; const inv = root.matrixWorld.clone().invert();
    root.traverse(o => {
      const m = o as THREE.Mesh; if (!m.isMesh) return; const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(_m.multiplyMatrices(inv, m.matrixWorld)), n = g.attributes.position.count, a = new Float32Array(n * 4), mat = m.material as THREE.Material;
      // Boards that lie down carry their grain in the material's name (tools/sculta/buildables/barricade.sculta).
      let finish = paintOf(mat, m.name, _c); if (mat.name.startsWith('timber_x')) finish = WOOD + 0.05; else if (mat.name.startsWith('timber_z')) finish = WOOD + 0.25;
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); for (let i = 0; i < n; i++) a.set([_c.r, _c.g, _c.b, finish], i * 4);
      g.setAttribute('aPaint', new THREE.BufferAttribute(a, 4)); parts.push(g);
    });
    const g = mergeGeometries(parts); for (const p of parts) p.dispose(); return g;
  };
}

/** Something that wants one of the two lights: where it stands, how high its lamp hangs, and how bright it is. */
export interface Lamp { at: THREE.Vector3; yaw: number; up: number; on: boolean; /** 0..1 */ level: number }

const all = new WeakMap<THREE.Object3D, Fixtures>();

export class Fixtures {
  /** Doors, 80 structures, their glasses and the yard fit without growing. */
  readonly batch = new RigidBatch(320, 96000, partMaterial(true));
  /** The pool: always in the scene, only their strength and place change. */
  readonly lamps: THREE.SpotLight[] = [];
  private wants: Lamp[] = []; private lit: (Lamp | null)[] = new Array(LAMPS).fill(null); private near: (Lamp | null)[] = [null, null];
  private look = 0; private old: boolean[] = new Array(LAMPS).fill(true);

  /** The one set of a scene. Whoever asks first makes it. */
  static of(scene: THREE.Object3D): Fixtures { let f = all.get(scene); if (!f) all.set(scene, f = new Fixtures(scene)); return f; }
  private constructor(scene: THREE.Object3D) {
    this.batch.name = 'fixtures'; this.batch.moves = false; this.batch.hearthRange = 17; scene.add(this.batch);
    for (let i = 0; i < LAMPS; i++) {
      // Their shadow maps are drawn once and kept: walls, trees and doors stand still. Without them the light would go through the shed.
      const s = new THREE.SpotLight(LAMP.color, 0, LAMP.reach, LAMP.angle, 0.55, 0.28); s.position.set(0, -50, 0); s.target.position.set(0, -50, 1); s.castShadow = true;
      s.shadow.mapSize.set(512, 512); s.shadow.camera.near = 0.6; s.shadow.camera.far = 34; s.shadow.bias = -0.0004; s.shadow.normalBias = 0.025; s.shadow.autoUpdate = false; s.shadow.camera.userData.still = true; this.lamps.push(s); scene.add(s, s.target);
    }
  }

  hang(l: Lamp) { this.wants.push(l); this.look = 0; }
  unhang(l: Lamp) { const i = this.wants.indexOf(l); if (i >= 0) this.wants.splice(i, 1); const k = this.lit.indexOf(l); if (k >= 0) { this.lit[k] = null; this.lamps[k].intensity = 0; } this.look = 0; }
  /** Something came, went or opened: look again who is nearest and draw the kept shadow maps anew, one per frame. */
  changed() { this.look = 0; this.old.fill(true); }

  /** Once per frame (Breakables.update does it): the two lamps nearest to the camera are real. */
  update(dt: number, camera: THREE.Vector3): void {
    if ((this.look -= dt) <= 0) {
      this.look = 0.4; const best = this.near; best[0] = best[1] = null; let a = Infinity, b = Infinity;
      for (const l of this.wants) { if (!l.on) continue; const d = camera.distanceToSquared(l.at); if (d < a) { best[1] = best[0]; b = a; best[0] = l; a = d; } else if (d < b) { best[1] = l; b = d; } }
      // Whoever is lit keeps its lamp; a newcomer takes one whose owner is no longer among the nearest.
      for (let i = 0; i < LAMPS; i++) { if (this.lit[i] && this.lit[i] !== best[0] && this.lit[i] !== best[1]) this.lit[i] = null; }
      for (const l of best) if (l && l !== this.lit[0] && l !== this.lit[1]) { const i = this.lit[0] ? 1 : 0; this.lit[i] = l; this.aim(i, l); }
    }
    for (let i = 0, drawn = false; i < LAMPS; i++) {
      const l = this.lit[i], s = this.lamps[i]; s.intensity = l && l.on ? LAMP.power * l.level : 0;
      if (this.old[i] && s.intensity > 0 && !drawn) { this.old[i] = false; drawn = true; s.shadow.needsUpdate = true; } // one map per frame at most
    }
  }
  private aim(i: number, l: Lamp) {
    const o = this.lamps[i], s = Math.sin(l.yaw), c = Math.cos(l.yaw); o.position.set(l.at.x + s * 0.2, l.at.y + l.up, l.at.z + c * 0.2);
    o.target.position.copy(o.position).add(_v.set(s, LAMP.tilt, c)); o.target.updateMatrixWorld(); o.updateMatrixWorld(); this.old[i] = true;
  }

  /** The glass of a lamp (or the pilot light of a fuse box) at brightness k. */
  glass(id: number, k: number, pilot = false) {
    if (k <= 0.01) this.batch.paint(id, pilot ? PILOT_OFF : GLASS_OFF, DULL); else this.batch.paint(id, _c.copy(pilot ? PILOT_ON : GLASS_ON).multiplyScalar(pilot ? 0.8 : k * 1.5), GLOW);
  }
}

/** A floodlight strikes like a discharge tube: a stutter, then full. A damaged one never quite settles. `warm` runs 0..1 from the moment it got power. */
export function strike(warm: number, stage: number, phase: number, time: number): number {
  const t = time * 9 + phase * 40, buzz = Math.sin(t * 1.7) * Math.sin(t * 0.61 + 2) * Math.sin(t * 0.23 + phase * 9); let k = warm;
  if (k > 0 && k < 1) k = Math.sin(k * 41) > 0.2 - k ? 0.25 + 0.6 * k : 0.05;
  return stage === 2 ? k * (buzz > 0.12 ? 0.10 : 0.62) : stage === 1 ? k * (buzz > 0.42 ? 0.35 : 0.85) : k;
}
/** What the light itself keeps of `strike`, after damage. */
export const lampLevel = (k: number, stage: number) => Math.max(0, k) * (stage ? 0.55 : 1);
