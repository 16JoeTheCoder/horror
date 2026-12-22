// Tracers, muzzle flashes and impact puffs. Pooled; no lights are added or removed at runtime.
import * as THREE from 'three';
import type { Vec3 } from '../../../shared/protocol';

const _d = new THREE.Vector3(), _q = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1), _m = new THREE.Matrix4(), _s = new THREE.Vector3(), _c = new THREE.Color();
const PUFFS = 180;

export class Effects {
  private tracers: { m: THREE.Mesh; from: THREE.Vector3; dir: THREE.Vector3; d: number; max: number; speed: number; on: boolean }[] = [];
  private flashes: { m: THREE.Mesh; t: number }[] = [];
  readonly flashLight = new THREE.PointLight(0xffb060, 0, 12, 1.8);
  private puffs: THREE.InstancedMesh;
  private ps = Array.from({ length: PUFFS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), t: 0, life: 1, s: 1 }));
  private n = 0;
  constructor(scene: THREE.Scene) {
    const tg = new THREE.BoxGeometry(0.018, 0.018, 1), tm = new THREE.MeshBasicMaterial({ color: 0xffd48a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < 24; i++) { const m = new THREE.Mesh(tg, tm); m.visible = false; scene.add(m); this.tracers.push({ m, from: new THREE.Vector3(), dir: new THREE.Vector3(), d: 0, max: 0, speed: 0, on: false }); }
    const fm = new THREE.MeshBasicMaterial({ color: 0xffc46a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    for (let i = 0; i < 8; i++) { const m = new THREE.Mesh(flashGeo(), fm); m.visible = false; scene.add(m); this.flashes.push({ m, t: 0 }); }
    this.puffs = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(0.05), new THREE.MeshLambertMaterial(), PUFFS);
    this.puffs.frustumCulled = false; _m.makeScale(0, 0, 0); for (let i = 0; i < PUFFS; i++) { this.puffs.setMatrixAt(i, _m); this.puffs.setColorAt(i, _c.set(0xffffff)); }
    scene.add(this.puffs, this.flashLight);
  }
  tracer(from: THREE.Vector3, to: THREE.Vector3, speed: number) {
    const t = this.tracers.find(t => !t.on); if (!t) return;
    t.from.copy(from); t.dir.copy(to).sub(from); t.max = t.dir.length(); if (t.max < 0.5) return; t.dir.divideScalar(t.max);
    t.d = 0; t.speed = speed; t.on = true; t.m.quaternion.setFromUnitVectors(Z, t.dir); t.m.visible = true;
  }
  flash(at: THREE.Vector3, dir: THREE.Vector3, size: number, sprite = true) {
    if (sprite) { const f = this.flashes.reduce((a, b) => a.t <= b.t ? a : b); f.m.position.copy(at); f.m.quaternion.setFromUnitVectors(Z, _d.copy(dir).normalize()); f.m.rotateZ(Math.random() * 6); f.m.scale.setScalar(size); f.m.visible = true; f.t = 0.045; }
    this.flashLight.position.copy(at); this.flashLight.intensity = Math.max(this.flashLight.intensity, 26 * size);
  }
  impact(p: Vec3, n: Vec3, surface: 'world' | 'prop' | 'player') {
    const col = surface === 'player' ? 0x9a0a12 : surface === 'prop' ? 0xa8814f : 0x5a5348;
    for (let i = 0; i < 9; i++) {
      const s = this.ps[this.n = (this.n + 1) % PUFFS], j = () => (Math.random() - 0.5) * 2.2;
      s.p.fromArray(p); s.v.set(n[0] * 2.2 + j(), n[1] * 2.2 + j() + 1, n[2] * 2.2 + j()); s.t = s.life = 0.35 + Math.random() * 0.3; s.s = 0.5 + Math.random();
      this.puffs.setColorAt(this.n, _c.set(col)); this.puffs.instanceColor!.needsUpdate = true;
    }
  }
  update(dt: number) {
    for (const t of this.tracers) if (t.on) {
      t.d += t.speed * dt; const len = Math.min(3.2, t.max); if (t.d - len > t.max) { t.on = false; t.m.visible = false; continue; }
      const a = Math.max(0, t.d - len), b = Math.min(t.max, t.d); t.m.position.copy(t.from).addScaledVector(t.dir, (a + b) / 2); t.m.scale.z = Math.max(0.01, b - a);
    }
    for (const f of this.flashes) if (f.t > 0 && (f.t -= dt) <= 0) f.m.visible = false;
    this.flashLight.intensity *= Math.exp(-28 * dt);
    let dirty = false;
    this.ps.forEach((s, i) => {
      if (s.t <= 0) return; dirty = true; s.t -= dt; s.v.y -= 9 * dt; s.p.addScaledVector(s.v, dt);
      this.puffs.setMatrixAt(i, _m.compose(s.p, _q.setFromAxisAngle(Z, s.t * 14), _s.setScalar(Math.max(0, s.t / s.life) * s.s)));
    });
    if (dirty) this.puffs.instanceMatrix.needsUpdate = true;
  }
}
export function flashGeo(): THREE.BufferGeometry {
  const v: number[] = [];
  for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283, b = a + 0.32, l = i % 2 ? 0.09 : 0.17; v.push(0, 0, 0, Math.cos(a) * 0.03, Math.sin(a) * 0.03, 0.02, Math.cos((a + b) / 2) * l, Math.sin((a + b) / 2) * l, 0.05); }
  v.push(-0.03, 0, 0, 0.03, 0, 0, 0, 0, 0.3, 0, -0.03, 0, 0, 0.03, 0, 0, 0, 0.3);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); return g;
}
