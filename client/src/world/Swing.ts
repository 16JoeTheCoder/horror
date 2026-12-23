// Things that hang from a point: hooks, lanterns, curtain strips. A pendulum each. Whoever brushes past pushes it away, and
// the draught never lets it hang quite still. Oakhaven.ts and Blackwater.ts keep them in their moving batch.
import * as THREE from 'three';
import type { Batch } from './Batch';
import type { Body } from './Water';

/** `len` = where a shoulder meets it, below the pivot. */
interface Swing { id: number; p: THREE.Vector3; yaw: number; len: number; heavy: number; ax: number; az: number; vx: number; vz: number; size: number; /** Turns towards whoever is near, this many radians a second at most. */ gaze: number }
const { clamp } = THREE.MathUtils, _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _r = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

export class Swings {
  private list: Swing[] = [];
  get length() { return this.list.length; }
  clear() { this.list.length = 0; }
  /** `id` = index of its piece in the batch. */
  add(id: number, p: THREE.Vector3, yaw: number, len: number, heavy: number, size = 1, gaze = 0) { this.list.push({ id, p, yaw, len: len * size, heavy, ax: 0, az: 0, vx: 0, vz: 0, size, gaze }); }
  push(dt: number, t: number, eye: THREE.Vector3, bodies: readonly Body[]) {
    const h = Math.min(dt, 0.033); for (const s of this.list) {
      if (s.p.distanceToSquared(eye) > 1600) continue; let fx = 0.02 * Math.sin(t * 0.9 + s.id * 1.7), fz = 0.02 * Math.sin(t * 0.7 + s.id * 2.9);
      for (const b of bodies) { const dx = s.p.x + s.ax * s.len - b.x, dz = s.p.z + s.az * s.len - b.z, d = Math.hypot(dx, dz); if (d < 0.62 && s.p.y - s.len < b.y + 2.3 && s.p.y > b.y) { const f = (0.62 - d) * (14 + 26 * Math.min(4, b.speed)) / (s.heavy * (d + 0.05)); fx += dx * f; fz += dz * f; } }
      if (s.gaze) { const near = s.p.distanceToSquared(eye) < 900, want = Math.atan2(eye.x - s.p.x, eye.z - s.p.z), d = Math.atan2(Math.sin(want - s.yaw), Math.cos(want - s.yaw)); s.yaw += (near ? clamp(d * 0.35, -s.gaze, s.gaze) : s.gaze * Math.sin(t * 0.21 + s.id)) * h; }
      const g = 9.8 / Math.max(0.35, s.len), drag = 0.42; s.vx += (-g * Math.sin(s.ax) + fx * 3 - s.vx * drag) * h; s.vz += (-g * Math.sin(s.az) + fz * 3 - s.vz * drag) * h; s.ax = clamp(s.ax + s.vx * h, -0.9, 0.9); s.az = clamp(s.az + s.vz * h, -0.9, 0.9);
    }
  }
  pose(m: Batch) { for (const s of this.list) { _q.setFromEuler(_e.set(-s.az, 0, s.ax)).multiply(_r.setFromAxisAngle(UP, s.yaw)); m.mesh.setMatrixAt(m.ids[s.id], _m.compose(s.p, _q, _s.setScalar(s.size))); } }
}
