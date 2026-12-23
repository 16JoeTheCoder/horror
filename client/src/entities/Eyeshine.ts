// Two dots where a torch finds a face between 25 and 50 metres off, and nothing round them yet: what an animal gives back. One additive InstancedMesh for all of them,
// and for the haze round what burns inside a boss. Empty, it costs no draw call.
import * as THREE from 'three';

const MAX = 84, NEAR = 25, FAR = 50, SIDES = 10;
const _m = new THREE.Matrix4(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _d = new THREE.Vector3(), _c = new THREE.Color();

/** How well a torch points at a place, 0..1. `at` is where the eyes are. A lens gives light back to where it came from, so how far the torch reaches does not matter. */
export function beamOn(lamps: readonly THREE.SpotLight[], at: THREE.Vector3): number {
  let best = 0; for (let i = 0; i < lamps.length; i++) {
    const l = lamps[i]; if (l.intensity < 4) continue; _x.copy(l.target.position).sub(l.position); _y.copy(at).sub(l.position); const a = _x.length(), b = _y.length(); if (a < 1e-4 || b < 1e-4 || b > FAR + 5) continue;
    const k = THREE.MathUtils.smoothstep(_x.dot(_y) / (a * b), 0.945, 0.985); if (k > best) best = k;
  } return best;
}
/** 0 below 25 m and above 50 m, 1 in between. */
export const shineAt = (d: number) => THREE.MathUtils.smoothstep(d, NEAR, NEAR + 3) * (1 - THREE.MathUtils.smoothstep(d, FAR - 6, FAR));

export class Eyeshine {
  private mesh: THREE.InstancedMesh; private n = 0;
  constructor(scene: THREE.Object3D) {
    const pos = [0, 0, 0], col = [1, 1, 1], idx: number[] = []; for (let ring = 0; ring < 2; ring++) for (let i = 0; i < SIDES; i++) { const a = i / SIDES * 6.2832, r = ring ? 1 : 0.42, c = ring ? 0 : 0.5; pos.push(Math.cos(a) * r, Math.sin(a) * r, 0); col.push(c, c, c); const j = (i + 1) % SIDES; if (ring) idx.push(1 + i, 1 + SIDES + i, 1 + SIDES + j, 1 + i, 1 + SIDES + j, 1 + j); else idx.push(0, 1 + i, 1 + j); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
    const m = this.mesh = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }), MAX);
    m.name = 'eyeshine'; m.setColorAt(0, _c.setScalar(0)); m.frustumCulled = false; m.count = 0; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.instanceColor!.setUsage(THREE.DynamicDrawUsage); m.renderOrder = 4; scene.add(m);
  }
  begin() { this.n = 0; }
  /** A round glow that looks at `eye`, `off` metres nearer to it than `at`. */
  dot(at: THREE.Vector3, eye: THREE.Vector3, r: number, red: number, green: number, blue: number, off = 0.06) {
    if (this.n >= MAX) return; _z.copy(eye).sub(at); const d = _z.length(); if (!(d > 0.2)) return; _z.divideScalar(d); _x.set(_z.z, 0, -_z.x); if (_x.lengthSq() < 1e-6) _x.set(1, 0, 0); _x.normalize(); _y.crossVectors(_z, _x); _d.copy(at).addScaledVector(_z, off);
    _m.makeBasis(_x.multiplyScalar(r), _y.multiplyScalar(r), _z).setPosition(_d); this.mesh.setMatrixAt(this.n, _m); this.mesh.setColorAt(this.n++, _c.setRGB(red, green, blue));
  }
  end() { const m = this.mesh; if (!this.n && !m.count) return; m.count = this.n; m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true; }
  clear() { this.begin(); this.end(); }
  dispose() { const m = this.mesh; m.removeFromParent(); m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose(); }
}
