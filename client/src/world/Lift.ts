// The lift of the Hollow Mine. The cage stands still and the shaft moves: a lining of rock and iron on both sides of the bars
// and above the grate, 6 m long and repeated, sinks past it while EnvSnap.lift counts down. It stops exactly where it began,
// and by then the gate on the other side opens on a passage that leads up. One draw call, only from inside or next to it.
import * as THREE from 'three';
import { shaft, shaftMaterial } from '../textures/kit';
import { bumps, Mold, type Look } from './Mold';
import { COAL } from './Dam';
import { CAGE } from './terrain';

/** Ride in seconds (stage `lift`), metres until the lining repeats, metres of the whole ride (a multiple), and how long it takes to start and to stop. */
const RIDE = 35, STEP = 6, WAY = 48, EASE = 3.2, LOW = -7, HIGH = 0.45, LAMP = CAGE.floor + 1.7;

export class Lift {
  readonly mesh: THREE.Mesh; /** 0 = below, 1 = above. */ progress = 0; /** 0..1: light of the lamp that goes by just now. */ pulse = 0; /** m/s. */ speed = 0;
  private up = false; private at = 0; private here = false;
  constructor(scene: THREE.Object3D) { this.mesh = new THREE.Mesh(lining(), shaftMaterial()); this.mesh.name = 'shaft'; this.mesh.matrixAutoUpdate = false; this.mesh.visible = false; scene.add(this.mesh); }
  /** On every world build. */
  build(here: boolean) { this.here = here; this.up = false; this.progress = this.at = this.speed = this.pulse = 0; shaft.value.set(0, LOW, HIGH); this.mesh.visible = false; }
  /** The gate at the far end stands open: whoever joins now is above. */
  arrived() { this.up = true; }
  update(dt: number, left: number, eye: THREE.Vector3) {
    if (!this.here) return; if (left >= 0) this.up = left < 1;
    const t = left >= 0 ? THREE.MathUtils.clamp(RIDE - left, this.at, this.at + 0.5) : this.up ? RIDE : 0; // the countdown comes in steps of a snapshot, the shaft must not
    this.at = left >= 0 && this.at > 0 ? this.at + dt + (t - this.at - dt) * Math.min(1, dt * 4) : t; const s = travel(this.at), was = this.progress; this.progress = s / WAY; this.speed = left >= 0 ? Math.max(0, (this.progress - was) * WAY / Math.max(dt, 1e-3)) : 0;
    const sunk = s % STEP, d = ((LAMP - sunk + 2.3 + STEP * 1.5) % STEP) - STEP / 2; shaft.value.x = sunk; this.pulse = Math.exp(-d * d * 0.8);
    const x = eye.x - CAGE.x, z = eye.z - CAGE.z; this.mesh.visible = x * x + z * z < 324 && eye.y < 1;
  }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); }
}
/** Metres after t seconds: a slow start, an even run, a slow stop. */
function travel(t: number) { const v = WAY / (RIDE - EASE), u = Math.min(t, RIDE - t); if (t >= RIDE) return WAY; return u < EASE ? (t < RIDE / 2 ? v * t * t / (2 * EASE) : WAY - v * (RIDE - t) ** 2 / (2 * EASE)) : v * (t - EASE / 2); }

/** From LOW to one repeat above HIGH. Everything in it returns after STEP metres. */
function lining(): THREE.BufferGeometry {
  const m = new Mold(), { x, z, half, long, deep } = CAGE, V = (a: number, b: number, c: number) => new THREE.Vector3(a, b, c), top = HIGH + STEP + 0.2, IRON: Look = { layer: 'metal', tint: [0.36, 0.33, 0.30] }, H = half + deep, lamps: THREE.Vector3[] = [];
  const rock = (nu: number, f: (u: number) => [number, number, number, number]) => m.sheet(nu, Math.round((top - LOW) / 0.4), (u, v, p) => { const y = LOW + v * (top - LOW), [px, pz, nx, nz] = f(u), a = y / STEP * Math.PI * 2, k = 0.10 * (0.5 + 0.5 * bumps(px * 1.3 + Math.cos(a) * 1.6, Math.sin(a) * 1.6, pz * 1.3)); p.set(px + nx * k, y, pz + nz * k); }, (u, v) => { const y = LOW + v * (top - LOW), a = y / STEP * Math.PI * 2, c = 0.95 + 0.55 * bumps(u * 7 + Math.cos(a) * 2, Math.sin(a) * 2, 5); return { ...COAL, tint: [COAL.tint[0] * c, COAL.tint[1] * c, COAL.tint[2] * c] }; });
  for (const e of [-1, 1]) {
    rock(20, u => [x + e * H, z - e * (0.5 - u) * long * 2, -e, 0]); for (const f of [-1, 1]) rock(1, u => [x + f * (half + deep / 2) + e * (0.5 - u) * deep, z + e * (long - 0.05), 0, -e]); // the gates stay free
    for (let y = Math.floor(LOW / 1.5) * 1.5; y < top; y += 1.5) { m.beam(V(x + e * (H - 0.10), y, z - long), V(x + e * (H - 0.10), y, z + long), 0.16, 0.12, V(1, 0, 0), Math.round(y / 1.5) % 4 === 0 ? { layer: 'caution', tint: [0.7, 0.7, 0.7] } : IRON); }
    for (const a of [-2.2, 0, 2.2]) m.beam(V(x + e * (H - 0.17), LOW, z + a), V(x + e * (H - 0.17), top, z + a), 0.10, 0.08, V(1, 0, 0), { ...IRON, gloss: 0.5 }); m.beam(V(x + e * (H - 0.14), LOW, z + 1.1), V(x + e * (H - 0.14), top, z + 1.1), 0.05, 0.05, V(1, 0, 0), { layer: 'metal', tint: [0.05, 0.05, 0.05] });
    for (let y = LAMP - STEP * 2; y < top + STEP; y += STEP) for (const a of [-1.6, 1.6]) { lamps.push(V(x + e * (H - 0.22), y, z + a)); m.box(new THREE.Matrix4().makeTranslation(x + e * (H - 0.17), y, z + a), 0.05, 0.10, 0.10, IRON); m.box(new THREE.Matrix4().makeTranslation(x + e * (H - 0.24), y, z + a), 0.03, 0.065, 0.065, { layer: 'metal', tint: [1, 0.66, 0.30], glow: 3 }); }
  }
  const d = V(0, 0, 0); return m.finish((p, n, o) => { o.open = 0; o.k = 0.8; for (const l of lamps) { d.subVectors(l, p); const q = d.lengthSq(); if (q < 36) o.lamp.y += 0.9 * (0.35 + 0.65 * Math.max(0, n.dot(d) / Math.sqrt(q + 0.01))) / (0.35 + q * 0.8) * (1 - Math.sqrt(q) / 6) ** 2; } });
}
