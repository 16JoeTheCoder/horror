// Branches something can sit on, and the bark that comes down when it lets go. Two draw calls at most: one for all branches
// (they are the only bare limbs in the woods, so a careful player learns to look for them), one for what falls, none while
// nothing does.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec3 } from '../../../shared/protocol';
import { triMaterial } from '../textures/triplanar';
import { heightAt, rng, trunkNear, trunkRadius, type WorldShape } from './terrain';

/** The branch is modelled along +Y from the middle of the trunk, its upper side towards +Z, with the seat SEAT metres out. */
const SEAT = 0.75, THICK = 0.125, MAX = 32;
/** Flakes and needles per drop, drops that can be in the air or on the ground at once, seconds they lie there, seconds they take to go. */
const CHIPS = 42, NEEDLES = 48, EACH = CHIPS + NEEDLES, DROPS = 3, LIE = 7, GO = 1.2;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

/** A bent, tapering limb through `pts` with a radius at each of them. The end is capped to a splintered point. */
function limb(pts: readonly (readonly [number, number, number, number])[], sides: number, shade: number): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3(), ring: number[][] = [];
  pts.forEach((p, i) => {
    a.fromArray(pts[Math.max(0, i - 1)] as unknown as number[]); b.fromArray(pts[Math.min(pts.length - 1, i + 1)] as unknown as number[]); d.subVectors(b, a).normalize();
    u.set(0, 0, 1).addScaledVector(d, -d.z); if (u.lengthSq() < 1e-3) u.set(1, 0, 0); u.normalize(); v.crossVectors(d, u); const r: number[] = [];
    for (let k = 0; k < sides; k++) { const t = k / sides * Math.PI * 2, lump = p[3] * (1 + 0.09 * Math.sin(k * 2.7 + i * 1.9)); r.push(p[0] + (u.x * Math.cos(t) + v.x * Math.sin(t)) * lump, p[1] + (u.y * Math.cos(t) + v.y * Math.sin(t)) * lump, p[2] + (u.z * Math.cos(t) + v.z * Math.sin(t)) * lump); }
    ring.push(r);
  });
  const put = (r: number[], k: number) => { pos.push(r[k * 3], r[k * 3 + 1], r[k * 3 + 2]); const up = Math.cos(k / sides * Math.PI * 2); col.push(...[1, 0.97, 0.92].map(c => c * shade * (0.86 + 0.22 * up))); };
  for (let i = 0; i < ring.length - 1; i++) for (let k = 0; k < sides; k++) { const n = (k + 1) % sides; put(ring[i], k); put(ring[i], n); put(ring[i + 1], n); put(ring[i], k); put(ring[i + 1], n); put(ring[i + 1], k); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals(); return g;
}
function branch(): THREE.BufferGeometry {
  const T = THICK, parts = [
    // Collar, seat, and a snapped end just beyond it: it points at whoever comes, and a longer one would hide what sits there.
    // The seat's upper side lies at z = 0: that is where feet stand.
    limb([[0, -0.05, -0.30, 0.24], [0, 0.16, -0.24, 0.21], [0.01, 0.34, -0.17, 0.165], [0.015, 0.55, -T - 0.012, 0.135], [0, SEAT, -T, T], [-0.02, 0.94, -T - 0.012, 0.108], [-0.06, 1.10, -T - 0.05, 0.088], [-0.05, 1.17, -T - 0.05, 0.05], [-0.09, 1.26, -T - 0.06, 0.004]], 8, 1),
    // It forks just before the seat, so there is wood under both feet whichever way something faces.
    limb([[0.01, 0.46, -0.15, 0.10], [0.16, 0.66, -0.115, 0.088], [0.36, 0.84, -0.09, 0.070], [0.58, 1.06, -0.02, 0.050], [0.72, 1.34, 0.10, 0.028], [0.74, 1.52, 0.20, 0.004]], 7, 0.95),
    limb([[0, 0.58, -0.15, 0.085], [-0.18, 0.76, -0.105, 0.062], [-0.34, 0.86, -0.08, 0.040], [-0.52, 0.90, -0.02, 0.004]], 6, 0.92),
    // Dead twigs, and stubs on the bare trunk above and below.
    limb([[-0.34, 0.86, -0.08, 0.030], [-0.44, 1.02, -0.16, 0.018], [-0.60, 1.16, -0.20, 0.002]], 4, 0.85), limb([[0.58, 1.06, -0.02, 0.026], [0.80, 1.10, -0.10, 0.015], [1.02, 1.22, -0.22, 0.002]], 4, 0.85), limb([[-0.01, 0.90, -T, 0.026], [0.05, 0.96, -0.30, 0.014], [0.02, 1.02, -0.50, 0.002]], 4, 0.8),
    limb([[0, 0, -1.55, 0.055], [-0.22, -0.18, -1.50, 0.042], [-0.42, -0.30, -1.52, 0.004]], 5, 0.8), limb([[0, 0, 0.95, 0.055], [0.26, 0.10, 0.99, 0.040], [0.58, 0.16, 1.10, 0.004]], 5, 0.8), limb([[0, 0, 1.62, 0.048], [-0.18, -0.24, 1.66, 0.034], [-0.30, -0.52, 1.78, 0.003]], 5, 0.8), limb([[0, 0, -0.95, 0.045], [0.10, -0.24, -0.95, 0.034], [0.14, -0.44, -1.00, 0.004]], 5, 0.8),
  ];
  const g = mergeGeometries(parts)!; for (const p of parts) p.dispose(); return g;
}

export class Perches {
  readonly branches: THREE.InstancedMesh; readonly bits: THREE.InstancedMesh;
  private world: WorldShape | null = null; private next = 0; private live = 0; private r = rng(11);
  /** Per bit: position and ground height; velocity and time until it lets go; age on the ground (-1 = falling); spin axis and speed; size. */
  private at = new Float32Array(EACH * DROPS * 4); private v = new Float32Array(EACH * DROPS * 4); private age = new Float32Array(EACH * DROPS).fill(1e9); private spin = new Float32Array(EACH * DROPS * 4); private turn = new Float32Array(EACH * DROPS); private size = new Float32Array(EACH * DROPS * 3);

  constructor(scene: THREE.Object3D) {
    // The trunk bends in a storm (Forest.ts, TRUNK): the foot of the branch goes with it, the seat does not, because the server keeps whoever sits there still.
    this.branches = new THREE.InstancedMesh(branch(), triMaterial('bark', { vertexColors: true, sway: { base: 0, height: 11, amp: 1.05, flutter: 0, limb: { at: 4.9, still: SEAT * 0.85 } } }), MAX);
    this.branches.name = 'perches'; this.branches.count = 0; this.branches.receiveShadow = true;
    // A bent flake; needles are the same shape, drawn thin. Both faces are lit, or every second one would fall unseen.
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, -0.42, 0.42, 0.10, -0.5, 0.08, 0.02, 0.5, -0.5, 0, -0.42, 0.08, 0.02, 0.5, -0.38, 0.22, 0.30], 3)); g.computeVertexNormals();
    this.bits = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), EACH * DROPS); this.bits.name = 'bark'; this.bits.count = 0; this.bits.frustumCulled = false; this.bits.receiveShadow = true; this.bits.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < EACH * DROPS; i++) { const k = i % EACH; this.bits.setColorAt(i, k < CHIPS ? _c.setHSL(0.07, 0.32, 0.12 + 0.16 * (k * 0.618 % 1)) : _c.setHSL(0.17 + 0.09 * (k * 0.618 % 1), 0.38, 0.17)); }
    scene.add(this.branches, this.bits);
  }

  /** After every world build. A map without perches draws nothing. */
  build(w: WorldShape): void {
    this.world = w; this.age.fill(1e9); this.bits.count = this.live = 0; const m = this.branches; let n = 0;
    for (const p of w.perches) {
      const t = trunkNear(w.trees, p[0], p[2]); if (!t || n >= MAX) continue; const dx = p[0] - t.p[0], dz = p[2] - t.p[2], d = Math.hypot(dx, dz) || 1, thick = 0.9 + 0.35 * trunkRadius(t, p[1]) / 0.2;
      // Local y runs from the trunk to the seat, local z is up. The seat is the server's point, exactly.
      _y.set(dx / d, 0, dz / d); _z.copy(UP); _x.crossVectors(_y, _z); _q.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
      m.setMatrixAt(n++, _m.compose(_p.set(t.p[0], p[1], t.p[2]), _q, _s.set(thick, d / SEAT, thick)));
    }
    m.count = n; m.instanceMatrix.needsUpdate = true; m.boundingSphere = null; if (n) m.computeBoundingSphere();
  }

  /** Something moves up there: bark and needles come down for about a second and lie under the branch for a while. `p` is the branch (`perch_drop`). */
  drop(p: Vec3): void {
    const w = this.world, r = this.r, from = this.next * EACH; if (!w) return; this.next = (this.next + 1) % DROPS;
    for (let k = 0; k < EACH; k++) {
      const i = from + k, o = i * 4, chip = k < CHIPS, a = r() * 6.283, d = 0.12 + 0.55 * Math.sqrt(r()), x = p[0] + Math.sin(a) * d, z = p[2] + Math.cos(a) * d;
      this.at[o] = x; this.at[o + 1] = p[1] - 0.05 - r() * 0.25; this.at[o + 2] = z; this.at[o + 3] = 0;
      // The first handful at once, the rest while it shifts its weight.
      this.v[o] = (r() - 0.5) * 0.9; this.v[o + 1] = -r() * 0.6; this.v[o + 2] = (r() - 0.5) * 0.9; this.v[o + 3] = k % 3 === 0 ? r() * 0.08 : r() * r() * 0.95;
      this.age[i] = -1; _p.set(r() - 0.5, r() - 0.5, r() - 0.5).normalize(); this.spin[o] = _p.x; this.spin[o + 1] = _p.y; this.spin[o + 2] = _p.z; this.spin[o + 3] = (chip ? 9 : 5) * (0.5 + r()); this.turn[i] = r() * 6;
      const s = chip ? 0.045 + 0.095 * r() * r() : 0.06 + 0.04 * r(); this.size[i * 3] = chip ? s : 0.006; this.size[i * 3 + 1] = chip ? s * 0.8 : 0.004; this.size[i * 3 + 2] = chip ? s * (0.9 + r()) : s;
    }
    this.live = DROPS * EACH;
  }

  update(dt: number): void {
    if (!this.live || !this.world) return; const w = this.world, m = this.bits, at = this.at, v = this.v, spin = this.spin, size = this.size; let n = 0;
    for (let i = 0; i < EACH * DROPS; i++) {
      const o = i * 4; let age = this.age[i]; if (age > LIE + GO + 0.2) continue; const chip = i % EACH < CHIPS; n = i + 1; let k = 1;
      if (age < 0) {
        if ((v[o + 3] -= dt) > 0) k = 0; // still on the branch
        else {
          // Needles sail, bark drops: drag sets how fast each may fall.
          const drag = chip ? 1.5 : 4.2, sway = chip ? 0.5 : 1.6; this.turn[i] += spin[o + 3] * dt; v[o + 1] += (-9.8 - v[o + 1] * drag) * dt; v[o] += (Math.sin(this.turn[i] * 0.7 + i) * sway - v[o] * 1.2) * dt; v[o + 2] += (Math.cos(this.turn[i] * 0.6 + i * 2) * sway - v[o + 2] * 1.2) * dt;
          at[o] += v[o] * dt; at[o + 1] += v[o + 1] * dt; at[o + 2] += v[o + 2] * dt; const g = heightAt(w, at[o], at[o + 2]) + 0.012; if (at[o + 1] <= g) { at[o + 1] = g; age = this.age[i] = 0; }
        }
      } else { age = this.age[i] += dt; k = Math.min(1, Math.max(0, (LIE + GO - age) / GO)); }
      if (age >= 0) _q.setFromAxisAngle(UP, this.turn[i]); else _q.setFromAxisAngle(_p.set(spin[o], spin[o + 1], spin[o + 2]), this.turn[i]);
      m.setMatrixAt(i, _m.compose(_p.set(at[o], at[o + 1], at[o + 2]), _q, _s.set(size[i * 3] * k, size[i * 3 + 1] * k, size[i * 3 + 2] * k)));
    }
    // Slots before n that are done were written at size 0 before they were skipped.
    m.count = this.live = n; if (n) m.instanceMatrix.needsUpdate = true;
  }
}
