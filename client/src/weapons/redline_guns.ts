// Sector-9's iron (plan 3.4): the four mounted guns with their glowing barrels, tracers and steam, the lasers of the squad's rifles,
// brass in the air, and the one pooled light every muzzle shares.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameEvent, MgSnap, RedlineSnap, Vec3, WorldInit } from '../../../shared/protocol';
import type { Splatter } from '../gore/splatter';
import { type Kit, seeded } from '../zombies/context';
import type { Sounds } from '../zombies/sounds';

const TRACERS = 24, FLASHES = 6, CASINGS = 48, LASERS = 8;
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _d = new THREE.Vector3(), _a = new THREE.Vector3(), _s = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _c = new THREE.Color(), Z = new THREE.Vector3(0, 0, 1), ONE = new THREE.Vector3(1, 1, 1), NONE = new THREE.Matrix4().makeScale(0, 0, 0);

function part(g: THREE.BufferGeometry, color: number, x: number, y: number, z: number, rx = 0, rz = 0) {
  g.rotateX(rx); g.rotateZ(rz); g.translate(x, y, z); const c = new THREE.Color(color), a = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) a.set([c.r, c.g, c.b], i); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
}
const box = (c: number, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, rz = 0) => part(new THREE.BoxGeometry(w, h, d), c, x, y, z, rx, rz);
const rod = (c: number, r: number, len: number, x: number, y: number, z: number, rx = Math.PI / 2, rz = 0, sides = 10) => part(new THREE.CylinderGeometry(r, r, len, sides), c, x, y, z, rx, rz);
function merged(list: THREE.BufferGeometry[]) { const g = mergeGeometries(list); for (const o of list) o.dispose(); return g; }
/** The gun, pointing +Z, its pintle at the origin. */
const receiver = () => merged([
  box(0x23251f, 0.11, 0.13, 0.46, 0, 0.05, -0.02), box(0x1a1b17, 0.09, 0.03, 0.34, 0, 0.13, -0.04), box(0x2c2f26, 0.07, 0.08, 0.1, 0, 0.05, -0.29), rod(0x14140f, 0.017, 0.15, 0.06, 0.05, -0.34, 0), rod(0x14140f, 0.017, 0.15, -0.06, 0.05, -0.34, 0),
  box(0x101010, 0.15, 0.022, 0.03, 0, 0.05, -0.33), box(0x3a4023, 0.14, 0.17, 0.22, -0.16, -0.02, 0.03), box(0x2b3019, 0.15, 0.02, 0.23, -0.16, 0.075, 0.03), box(0x15160f, 0.008, 0.05, 0.008, 0, 0.17, 0.19), box(0x15160f, 0.05, 0.035, 0.012, 0, 0.165, -0.16),
  ...Array.from({ length: 9 }, (_, i) => rod(0x9a7a30, 0.009, 0.075, -0.075 + Math.sin(i * 0.4) * 0.012, 0.085 - i * 0.012 * (i > 3 ? 1 : 0.2), 0.0 + i * 0.012, Math.PI / 2, 0, 6)), rod(0x1c1d18, 0.025, 0.08, 0, -0.04, 0, 0),
]);
const barrel = () => merged([rod(0xffffff, 0.018, 0.62, 0, 0.055, 0.52), rod(0xffffff, 0.026, 0.07, 0, 0.055, 0.86), ...Array.from({ length: 9 }, (_, i) => rod(0xffffff, 0.031, 0.012, 0, 0.055, 0.3 + i * 0.034))]);
const tripod = () => merged([rod(0x20221c, 0.03, 0.16, 0, -0.14, 0, 0), ...[[0, 0.42, -0.5], [0.36, -0.22, 0.5], [-0.36, -0.22, 0.5]].map(([x, z]) => { const g = new THREE.CylinderGeometry(0.018, 0.026, 1, 6); g.translate(0, -0.5, 0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(x, -0.9, z).normalize())); g.scale(1, 1.0, 1); g.translate(0, -0.18, 0); const c = new THREE.Color(0x20221c), a = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) a.set([c.r, c.g, c.b], i); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; })]);

export class Guns {
  readonly light = new THREE.PointLight(0xffb45e, 0, 14, 1.8);
  private guns: THREE.InstancedMesh; private barrels: THREE.InstancedMesh; private legs: THREE.InstancedMesh; private tracers: THREE.InstancedMesh; private flashes: THREE.InstancedMesh; private casings: THREE.InstancedMesh; private beams: THREE.InstancedMesh; private dots: THREE.InstancedMesh;
  private mounts = new Map<number, Vec3>(); private shots = Array.from({ length: TRACERS }, () => ({ from: new THREE.Vector3(), dir: new THREE.Vector3(), len: 0, d: 0, on: false }));
  private brass = Array.from({ length: CASINGS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), a: 0, t: 9 })); private nextShot = 0; private nextBrass = 0; private nextFlash = 0; private flashT = new Float32Array(FLASHES);
  private recoil = [0, 0, 0, 0, 0]; private steam = [0, 0, 0, 0, 0]; private puff = 0; private rnd = seeded(13);
  /** The own player sits behind a gun: App's weapon is not drawn then. */
  mounted = false;
  /** For checks: a gun in front of the lens at this heat, with tracers and two lasers. */
  qa: number | null = null;
  constructor(private kit: Kit, private splat: Splatter, private sounds: Sounds) {
    const iron = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.65 }), hot = new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.7 });
    // The colour of an instance says how hot its barrel is: from iron to orange.
    hot.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3( 1.9, 0.35, 0.03 ) * pow( max( vColor.r - 0.09, 0.0 ) * 1.1, 1.6 );'); };
    hot.vertexColors = true; hot.customProgramCacheKey = () => 'redline-barrel';
    const add = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false };
    const make = (name: string, g: THREE.BufferGeometry, m: THREE.Material, n: number) => { const mesh = new THREE.InstancedMesh(g, m, n); mesh.name = `redline_${name}`; mesh.frustumCulled = false; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); for (let i = 0; i < n; i++) mesh.setMatrixAt(i, NONE); mesh.visible = false; kit.root.add(mesh); return mesh; };
    this.guns = make('mg', receiver(), iron, 5); this.barrels = make('mg_barrel', barrel(), hot, 5); this.legs = make('mg_tripod', tripod(), iron, 5);
    for (let i = 0; i < 5; i++) this.barrels.setColorAt(i, _c.setRGB(0.09, 0.09, 0.09));
    const streak = new THREE.BoxGeometry(0.022, 0.022, 1.4);
    this.tracers = make('tracers', streak, new THREE.MeshBasicMaterial({ ...add, color: 0xffb040, fog: false }), TRACERS);
    const star = mergeGeometries([new THREE.PlaneGeometry(0.34, 0.07), new THREE.PlaneGeometry(0.07, 0.34), new THREE.PlaneGeometry(0.16, 0.16).rotateZ(Math.PI / 4), new THREE.PlaneGeometry(0.09, 0.5).rotateX(Math.PI / 2).translate(0, 0, 0.2)]);
    this.flashes = make('muzzle', star, new THREE.MeshBasicMaterial({ ...add, color: 0xffa844, side: THREE.DoubleSide, forceSinglePass: true }), FLASHES);
    this.casings = make('casings', new THREE.CylinderGeometry(0.006, 0.006, 0.042, 5), new THREE.MeshStandardMaterial({ color: 0xb08a3a, roughness: 0.25, metalness: 0.9 }), CASINGS);
    this.beams = make('lasers', new THREE.BoxGeometry(0.004, 0.004, 1).translate(0, 0, 0.5), new THREE.MeshBasicMaterial({ ...add, color: 0xff1408, opacity: 0.42 }), LASERS);
    this.dots = make('laser_dots', new THREE.OctahedronGeometry(0.016, 1), new THREE.MeshBasicMaterial({ ...add, color: 0xff2a1a, fog: false }), LASERS);
    // In the scene itself, not under the mode's root: the warm-up must count it once.
    kit.stage.scene.add(this.light);
  }
  build(w: WorldInit) { this.mounts.clear(); for (const t of w.interacts) { const m = /^mg_(\d)$/.exec(t.key); if (m) this.mounts.set(+m[1], t.p); } }
  event(e: GameEvent) {
    if (e.kind === 'mg_shot') {
      const own = e.by === this.kit.stage.id, cam = this.kit.stage.camera;
      _p.fromArray(e.p); _d.fromArray(e.to).sub(_p); const len = _d.length(); if (len < 0.3) return; _d.divideScalar(len);
      // The own gun stands before the lens, not where the server has it.
      if (own) { this.muzzleOf(e.zone, _p); _d.fromArray(e.to).sub(_p).normalize(); }
      this.tracer(_p, _d, len); this.flash(_p, _d, own ? 0.8 : 1.1); this.recoil[e.zone] = 1;
      this.sounds.mg(Math.max(0, 1 - cam.position.distanceTo(_p) / 70));
      _a.set(-_d.z, 0.4, _d.x).normalize(); this.casing(_p.addScaledVector(_d, -0.8), _a);
    } else if (e.kind === 'shot_fx' && e.weapon === 1 && e.by === this.kit.stage.id) {
      const fps = this.kit.stage.fps; fps.vm.muzzle(this.kit.stage.camera, _p); this.splat.puff(_p, fps.aimDir, 1, 0.15, 0.05, 0x55534c, 0.7, -0.6);
      _a.set(-fps.aimDir.z, 0.5, fps.aimDir.x).normalize(); this.casing(_p.addScaledVector(fps.aimDir, -0.45), _a); this.flash(_p, fps.aimDir, 0);
    }
  }
  /** size 0 = only the light: the hands draw their own flame. */
  private flash(at: THREE.Vector3, dir: THREE.Vector3, size: number) {
    this.light.position.copy(at).addScaledVector(dir, 0.3); this.light.intensity = this.kit.stage.gentle ? 8 : 22;
    if (size <= 0) return; const i = this.nextFlash = (this.nextFlash + 1) % FLASHES; this.flashT[i] = 0.05; _q.setFromUnitVectors(Z, dir).multiply(_q2.setFromAxisAngle(Z, this.rnd() * 6.28));
    this.flashes.setMatrixAt(i, _m.compose(at, _q, _s.setScalar(size * (this.kit.stage.gentle ? 0.6 : 1) * (0.8 + 0.4 * this.rnd())))); this.flashes.instanceMatrix.needsUpdate = true; this.flashes.visible = true;
  }
  private tracer(from: THREE.Vector3, dir: THREE.Vector3, len: number) { const t = this.shots[this.nextShot = (this.nextShot + 1) % TRACERS]; t.from.copy(from); t.dir.copy(dir); t.len = len; t.d = 0; t.on = true; }
  private casing(at: THREE.Vector3, side: THREE.Vector3) { const q = this.brass[this.nextBrass = (this.nextBrass + 1) % CASINGS]; q.p.copy(at); q.v.copy(side).multiplyScalar(1.4 + this.rnd()); q.v.y += 1; q.a = this.rnd() * 6; q.t = 0; this.casings.visible = true; }
  private muzzleOf(zone: number, out: THREE.Vector3) { this.guns.getMatrixAt(zone, _m); return out.set(0, 0.055, 0.9).applyMatrix4(_m); }

  private place(i: number, x: number, y: number, z: number, yaw: number, pitch: number, legs: boolean, heat: number) {
    const back = this.recoil[i] * 0.025; _m.compose(_p.set(x - Math.sin(yaw) * back, y + this.recoil[i] * 0.004, z - Math.cos(yaw) * back), _q.setFromEuler(_e.set(-pitch, yaw, 0)), ONE); this.guns.setMatrixAt(i, _m); this.barrels.setMatrixAt(i, _m);
    this.legs.setMatrixAt(i, legs ? _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(0, yaw, 0)), ONE) : NONE);
    const k = THREE.MathUtils.clamp(heat / 100, 0, 1); this.barrels.setColorAt(i, _c.setRGB(0.09 + 0.9 * k * k, 0.09, 0.09));
  }
  private stand(red: RedlineSnap | null, dt: number) {
    const st = this.kit.stage, cam = st.camera; let any = false; this.mounted = false;
    for (let i = 0; i < 5; i++) {
      this.recoil[i] *= Math.exp(-dt * 30);
      const at = this.mounts.get(i), g: MgSnap | undefined = red?.mgs.find(m => m.zone === i), own = (!!g && g.operator === st.id && g.operator !== 0) || (this.qa !== null && i === 0);
      if (own) {
        // Behind it: the gun is held where the eye is, and points where the hands do.
        this.mounted = any = true; const dir = this.qa !== null ? cam.getWorldDirection(_d) : _d.copy(st.fps.aimDir), yaw = Math.atan2(dir.x, dir.z), pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1));
        _a.set(Math.sin(yaw), 0, Math.cos(yaw)); this.place(i, cam.position.x + _a.x * 0.72, cam.position.y - 0.36 + Math.sin(pitch) * 0.45, cam.position.z + _a.z * 0.72, yaw, pitch, !at, this.qa ?? g!.heat);
      } else if (at) { any = true; this.place(i, at[0], at[1] + 0.06, at[2], g ? g.yaw : 0, g ? g.pitch : 0, true, g?.heat ?? 0); }
      else { this.guns.setMatrixAt(i, NONE); this.barrels.setMatrixAt(i, NONE); this.legs.setMatrixAt(i, NONE); }
      const steam = g?.steam ?? (this.qa !== null && i === 0 && this.qa >= 100 ? 1 : 0);
      if (steam > 0 && this.puff <= 0) { this.muzzleOf(i, _p); this.guns.getMatrixAt(i, _m); _p.set(0, 0.07, 0.3 + this.rnd() * 0.45).applyMatrix4(_m); this.splat.puff(_p, _a.set(0, 0.7, 0), 1, 0.25, own ? 0.05 : 0.13, 0x9aa0a0, 0.9, -0.5); }
      if (steam > 0 && this.steam[i] <= 0 && this.qa === null) this.sounds.steam(Math.max(0, 1 - cam.position.distanceTo(_p.setFromMatrixPosition(_m)) / 40));
      this.steam[i] = steam;
    }
    for (const m of [this.guns, this.barrels, this.legs]) { m.visible = any; if (any) m.instanceMatrix.needsUpdate = true; }
    if (any) this.barrels.instanceColor!.needsUpdate = true;
  }
  private laser(i: number, from: THREE.Vector3, to: THREE.Vector3) {
    const len = from.distanceTo(to); _q.setFromUnitVectors(Z, _a.copy(to).sub(from).normalize()); this.beams.setMatrixAt(i, _m.compose(from, _q, _s.set(1, 1, len)));
    this.dots.setMatrixAt(i, _m.compose(to.addScaledVector(_a, -0.02), _q, ONE));
  }
  private lasers(red: RedlineSnap | null) {
    const st = this.kit.stage, s = st.snap, phys = st.phys, cam = st.camera; let n = 0;
    if (this.qa !== null) {
      cam.getWorldDirection(_d); _a.crossVectors(_d, cam.up).normalize();
      for (const k of [-1, 1]) { const from = _from.copy(cam.position).addScaledVector(_a, 1.1 * k).addScaledVector(_d, 0.5); from.y -= 0.35; const to = _to.copy(cam.position).addScaledVector(_d, 14).addScaledVector(_a, -0.8 * k); this.laser(n++, from, to); }
    } else if (s && red && phys) for (const q of red.squad) {
      if (!q.laser || n >= LASERS) continue; const p = s.players.find(p => p.id === q.id); if (!p || p.dead || p.downed || p.weapon !== 1 || !p.connected || p.vehicle || red.mgs.some(m => m.operator === q.id)) continue;
      if (q.id === st.id) {
        if (p.reload_t > 0 || st.desk.open) continue; const dir = st.fps.aimDir, end = phys.ray(cam.position, dir, 60); st.fps.vm.muzzle(cam, _from); _to.copy(cam.position).addScaledVector(dir, end); this.laser(n++, _from, _to);
      } else {
        const feet = st.where(q.id); if (!feet) continue; const c = Math.cos(p.pitch), sn = Math.sin(p.yaw), cs = Math.cos(p.yaw); _d.set(sn * c, Math.sin(p.pitch), cs * c); _eye.copy(feet); _eye.y += p.crouch ? 1.0 : 1.5;
        const end = phys.ray(_eye, _d, 60); _from.copy(_eye).addScaledVector(_d, 0.65); _from.x -= cs * 0.14; _from.z += sn * 0.14; _from.y -= 0.17; _to.copy(_eye).addScaledVector(_d, end); this.laser(n++, _from, _to);
      }
    }
    for (const m of [this.beams, this.dots]) { m.count = n; m.visible = n > 0; if (n) m.instanceMatrix.needsUpdate = true; }
  }
  update(dt: number, red: RedlineSnap | null) {
    this.puff = this.puff <= 0 ? 0.08 : this.puff - dt; this.stand(red, dt); this.lasers(red);
    if (this.qa !== null) {
      this.muzzleOf(0, _p); const cam = this.kit.stage.camera; cam.getWorldDirection(_d);
      for (let i = 0; i < 3; i++) { this.tracers.setMatrixAt(i, _m.compose(_a.copy(_p).addScaledVector(_d, 3 + i * 4.5), _q.setFromUnitVectors(Z, _d), ONE)); }
      this.tracers.visible = true; this.tracers.count = 3; this.tracers.instanceMatrix.needsUpdate = true; return;
    }
    this.light.intensity *= Math.exp(-dt * 28);
    let live = false;
    for (let i = 0; i < TRACERS; i++) {
      const t = this.shots[i]; if (!t.on) continue; t.d += 140 * dt; if (t.d >= t.len) { t.on = false; this.tracers.setMatrixAt(i, NONE); continue; }
      live = true; this.tracers.setMatrixAt(i, _m.compose(_p.copy(t.from).addScaledVector(t.dir, t.d), _q.setFromUnitVectors(Z, t.dir), ONE));
    }
    this.tracers.count = TRACERS; if (this.tracers.visible || live) this.tracers.instanceMatrix.needsUpdate = true; this.tracers.visible = live;
    live = false; for (let i = 0; i < FLASHES; i++) { if (this.flashT[i] <= 0) continue; if ((this.flashT[i] -= dt) <= 0) { this.flashes.setMatrixAt(i, NONE); this.flashes.instanceMatrix.needsUpdate = true; } else live = true; } this.flashes.visible = live;
    if (this.casings.visible) {
      live = false;
      for (let i = 0; i < CASINGS; i++) {
        const q = this.brass[i]; if (q.t > 2.5) { this.casings.setMatrixAt(i, NONE); continue; } live = true; q.t += dt;
        const g = this.kit.ground(q.p.x, q.p.z, -10) + 0.008; if (q.p.y > g) { q.v.y -= 9.8 * dt; q.p.addScaledVector(q.v, dt); q.a += 18 * dt; if (q.p.y < g) { q.p.y = g; q.v.set(0, 0, 0); } }
        this.casings.setMatrixAt(i, _m.compose(q.p, _q.setFromEuler(_e.set(q.p.y > g ? q.a : Math.PI / 2, q.a * 0.6, 0)), ONE));
      }
      this.casings.visible = live; this.casings.instanceMatrix.needsUpdate = true;
    }
  }
  dispose() { for (const m of [this.guns, this.barrels, this.legs, this.tracers, this.flashes, this.casings, this.beams, this.dots]) { m.removeFromParent(); m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose(); } this.light.removeFromParent(); this.light.dispose(); }
}
const _q2 = new THREE.Quaternion(), _from = new THREE.Vector3(), _to = new THREE.Vector3(), _eye = new THREE.Vector3();
