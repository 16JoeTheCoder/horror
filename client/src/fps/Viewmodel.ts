// First-person arms and weapon: the player's own skinned rig, arms only, in a depth-cleared pass.
// Arms and weapon are one batched draw call, the muzzle flash is the other.
// The same CharacterAnimController plays recoil, reload, jam and swing, so both views always agree.
import * as THREE from 'three';
import type { CharacterAnimController } from '../entities/CharacterAnimController';
import { CHOP_JOINTS } from '../entities/CharacterAnimController';
import { STANCES, type CharacterAssets } from '../entities/Characters';
import { PartBatch } from '../entities/PartBatch';
import { FlashGate, flashGeo } from '../fx/Effects';

const ARM = /^(upperArm|forearm|hand)_[lr]$/;
// Weapon grip position in camera space, hip and aimed. ADS y is derived from the sight height.
const HIP = [new THREE.Vector3(0.17, -0.24, -0.47), new THREE.Vector3(0.14, -0.20, -0.68), new THREE.Vector3(0.24, -0.26, -0.60)];
const ADS_Z = [-0.56, -0.68, -0.60];

export class Viewmodel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(52, 1, 0.01, 10);
  /** Turns the weapon about the eye, so the barrel and the sights stay on the aim point while the camera lags. */
  private pivot = new THREE.Group();
  private holder = new THREE.Group();
  private align = new THREE.Group();
  /** 0..1: a teammate on the left shoulder. CarryView sets it: that arm is busy, the pistol is alone in the right hand and heavier. */
  load = 0; private heave = 0;
  private root!: THREE.Object3D; private ctrl!: CharacterAnimController;
  private weapons: THREE.Object3D[] = [];
  private rest: { inv: THREE.Matrix4; sight: number }[] = [];
  private slot = 0; private charId = -1; private bob = 0; private raise = 0;
  /** Damped springs: sideways, up, and roll about the barrel. They move the gun, never where it points. */
  /** Magazine check: x, y, z in metres, then pitch, yaw, roll. */
  private readonly magPose = [-0.04, 0.10, -0.05, 0.35, 0.8, 0];
  private pos = [0, 0, 0]; private vel = [0, 0, 0]; private check = 0; /** 1 = lowered out of the way, both hands are building. */ private stow = 0; private kick = 0; private flash: THREE.Mesh; private flashT = 0; private gate = new FlashGate(); private clock = 0; private shot = -9;
  private key = new THREE.DirectionalLight(0xffb27a, 1.2); private hemi = new THREE.HemisphereLight(0x8b98f0, 0x2a2233, 1.25); private torch = new THREE.PointLight(0xfff0d0, 0, 3, 1.5);
  private reloading = false; private jammed = false; private t = 0; private sleeve: THREE.Object3D[] = [];
  private batch = new PartBatch(this.scene);

  constructor(readonly assets: CharacterAssets) {
    this.scene.add(this.camera, this.hemi, this.key, this.torch); this.camera.add(this.pivot); this.pivot.rotation.order = 'YXZ'; this.pivot.add(this.holder); this.holder.rotation.y = Math.PI; this.holder.add(this.align);
    this.align.matrixAutoUpdate = false; this.torch.position.set(0.1, 0.05, -0.9);
    this.flash = new THREE.Mesh(flashGeo(), new THREE.MeshBasicMaterial({ color: 0xffcf80, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true })); this.flash.visible = false;
  }

  setCharacter(id: number) {
    if (id === this.charId) return; this.charId = id;
    if (this.root) { this.batch.release(this.root); this.root.removeFromParent(); }
    const c = this.assets.spawn(id); this.root = c.root; this.ctrl = c.ctrl;
    this.weapons = [1, 2, 3].map(s => this.assets.weapon(s)); this.rest = [];
    // Measure where each hold pose puts the weapon, then cancel it: the camera decides placement,
    // the clips only contribute motion around it.
    for (let s = 1; s <= 3; s++) {
      this.ctrl.setStance(STANCES[s - 1], this.weapons[s - 1]);
      for (let i = 0; i < 30; i++) this.ctrl.update(1 / 30);
      this.root.updateMatrixWorld(true);
      const w = this.weapons[s - 1], p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(); w.matrixWorld.decompose(p, q, sc);
      if (s === 3) q.identity();
      const local = new THREE.Box3(), inv = new THREE.Matrix4().copy(w.matrixWorld).invert();
      w.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.computeBoundingBox(); local.union(m.geometry.boundingBox!.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld))); } });
      this.rest.push({ inv: new THREE.Matrix4().compose(p, q, new THREE.Vector3(1, 1, 1)).invert(), sight: local.max.y });
    }
    // Hip fire shows the left shoulder at the screen edge: run that sleeve on out of frame.
    this.sleeve = [];
    for (const o of [...this.ctrl.bones['upperArm_l'].children]) if (o.userData.skinPart) for (const k of [1, 2]) { const more = o.clone(true); more.position.y += 0.27 * k; this.ctrl.bones['upperArm_l'].add(more); this.sleeve.push(more); }
    this.align.add(this.root); this.slot = 0; this.check = this.stow = 0; this.reloading = this.jammed = false;
    // Only the arms and what they hold belong in this picture. The rest of the body is a clone nobody else uses: take it out.
    const spare: THREE.Object3D[] = [];
    this.root.traverse(o => {
      if (!(o as THREE.Mesh).isMesh) return;
      let b: THREE.Object3D | null = o; while (b && !(b.name in this.ctrl.bones && !/^(seg|stump)_/.test(b.name) && (b as THREE.Bone).isBone)) b = b.parent;
      let inWeapon = false; for (let k: THREE.Object3D | null = o; k; k = k.parent) if (this.weapons.includes(k)) inWeapon = true;
      if (!inWeapon && !(b && ARM.test(b.name))) spare.push(o); o.frustumCulled = false; o.castShadow = o.receiveShadow = false;
    });
    for (const o of spare) o.removeFromParent();
    this.batch.adopt(this.root);
    for (const w of this.weapons) w.traverse(o => { o.frustumCulled = false; });
  }

  /** Hangs something in front of the camera, drawn in the same call as the arms. Hide it with `visible`. */
  hang(o: THREE.Object3D) { this.camera.add(o); this.batch.adopt(o); }
  /** Side to side and up and down with each step, about -1..1. Shared with CarryView, so shoulder and pistol move together. */
  get step() { return this.bob; }

  fire(slot: number) {
    if (slot === 3) { this.ctrl.melee(); return; }
    this.ctrl.fire(); this.kick = 1; const chain = this.clock - this.shot < 0.3; this.shot = this.clock;
    if (this.flashT <= 0 && !this.gate.pass(this.clock)) return; this.flashT = chain ? 0.13 : 0.045; // full auto is one flame that dances, not ten that blink
    const m = this.weapons[slot - 1].getObjectByName('muzzleSocket'); if (m) { m.add(this.flash); this.flash.visible = true; this.flash.rotation.z = Math.random() * 6; this.flash.scale.setScalar(slot === 1 ? 0.8 : 0.28); }
  }
  /** Pushes the springs: aim movement in radians, sideways and landing speed in m/s. */
  push(yaw: number, pitch: number, side: number, drop: number) {
    const v = this.vel; v[0] += THREE.MathUtils.clamp(yaw * 2.2, -0.35, 0.35) - side * 0.05; v[1] -= THREE.MathUtils.clamp(pitch * 1.8, -0.3, 0.3) + drop * 0.05; v[2] += THREE.MathUtils.clamp(yaw * 9, -1.6, 1.6) + side * 0.35;
  }
  /** Muzzle position in the main camera's world. The arms use a narrower lens, so x and y are rescaled to match the screen. */
  muzzle(cam: THREE.Camera, out: THREE.Vector3) {
    const m = this.weapons[this.slot - 1]?.getObjectByName('muzzleSocket'); if (!m) return cam.getWorldPosition(out);
    m.getWorldPosition(out); const k = this.lens(cam); out.x *= k; out.y *= k; return out.applyMatrix4(cam.matrixWorld);
  }
  private lens(cam: THREE.Camera) { const f = (cam as THREE.PerspectiveCamera).fov; return f ? Math.tan(f * Math.PI / 360) / Math.tan(this.camera.fov * Math.PI / 360) : 1; }
  /** Points the barrel at a direction given in the main camera's space. */
  aim(cam: THREE.Camera, d: THREE.Vector3) { const k = this.lens(cam), z = Math.max(0.05, -d.z), x = d.x / z / k, y = d.y / z / k; this.pivot.rotation.set(Math.atan(y / Math.hypot(1, x)), -Math.atan(x), 0); }

  update(dt: number, s: { slot: number; ads: number; speed: number; grounded: boolean; roll: number; rollDir: number; reloading: boolean; jammed: boolean; magCheck: boolean; stow: boolean; fear: number; limbs: number; fire: number; light: boolean; flash: number }) {
    const c = this.ctrl;
    if (s.limbs === 0 && c.severed.size) { c.reset(); this.slot = 0; }
    CHOP_JOINTS.forEach((j, i) => { if (s.limbs & (1 << i) && !c.severed.has(j) && /_l$/.test(j) && /Arm|arm/.test(j)) c.chop(j); });
    if (s.slot !== this.slot) { this.slot = s.slot; c.setStance(STANCES[s.slot - 1], this.weapons[s.slot - 1]); this.raise = 1; this.reloading = this.jammed = false; }
    if (s.reloading && !this.reloading) c.reload(); this.reloading = s.reloading;
    if (s.jammed !== this.jammed) { this.jammed = s.jammed; c.jam(s.jammed); }
    c.update(dt);
    // One-handed pipe and pistol check: the two-handed grip would put the left arm across the view.
    if (!c.severed.has('upperArm_l')) c.bones['upperArm_l'].visible = s.slot !== 3 && this.load < 0.3 && !(s.slot === 2 && this.check > 0.2);
    for (const o of this.sleeve) o.visible = s.slot === 1 && s.ads < 0.1 && this.stow < 0.3 && !c.upperOneShot;
    this.align.matrix.copy(this.rest[s.slot - 1].inv); this.align.matrixWorldNeedsUpdate = true;

    this.raise *= Math.exp(-11 * dt); this.kick *= Math.exp(-17 * dt);
    for (let left = dt; left > 1e-5; left -= 1 / 60) { const h = Math.min(left, 1 / 60); for (let i = 0; i < 3; i++) { this.vel[i] += (-150 * this.pos[i] - 13 * this.vel[i]) * h; this.pos[i] += this.vel[i] * h; } }
    // Magazine check: the gun comes up and rolls over so the magazine faces the lens.
    const want = s.magCheck ? 1 : 0; this.check += (want - this.check) * (1 - Math.exp(-(want ? 11 : 9) * dt)); this.t += dt;
    this.stow += ((s.stow ? 1 : 0) - this.stow) * (1 - Math.exp(-(s.stow ? 9 : 13) * dt));
    const run = s.grounded && s.roll <= 0 ? Math.min(1, s.speed / 7) : 0; this.bob += dt * (6 + s.speed * 1.15) * (1 - 0.28 * this.load); this.heave += (this.load - this.heave) * (1 - Math.exp(-8 * dt));
    const L = this.heave, big = 1 + 1.7 * L, calm = 1 - s.ads * 0.88, hip = HIP[s.slot - 1], busy = s.reloading || s.jammed ? 1 : 0, ads = s.slot === 3 ? 0 : s.ads, cl = THREE.MathUtils.clamp, m = this.check, tap = m * Math.sin(this.t * 9) * 0.5;
    // Fear: the hands shake. Position only, so shots still go where the barrel points.
    const q = s.fear * s.fear * 0.0032 * (1 - s.ads * 0.6), qx = q * (Math.sin(this.t * 47) + Math.sin(this.t * 71 + 1)), qy = q * (Math.sin(this.t * 53 + 2) + Math.sin(this.t * 83));
    const x = hip.x * (1 - ads), y = THREE.MathUtils.lerp(hip.y, -(this.rest[s.slot - 1].sight + 0.014), ads), z = THREE.MathUtils.lerp(hip.z, ADS_Z[s.slot - 1], ads);
    this.holder.position.set(
      x + L * 0.045 * (1 - ads) + Math.sin(this.bob) * 0.012 * run * calm * big + cl(this.pos[0], -0.05, 0.05) * calm + qx + m * (this.magPose[0] - x * 0.35),
      y - L * 0.02 * (1 - ads) - Math.abs(Math.cos(this.bob)) * 0.014 * run * calm * big - this.raise * 0.32 - this.stow * 0.75 - s.roll * 0.16 + cl(this.pos[1], -0.045, 0.045) * calm + busy * 0.05 + qy + m * this.magPose[1],
      z + this.kick * (s.slot === 1 ? 0.035 : 0.022 + 0.02 * L) + m * this.magPose[2]);
    this.holder.rotation.set(-this.raise * 0.7 - this.stow * 0.25 + this.kick * -0.035 * calm + m * this.magPose[3] + tap * 0.03, Math.PI + m * this.magPose[4], s.roll * s.rollDir * 0.35 + L * (0.13 + Math.sin(this.bob) * 0.05 * run) * calm + cl(this.pos[2], -0.22, 0.22) * calm + m * this.magPose[5]);
    this.camera.fov = 52 - ads * 12;
    this.clock += dt; if (this.flashT > 0 && (this.flashT -= dt) <= 0) this.flash.visible = false;
    this.batch.update();
    // Borrow the world's light: warm near the fire, brighter with the torch or a muzzle flash.
    this.key.intensity = 0.25 + s.fire * 2.4; this.key.position.set(0.4, 0.8, 0.6); this.torch.intensity = (s.light ? 0.7 : 0) + s.flash * 0.12;
  }
}
