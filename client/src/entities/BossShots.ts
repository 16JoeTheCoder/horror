// What the two of them throw: a signpost out of her crown, a cabinet out of its back. It is in the hand from the moment it tears loose, flies in an arc that ends where and when the server
// said, sticks there, and sinks into the mud after a while. Instances of the monsters' own batch: no draw call, no shader, nothing allocated after the start.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GRIP, RELEASE, type BossKind } from './BossMoves';
import { KINDS, type PartKind } from './partMaterial';
import type { RigidBatch } from './RigidBatch';

const POOL = 6, STAY = 7, SINK = 1.6, WHITE = new THREE.Color(1, 1, 1);
interface Shot { kind: BossKind; node: THREE.Object3D; id: number; on: boolean; boss: number; t: number; due: number; seed: number; from: THREE.Vector3; to: THREE.Vector3 }
/** Hand of a boss in the world. False = it has none left, or is gone. */
export type HandOf = (boss: number, at: THREE.Vector3) => boolean;
const _h = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), clamp = THREE.MathUtils.clamp, ease = (x: number) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };

export function painted(g: THREE.BufferGeometry, kind: PartKind, rough: number, c: readonly [number, number, number]): THREE.BufferGeometry {
  const o = g.index ? g.toNonIndexed() : g; if (o !== g) g.dispose(); o.deleteAttribute('uv'); const n = o.attributes.position.count, a = new Float32Array(n * 4); for (let i = 0; i < n; i++) a.set([...c, KINDS.indexOf(kind) + rough], i * 4); o.setAttribute('aPaint', new THREE.BufferAttribute(a, 4)); return o;
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => { const g = new THREE.BoxGeometry(w, h, d); g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1))); return g; };
const merge = (l: THREE.BufferGeometry[]) => { const g = mergeGeometries(l)!; for (const o of l) o.dispose(); return g; };
/** Its lower end is what goes into the ground. */
function signpost(): THREE.BufferGeometry {
  const arrow = (w: number, h: number, y: number, flip: number, tilt: number) => { const s = new THREE.Shape(); s.moveTo(-0.12, -h / 2).lineTo(w * 0.8, -h / 2).lineTo(w, 0).lineTo(w * 0.8, h / 2).lineTo(-0.12, h / 2).closePath(); const g = new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: false }); g.rotateZ(tilt); g.rotateY(flip); g.translate(0, y, flip ? 0.06 : 0.045); return g; };
  return merge([painted(box(0.10, 2.1, 0.085, 0, 1.0, 0), 'wood', 0.9, [0.30, 0.21, 0.12]), painted(new THREE.ConeGeometry(0.07, 0.35, 5).rotateX(Math.PI).translate(0, -0.17, 0), 'wood', 0.9, [0.38, 0.27, 0.16]), painted(arrow(0.85, 0.20, 1.72, 0, 0.05), 'wood', 0.9, [0.30, 0.17, 0.075]), painted(arrow(0.72, 0.18, 1.42, Math.PI, -0.04), 'wood', 0.9, [0.27, 0.15, 0.07]),
    painted(box(0.40, 0.035, 0.008, 0.34, 1.755, 0.080, 0, 0, 0.05), 'plain', 0.8, [0.6, 0.56, 0.42]), painted(box(0.28, 0.035, 0.008, 0.30, 1.690, 0.080, 0, 0, 0.05), 'plain', 0.8, [0.6, 0.56, 0.42]), painted(new THREE.IcosahedronGeometry(0.09, 0).translate(0, 0.05, 0), 'gore', 0.3, [0.3, 0.035, 0.035])]);
}
function cabinet(): THREE.BufferGeometry {
  const l = [painted(box(0.74, 1.05, 0.56, 0, 0.45, 0), 'metal', 0.6, [0.13, 0.145, 0.15]), painted(box(0.60, 0.30, 0.02, 0, 0.72, 0.285), 'eye', 0.1, [0.012, 0.020, 0.020])];
  for (let i = 0; i < 4; i++) l.push(painted(box(0.62, 0.085, 0.03, 0, 0.06 + i * 0.115, 0.285), 'metal', 0.45, [0.21, 0.22, 0.22])); for (let i = 0; i < 6; i++) l.push(painted(box(0.022, 0.022, 0.012, -0.26 + i * 0.095, 0.06 + (i * 7 % 4) * 0.115, 0.305), 'glow', 0.4, i % 3 ? [0.10, 0.75, 0.62] : [0.9, 0.12, 0.05]));
  for (let i = 0; i < 4; i++) { const c = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-0.22 + i * 0.15, 0.6 - i * 0.1, -0.27), new THREE.Vector3(-0.35 + i * 0.25, 0.3, -0.75), new THREE.Vector3(-0.30 + i * 0.22, -0.25 - 0.1 * (i % 2), -0.55 - 0.12 * i)); l.push(painted(new THREE.TubeGeometry(c, 7, 0.021, 5), 'leather', 0.5, [0.022, 0.022, 0.024])); }
  l.push(painted(new THREE.IcosahedronGeometry(0.16, 0).translate(0.1, 0.25, -0.28), 'gore', 0.3, [0.3, 0.035, 0.035])); return merge(l);
}

export class BossShots {
  private shots: Shot[] = []; private geo: Record<BossKind, THREE.BufferGeometry> = { matriarch: signpost(), abomination: cabinet() };
  constructor(private batch: RigidBatch, private hand: HandOf) {
    for (const kind of ['matriarch', 'abomination'] as const) for (let i = 0; i < POOL; i++) { const node = new THREE.Object3D(); node.matrixAutoUpdate = false; node.name = `shot_${kind}`; const id = batch.attachNode(node, batch.geometryId(this.geo[kind]), WHITE, 0); batch.show(id, false); this.shots.push({ kind, node, id, on: false, boss: 0, t: 0, due: 1, seed: i * 1.7 + 0.4, from: new THREE.Vector3(), to: new THREE.Vector3() }); }
  }
  /** At the `throw` event, once for everybody it is meant for. */
  throw(kind: BossKind, boss: number, to: readonly [number, number, number], due: number) {
    let s: Shot | null = null; for (const o of this.shots) if (o.kind === kind && (!s || (!o.on && s.on) || (o.on === s.on && o.t > s.t))) s = o; if (!s) return;
    s.on = true; s.boss = boss; s.t = 0; s.due = Math.max(RELEASE + 0.2, due); s.to.fromArray(to); s.from.copy(s.to).setY(s.to.y + 5); this.hand(boss, s.from);
  }
  /** Shot out of its hands, or the arms are gone: what has not left them yet never will. */
  cancel(boss: number) { for (const s of this.shots) if (s.on && s.boss === boss && s.t < RELEASE) this.off(s); }
  update(dt: number) {
    for (const s of this.shots) {
      if (!s.on) continue; s.t += dt; const t = s.t, n = s.node; this.batch.show(s.id, t > GRIP); if (t <= GRIP) { this.hand(s.boss, s.from); continue; } const sign = s.kind === 'matriarch';
      if (t < RELEASE) { if (this.hand(s.boss, _h)) s.from.copy(_h); n.position.copy(s.from); n.quaternion.setFromEuler(_e.set(sign ? 1.2 : 0.4, s.seed, 1.1)); }
      else if (t < s.due) {
        const k = (t - RELEASE) / (s.due - RELEASE), d = s.from.distanceTo(s.to), top = 1.6 + 0.16 * d; n.position.lerpVectors(s.from, s.to, k); n.position.y += 4 * top * k * (1 - k);
        // Point first at the end, whatever it did on the way.
        const spin = (1 - k) * (sign ? 9 : 5); n.quaternion.setFromAxisAngle(_h.set(Math.cos(s.seed), 0.3, Math.sin(s.seed)).normalize(), spin).multiply(_q.setFromEuler(_e.set(0.35 * Math.sin(s.seed * 5), s.seed * 3, 0.32 * Math.cos(s.seed * 3))));
      } else {
        const a = t - s.due; if (a > STAY + SINK) { this.off(s); continue; } const quiver = 0.10 * Math.exp(-a * 5) * Math.sin(a * 44); n.position.copy(s.to); n.position.y += (sign ? -0.22 : -0.12) - 2.3 * ease((a - STAY) / SINK); n.quaternion.setFromEuler(_e.set(0.35 * Math.sin(s.seed * 5) + quiver, s.seed * 3, 0.32 * Math.cos(s.seed * 3) - quiver * 0.6));
      }
      n.updateMatrix(); n.matrixWorld.copy(n.matrix);
    }
  }
  private off(s: Shot) { s.on = false; s.boss = 0; this.batch.show(s.id, false); }
  clear() { for (const s of this.shots) if (s.on) this.off(s); }
  dispose() { this.clear(); for (const s of this.shots) this.batch.drop(s.id); this.shots.length = 0; for (const g of Object.values(this.geo)) g.dispose(); }
}
