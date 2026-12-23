// The way something was dragged: two heels and what ran out in between, from where a body fell to where it sits now. One InstancedMesh for all of them, written once when it happens.
import * as THREE from 'three';
import type { GameEvent } from '../../../shared/protocol';

const TRAILS = 6, MARKS = 60, ROWS = 8;
const _m = new THREE.Matrix4(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Color();
const rand = (n: number) => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };

/** One metre of it along Z, one wide. Thin at the edges and never the same width twice; the alpha is in the vertices. */
function smear(): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], nor: number[] = [], idx: number[] = []; const strip = (x: number, w: number, a: number, seed: number) => {
    for (let i = 0; i <= ROWS; i++) { const z = i / ROWS - 0.5, end = i % ROWS ? 1 : 0.55, r = rand(seed + i % ROWS), l = rand(seed + 20 + i % ROWS), dx = (r - 0.5) * 0.06, k = a * (0.55 + 0.45 * l) * end; for (const [u, f] of [[-0.5, 0], [-0.22, 1], [0.22, 1], [0.5, 0]]) { pos.push(x + dx + u * w * (0.7 + 0.6 * (u < 0 ? r : l)), 0, z * 1.12); nor.push(0, 1, 0); const wet = 0.7 + 0.3 * l; col.push(wet, wet, wet, k * f); } }
    const b = pos.length / 3 - (ROWS + 1) * 4; for (let i = 0; i < ROWS; i++) for (let j = 0; j < 3; j++) { const v = b + i * 4 + j; idx.push(v, v + 4, v + 1, v + 1, v + 4, v + 5); }
  };
  strip(0, 0.70, 0.80, 1); strip(-0.15, 0.13, 0.95, 41); strip(0.13, 0.12, 0.9, 83);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); g.setIndex(idx); return g;
}

export class Hoard {
  private mesh: THREE.InstancedMesh; private next = 0; private top = 0;
  constructor(scene: THREE.Object3D) {
    const m = this.mesh = new THREE.InstancedMesh(smear(), new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), TRAILS * MARKS);
    m.name = 'hoard'; m.setColorAt(0, _c.setScalar(0)); m.frustumCulled = false; m.receiveShadow = true; m.count = 0; m.renderOrder = 1; scene.add(m);
  }
  /** The oldest trail gives way to the seventh. */
  event(e: Extract<GameEvent, { kind: 'hoard' }>) {
    const m = this.mesh, base = this.next * MARKS, path = e.path, n = Math.min(MARKS, path.length - 1); if (n < 1) return; this.next = (this.next + 1) % TRAILS; this.top = Math.max(this.top, base + MARKS);
    for (let i = 0; i < MARKS; i++) {
      if (i >= n) { m.setMatrixAt(base + i, _m.makeScale(0, 0, 0)); continue; } _a.fromArray(path[i]); _b.fromArray(path[i + 1]); _z.copy(_b).sub(_a); const l = _z.length(); if (l < 1e-3) { m.setMatrixAt(base + i, _m.makeScale(0, 0, 0)); continue; } _z.divideScalar(l); _x.set(_z.z, 0, -_z.x); if (_x.lengthSq() < 1e-6) _x.set(1, 0, 0); _x.normalize(); _y.crossVectors(_z, _x);
      // It bled most where it lay, and it was let down once or twice on the way.
      const r = rand(e.target * 31 + i * 7), run = i / n, w = (0.75 + 0.5 * r) * (1.25 - 0.45 * run), pool = r > 0.93 ? 1.6 : 1; _m.makeBasis(_x.multiplyScalar(w * pool), _y, _z.multiplyScalar(l)).setPosition(_a.lerp(_b, 0.5).setY(_a.y + 0.022)); m.setMatrixAt(base + i, _m); const c = 1 - 0.35 * run; m.setColorAt(base + i, _c.setRGB(0.12 * c, 0.006 * c, 0.009 * c));
    }
    m.count = this.top; m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true;
  }
  clear() { this.next = this.top = this.mesh.count = 0; }
  dispose() { const m = this.mesh; m.removeFromParent(); m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose(); }
}
