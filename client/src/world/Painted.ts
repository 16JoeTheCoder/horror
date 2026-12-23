// Small things made of a handful of primitives, painted like everything PartBatch draws: one geometry per thing, no draw call.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { KINDS, type PartKind } from '../entities/partMaterial';

const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _m = new THREE.Matrix4(), _p = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);
const plain = new THREE.MeshStandardMaterial({ roughness: 0.7 }); plain.name = 'painted';
/** Linear colour, finish of partMaterial.ts, roughness. */
export type Coat = readonly [r: number, g: number, b: number, kind: PartKind, rough?: number];
type At = readonly [x: number, y: number, z: number, rx?: number, ry?: number, rz?: number];

export class Painted {
  private parts: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, c: Coat, [x, y, z, rx = 0, ry = 0, rz = 0]: At): this {
    const n = g.index ? g.toNonIndexed() : g; if (n !== g) g.dispose(); n.deleteAttribute('uv'); n.applyMatrix4(_m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), ONE));
    const k = n.attributes.position.count, a = new Float32Array(k * 4), f = KINDS.indexOf(c[3]) + (c[4] ?? 0.7); for (let i = 0; i < k; i++) a.set([c[0], c[1], c[2], f], i * 4);
    n.setAttribute('aPaint', new THREE.BufferAttribute(a, 4)); this.parts.push(n); return this;
  }
  box(w: number, h: number, l: number, c: Coat, at: At) { return this.add(new THREE.BoxGeometry(w, h, l), c, at); }
  /** Upright unless turned; `r1` is the upper end. */
  rod(r0: number, r1: number, h: number, c: Coat, at: At, n = 8) { return this.add(new THREE.CylinderGeometry(r1, r0, h, n), c, at); }
  ball(r: number, c: Coat, at: At, n = 8) { return this.add(new THREE.SphereGeometry(r, n, Math.max(4, n - 2)), c, at); }
  ring(r: number, t: number, c: Coat, at: At, n = 12, arc = Math.PI * 2) { return this.add(new THREE.TorusGeometry(r, t, 5, n, arc), c, at); }
  tube(p: readonly (readonly [number, number, number])[], r: number, c: Coat, n = 12, sides = 5) { return this.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p.map(v => new THREE.Vector3(...v))), n, r, sides), c, [0, 0, 0]); }
  mesh(name: string): THREE.Mesh { const g = mergeGeometries(this.parts)!; for (const p of this.parts) p.dispose(); this.parts.length = 0; const m = new THREE.Mesh(g, plain); m.name = name; m.castShadow = m.receiveShadow = true; return m; }
}
