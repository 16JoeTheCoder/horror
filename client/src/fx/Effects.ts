// Tracers, muzzle flashes and impact puffs: three instanced pools, at most three draw calls, none while nothing happens.
// No lights or materials are added or removed at runtime.
import * as THREE from 'three';
import type { Vec3 } from '../../../shared/protocol';

const Z = new THREE.Vector3(0, 0, 1), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
const PUFFS = 180, TRACERS = 24, FLASHES = 8;
/** At most three flashes in any one second: beyond that, flicker is dangerous to photosensitive players (WCAG 2.3.1). */
export class FlashGate {
  private at = [-9, -9, -9]; private i = 0;
  /** now = seconds on any clock that is not faster than the real one. False = this would be the fourth. */
  pass(now: number) { if (now - this.at[this.i] < 1) return false; this.at[this.i] = now; this.i = (this.i + 1) % 3; return true; }
}
/** Seconds a light stays on after a shot once shots follow each other, and its share of a single flash. */
const HOLD = 0.5, STEADY = 0.45;
const j22 = () => (Math.random() - 0.5) * 2.2;

export class Effects {
  private ts = Array.from({ length: TRACERS }, () => ({ from: new THREE.Vector3(), dir: new THREE.Vector3(), q: new THREE.Quaternion(), d: 0, max: 0, speed: 0, on: false }));
  private fs = Array.from({ length: FLASHES }, () => ({ m: new THREE.Matrix4(), t: 0, at: new THREE.Vector3(), last: -9, gate: new FlashGate() }));
  /** For photosensitive players: shots light the woods less. */
  gentle = false; private now = 0; private gate = new FlashGate(); private shot = -9; private hold = 0; private steady = 0; private eased = false;
  private ps = Array.from({ length: PUFFS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), t: 0, life: 1, s: 1, col: 0 }));
  readonly flashLight = new THREE.PointLight(0xffb060, 0, 12, 1.8);
  private tracers: THREE.InstancedMesh; private flashes: THREE.InstancedMesh; private puffs: THREE.InstancedMesh; private n = 0;
  constructor(scene: THREE.Scene) {
    const glow = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false };
    this.tracers = new THREE.InstancedMesh(new THREE.BoxGeometry(0.018, 0.018, 1), new THREE.MeshBasicMaterial({ ...glow, color: 0xffd48a, opacity: 0.85 }), TRACERS);
    this.flashes = new THREE.InstancedMesh(flashGeo(), new THREE.MeshBasicMaterial({ ...glow, color: 0xffc46a, opacity: 0.95, side: THREE.DoubleSide, forceSinglePass: true }), FLASHES);
    this.puffs = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(0.05), new THREE.MeshLambertMaterial(), PUFFS); for (let i = 0; i < PUFFS; i++) this.puffs.setColorAt(i, _c.set(0xffffff));
    for (const m of [this.tracers, this.flashes, this.puffs]) { m.frustumCulled = false; m.count = 0; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m); }
    scene.add(this.flashLight);
  }
  tracer(from: THREE.Vector3, to: THREE.Vector3, speed: number) {
    const t = this.ts.find(t => !t.on); if (!t) return;
    t.from.copy(from); t.dir.copy(to).sub(from); t.max = t.dir.length(); if (t.max < 0.5) return; t.dir.divideScalar(t.max);
    t.d = 0; t.speed = speed; t.on = true; t.q.setFromUnitVectors(Z, t.dir);
  }
  flash(at: THREE.Vector3, dir: THREE.Vector3, size: number, sprite = true) {
    if (sprite) this.flare(at, dir, size);
    // Automatic fire is one glow that stays until the gun is quiet, not ten flashes a second.
    const level = 26 * size * (this.gentle ? 0.35 : 1), chain = this.now - this.shot < HOLD; this.shot = this.now;
    if (this.hold > 0) { this.hold = HOLD; if (at.distanceToSquared(this.flashLight.position) < 9) this.flashLight.position.copy(at); return; }
    if (!this.gate.pass(this.now)) return;
    this.flashLight.position.copy(at); this.eased = chain; if (chain) { this.hold = HOLD; this.steady = level * STEADY; } this.flashLight.intensity = Math.max(this.flashLight.intensity, chain ? this.steady : level);
  }
  /** An explosion borrows the light of the guns: larger, further, and slower to go. size 1 = a grenade. */
  blast(at: THREE.Vector3, size: number) {
    if (!this.gate.pass(this.now)) return; const l = this.flashLight; l.position.copy(at); l.distance = 34; this.hold = 0; this.eased = false; this.slow = 1; l.intensity = Math.max(l.intensity, 190 * size * (this.gentle ? 0.25 : 1));
  }
  private slow = 0;
  /** The flame at the muzzle. A gun that keeps firing keeps its flame lit instead of blinking. */
  private flare(at: THREE.Vector3, dir: THREE.Vector3, size: number) {
    let f = this.fs[0]; for (const o of this.fs) { if (this.now - o.last < 1.2 && o.at.distanceToSquared(at) < 2) { f = o; break; } if (o.last < f.last) f = o; }
    const chain = this.now - f.last < 0.3; f.last = this.now; f.at.copy(at); if (f.t <= 0 && !f.gate.pass(this.now)) return;
    f.m.compose(at, _q.setFromUnitVectors(Z, _p.copy(dir).normalize()).multiply(_q2.setFromAxisAngle(Z, Math.random() * 6)), _s.setScalar(size)); f.t = chain ? 0.13 : 0.045;
  }
  /** size < 1 for a hit right in front of the lens, where a chip would cover the picture. */
  impact(p: Vec3, n: Vec3, surface: 'world' | 'prop' | 'player', size = 1) {
    const col = surface === 'player' ? 0x9a0a12 : surface === 'prop' ? 0xa8814f : 0x5a5348;
    for (let i = 0; i < 9; i++) {
      const s = this.ps[this.n = (this.n + 1) % PUFFS];
      s.p.fromArray(p); s.v.set(n[0] * 2.2 + j22(), n[1] * 2.2 + j22() + 1, n[2] * 2.2 + j22()); s.t = s.life = 0.35 + Math.random() * 0.3; s.s = (0.5 + Math.random()) * size; s.col = col;
    }
  }
  update(dt: number) {
    let n = 0; this.now += dt;
    for (const t of this.ts) if (t.on) {
      t.d += t.speed * dt; const len = Math.min(3.2, t.max); if (t.d - len > t.max) { t.on = false; continue; }
      const a = Math.max(0, t.d - len), b = Math.min(t.max, t.d); this.tracers.setMatrixAt(n++, _m.compose(_p.copy(t.from).addScaledVector(t.dir, (a + b) / 2), t.q, _s.set(1, 1, Math.max(0.01, b - a))));
    }
    this.tracers.count = n; if (n) this.tracers.instanceMatrix.needsUpdate = true;
    n = 0; for (const f of this.fs) if (f.t > 0) { this.flashes.setMatrixAt(n++, f.m); f.t -= dt; }
    this.flashes.count = n; if (n) this.flashes.instanceMatrix.needsUpdate = true;
    this.hold -= dt; this.flashLight.intensity = Math.max(this.flashLight.intensity * Math.exp((this.slow ? -6.5 : this.eased && this.hold <= 0 ? -9 : -28) * dt), this.hold > 0 ? this.steady : 0);
    if (this.slow && this.flashLight.intensity < 1.5) { this.slow = 0; this.flashLight.distance = 12; }
    n = 0;
    for (const s of this.ps) {
      if (s.t <= 0) continue; s.t -= dt; s.v.y -= 9 * dt; s.p.addScaledVector(s.v, dt);
      this.puffs.setColorAt(n, _c.set(s.col)); this.puffs.setMatrixAt(n++, _m.compose(s.p, _q.setFromAxisAngle(Z, s.t * 14), _s.setScalar(Math.max(0, s.t / s.life) * s.s)));
    }
    this.puffs.count = n; if (n) { this.puffs.instanceMatrix.needsUpdate = true; this.puffs.instanceColor!.needsUpdate = true; }
  }
}
export function flashGeo(): THREE.BufferGeometry {
  const v: number[] = [];
  for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283, b = a + 0.32, l = i % 2 ? 0.09 : 0.17; v.push(0, 0, 0, Math.cos(a) * 0.03, Math.sin(a) * 0.03, 0.02, Math.cos((a + b) / 2) * l, Math.sin((a + b) / 2) * l, 0.05); }
  v.push(-0.03, 0, 0, 0.03, 0, 0, 0, 0, 0.3, 0, -0.03, 0, 0, 0.03, 0, 0, 0, 0.3);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); return g;
}
