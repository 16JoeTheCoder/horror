// What was thrown: flares that burn red on the ground, and grenades. The server moves them (`Snapshot.thrown`); this smooths the
// way, draws them all in one call, and gives the three nearest flares a real light. The three lights exist from the first frame
// on and are only turned up and down: a light that appears would recompile every material in the woods.
import * as THREE from 'three';
import type { ThrownSnap, ThrowKind } from '../../../shared/protocol';
import type { Mote, Motes } from './Motes';

const LIGHTS = 3, MAX = 12, RED = 0xff2814, POWER = 46, REACH = 17, /** Above the stick, or the ground under it burns white. */ ABOVE = 0.55;
/** Seconds a flare takes to catch, and how long before the end it begins to go. */
const CATCH = 0.5, DYING = 4;
const HALO: Mote = { life: 0.12, from: 0.34, to: 0.40, r: 2.6, g: 0.28, b: 0.12, cover: 0, lift: 0, drag: 0, streak: 0 };
const CORE: Mote = { life: 0.12, from: 0.055, to: 0.07, r: 26, g: 9, b: 5.5, cover: 0, lift: 0, drag: 0, streak: 0 };
const SPIT: Mote = { life: 0.42, from: 0.010, to: 0.004, r: 16, g: 4.2, b: 1.6, cover: 0, lift: -5, drag: 1.4, streak: 0.030 };
const SMOKE: Mote = { life: 3.4, from: 0.10, to: 0.85, r: 0.115, g: 0.026, b: 0.020, cover: 0.30, lift: 0.10, drag: 0.7, streak: 0 };
interface Thing { id: number; kind: ThrowKind; p: THREE.Vector3; to: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; spin: THREE.Vector3; fuse: number; age: number; seen: number; puff: number; spit: number; d: number; light: number }
/** One place that burns, for the ears: k 0..1. */
export interface Burning { x: number; y: number; z: number; k: number }
const _m = new THREE.Matrix4(), _s = new THREE.Vector3(), _q = new THREE.Quaternion(), _c = new THREE.Color(), _f = new THREE.Vector3(), STICK = new THREE.Vector3(1, 1, 1), EGG = new THREE.Vector3(2.5, 0.36, 2.5);

export class Flares {
  /** Reduced flashes: they burn without the least flicker. */
  gentle = false;
  /** The burning ones that have a light, in the order of the lights. k = 0: that one is out. */
  readonly burning: Burning[] = Array.from({ length: LIGHTS }, () => ({ x: 0, y: 0, z: 0, k: 0 }));
  /** Out of a hand, off the ground or a wall: at which speed. */
  onThrow: ((kind: ThrowKind, at: THREE.Vector3) => void) | null = null; onBounce: ((kind: ThrowKind, at: THREE.Vector3, speed: number) => void) | null = null;
  readonly lights: THREE.PointLight[] = []; private owner = new Int32Array(LIGHTS);
  private things: Thing[] = []; private spare: Thing[] = []; private mesh: THREE.InstancedMesh; private t = 0; private run = 0; private last = -1;

  constructor(private scene: THREE.Object3D, private motes: Motes) {
    for (let i = 0; i < LIGHTS; i++) { const l = new THREE.PointLight(RED, 0, REACH, 1.45); l.position.set(0, -60, 0); l.name = 'flare'; this.lights.push(l); scene.add(l); }
    this.mesh = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.0125, 0.18, 4, 10), new THREE.MeshLambertMaterial(), MAX); this.mesh.name = 'thrown'; this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); for (let i = 0; i < MAX; i++) this.mesh.setColorAt(i, _c.setHex(RED)); scene.add(this.mesh);
  }

  /** With every snapshot. tick tells a new one from a repeated one. */
  sync(list: readonly ThrownSnap[], tick: number): void {
    if (tick === this.last) return; const span = Math.max(1, tick - this.last) / 30; this.last = tick; this.run++;
    for (const s of list) {
      let t = this.things.find(t => t.id === s.id);
      if (!t) {
        if (this.things.length >= MAX) continue; t = this.spare.pop() ?? { id: 0, kind: 'flare', p: new THREE.Vector3(), to: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), spin: new THREE.Vector3(), fuse: 0, age: 0, seen: 0, puff: 0, spit: 0, d: 0, light: 0 };
        t.id = s.id; t.kind = s.kind; t.p.fromArray(s.p); t.to.copy(t.p); t.v.set(0, 0, 0); t.q.setFromAxisAngle(_s.set(1, 0, 0), Math.random() * 3); t.spin.set(8 + Math.random() * 6, 3, 5); t.age = s.fuse < 22 && s.kind === 'flare' ? 9 : 0; t.puff = t.spit = 0; t.light = 0; this.things.push(t); if (t.age === 0) this.onThrow?.(t.kind, t.p);
      } else {
        const x = (s.p[0] - t.to.x) / span, y = (s.p[1] - t.to.y) / span, z = (s.p[2] - t.to.z) / span, was = t.v.length(), turned = was > 0.8 ? 1 - (x * t.v.x + y * t.v.y + z * t.v.z) / (was * (Math.hypot(x, y, z) || 1)) : 0;
        if (was > 1.6 && (turned > 0.22 || (t.v.y < -1.5 && y > -0.3))) { this.onBounce?.(t.kind, t.to, was); t.spin.set(-t.v.z, was * 0.4, t.v.x).multiplyScalar(2.2); }
        t.v.set(x, y, z); t.to.fromArray(s.p); if (t.to.distanceToSquared(t.p) > 9) t.p.copy(t.to);
      }
      t.fuse = s.fuse; t.seen = this.run;
    }
    for (let i = this.things.length - 1; i >= 0; i--) if (this.things[i].seen !== this.run) { this.spare.push(this.things[i]); this.things[i] = this.things[this.things.length - 1]; this.things.pop(); }
  }

  /** Every frame. eye = the camera. */
  update(dt: number, eye: THREE.Vector3): void {
    this.t += dt; let n = 0;
    for (const t of this.things) {
      t.age += dt; t.fuse -= dt; t.p.lerp(t.to, 1 - Math.exp(-22 * dt)); const v = t.v.length(); t.d = t.p.distanceToSquared(eye);
      if (v > 0.4) { const w = t.spin.length(); t.q.premultiply(_q.setFromAxisAngle(_s.copy(t.spin).divideScalar(w || 1), Math.min(16, w) * dt)); } else { _s.set(0, 1, 0).applyQuaternion(t.q); _f.copy(_s).setY(0); if (_f.lengthSq() < 1e-4) _f.set(1, 0, 0); _q.setFromUnitVectors(_s, _f.normalize()); t.q.premultiply(_q); }
      this.mesh.setMatrixAt(n, _m.compose(t.p, t.q, t.kind === 'flare' ? STICK : EGG)); this.mesh.setColorAt(n++, _c.setHex(t.kind === 'flare' ? 0xb02a1c : 0x3f4a30));
      if (t.kind === 'flare') this.burn(t, dt);
    }
    this.mesh.count = n; if (n) { this.mesh.instanceMatrix.needsUpdate = true; this.mesh.instanceColor!.needsUpdate = true; } this.shine(dt);
  }
  private power(t: Thing) { return Math.min(1, t.age / CATCH) * THREE.MathUtils.clamp(t.fuse / DYING, 0, 1) ** 0.6; }
  private burn(t: Thing, dt: number) {
    const k = this.power(t); if (k <= 0 || t.d > 80 * 80) return; _s.set(0, 0.10, 0).applyQuaternion(t.q).add(t.p); const w = this.gentle ? 1 : 0.9 + 0.1 * Math.sin(this.t * 23 + t.id);
    // The glow is laid down anew several times a second, so it follows without a trail of its own.
    if ((t.spit -= dt) <= 0) { t.spit = 0.05; this.motes.add(HALO, _s.x, _s.y, _s.z, 0, 0, 0, k * w); this.motes.add(CORE, _s.x, _s.y, _s.z, 0, 0, 0, k * w); if (t.d < 900 && !this.gentle) for (let i = 0; i < 2; i++) this.motes.add(SPIT, _s.x, _s.y, _s.z, (Math.random() - 0.5) * 2.4, 0.8 + Math.random() * 1.9, (Math.random() - 0.5) * 2.4, k); }
    if ((t.puff -= dt) <= 0 && t.d < 1600) { t.puff = 0.16; this.motes.add(SMOKE, _s.x, _s.y + 0.08, _s.z, (Math.random() - 0.5) * 0.25, 0.55 + Math.random() * 0.25, (Math.random() - 0.5) * 0.25, k); }
  }
  /** The three nearest keep the lights they have; a light only moves to another flare once it is dark. */
  private shine(dt: number) {
    for (let i = 0; i < LIGHTS; i++) {
      const l = this.lights[i], b = this.burning[i]; let t = this.owner[i] ? this.find(this.owner[i]) : null;
      if (t && l.intensity > 0) { let nearer = 0; for (const o of this.things) if (o.kind === 'flare' && o.d < t.d) nearer++; if (nearer >= LIGHTS + 1) t = null; }
      const want = t ? POWER * this.power(t) * (this.gentle ? 1 : 0.93 + 0.05 * Math.sin(this.t * 17 + i * 2) + 0.03 * Math.sin(this.t * 41 + i)) : 0; l.intensity += (want - l.intensity) * (1 - Math.exp(-14 * dt)); if (!t && l.intensity < 0.3) { l.intensity = 0; this.owner[i] = 0; }
      if (t) { l.position.set(t.p.x, t.p.y + ABOVE, t.p.z); b.x = t.p.x; b.y = t.p.y; b.z = t.p.z; } b.k = l.intensity / POWER;
      if (!this.owner[i]) { let best: Thing | null = null; for (const o of this.things) if (o.kind === 'flare' && !this.lit(o.id) && (!best || o.d < best.d)) best = o; if (best) { this.owner[i] = best.id; l.position.set(best.p.x, best.p.y + ABOVE, best.p.z); } }
    }
  }
  private find(id: number) { for (const t of this.things) if (t.id === id) return t; return null; }
  private lit(id: number) { for (let i = 0; i < LIGHTS; i++) if (this.owner[i] === id) return true; return false; }
  clear(): void { this.spare.push(...this.things); this.things.length = 0; this.mesh.count = 0; this.last = -1; for (let i = 0; i < LIGHTS; i++) { this.owner[i] = 0; this.lights[i].intensity = 0; this.burning[i].k = 0; } }
  dispose(): void { for (const l of this.lights) this.scene.remove(l); this.scene.remove(this.mesh); this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.mesh.dispose(); }
}
