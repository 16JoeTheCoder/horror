// First-person arms and weapon: the player's own skinned rig, arms only, in a depth-cleared pass.
// The same CharacterAnimController plays recoil, reload, jam and swing, so both views always agree.
import * as THREE from 'three';
import type { CharacterAnimController } from '../entities/CharacterAnimController';
import { CHOP_JOINTS } from '../entities/CharacterAnimController';
import { STANCES, type CharacterAssets } from '../entities/Characters';
import { flashGeo } from '../fx/Effects';

const ARM = /^(upperArm|forearm|hand)_[lr]$/;
// Weapon grip position in camera space, hip and aimed. ADS y is derived from the sight height.
const HIP = [new THREE.Vector3(0.17, -0.24, -0.47), new THREE.Vector3(0.14, -0.20, -0.68), new THREE.Vector3(0.24, -0.26, -0.60)];
const ADS_Z = [-0.56, -0.68, -0.60];

export class Viewmodel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(52, 1, 0.01, 10);
  private holder = new THREE.Group();
  private align = new THREE.Group();
  private root!: THREE.Object3D; private ctrl!: CharacterAnimController;
  private weapons: THREE.Object3D[] = [];
  private rest: { inv: THREE.Matrix4; sight: number }[] = [];
  private slot = 0; private charId = -1; private bob = 0; private raise = 0;
  private swayX = 0; private swayY = 0; private kick = 0; private flash: THREE.Mesh; private flashT = 0;
  private key = new THREE.DirectionalLight(0xffb27a, 1.2); private hemi = new THREE.HemisphereLight(0x8b98f0, 0x2a2233, 1.25); private torch = new THREE.PointLight(0xfff0d0, 0, 3, 1.5);
  private reloading = false; private jammed = false; private sleeve: THREE.Object3D[] = [];

  constructor(private assets: CharacterAssets) {
    this.scene.add(this.camera, this.hemi, this.key, this.torch); this.camera.add(this.holder); this.holder.rotation.y = Math.PI; this.holder.add(this.align);
    this.align.matrixAutoUpdate = false; this.torch.position.set(0.1, 0.05, -0.9);
    this.flash = new THREE.Mesh(flashGeo(), new THREE.MeshBasicMaterial({ color: 0xffcf80, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); this.flash.visible = false;
  }

  setCharacter(id: number) {
    if (id === this.charId) return; this.charId = id;
    this.root?.removeFromParent();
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
    this.align.add(this.root); this.slot = 0; this.reloading = this.jammed = false;
    this.root.traverse(o => {
      if (!(o as THREE.Mesh).isMesh) return;
      let b: THREE.Object3D | null = o; while (b && !(b.name in this.ctrl.bones && !/^(seg|stump)_/.test(b.name) && (b as THREE.Bone).isBone)) b = b.parent;
      let inWeapon = false; for (let k: THREE.Object3D | null = o; k; k = k.parent) if (this.weapons.includes(k)) inWeapon = true;
      if (!inWeapon && !(b && ARM.test(b.name))) (o as THREE.Mesh).layers.disableAll();
      o.frustumCulled = false; o.castShadow = o.receiveShadow = false;
    });
    for (const w of this.weapons) w.traverse(o => { o.frustumCulled = false; });
  }

  fire(slot: number) {
    if (slot === 3) { this.ctrl.melee(); return; }
    this.ctrl.fire(); this.kick = 1; this.flashT = 0.045;
    const m = this.weapons[slot - 1].getObjectByName('muzzleSocket'); if (m) { m.add(this.flash); this.flash.visible = true; this.flash.rotation.z = Math.random() * 6; this.flash.scale.setScalar(slot === 1 ? 0.8 : 0.28); }
  }
  look(dx: number, dy: number) { this.swayX += dx; this.swayY += dy; }
  /** Muzzle position in the main camera's world. */
  muzzle(cam: THREE.Camera, out: THREE.Vector3) {
    const m = this.weapons[this.slot - 1]?.getObjectByName('muzzleSocket'); if (!m) return cam.getWorldPosition(out);
    return m.getWorldPosition(out).applyMatrix4(cam.matrixWorld);
  }

  update(dt: number, s: { slot: number; ads: number; speed: number; grounded: boolean; roll: number; rollDir: number; reloading: boolean; jammed: boolean; limbs: number; fire: number; light: boolean; flash: number }) {
    const c = this.ctrl;
    if (s.limbs === 0 && c.severed.size) { c.reset(); this.slot = 0; }
    CHOP_JOINTS.forEach((j, i) => { if (s.limbs & (1 << i) && !c.severed.has(j) && /_l$/.test(j) && /Arm|arm/.test(j)) c.chop(j); });
    if (s.slot !== this.slot) { this.slot = s.slot; c.setStance(STANCES[s.slot - 1], this.weapons[s.slot - 1]); this.raise = 1; this.reloading = this.jammed = false; }
    if (s.reloading && !this.reloading) c.reload(); this.reloading = s.reloading;
    if (s.jammed !== this.jammed) { this.jammed = s.jammed; c.jam(s.jammed); }
    c.update(dt);
    // One-handed pipe: the two-handed grip would put the left arm across the crosshair.
    if (!c.severed.has('upperArm_l')) c.bones['upperArm_l'].visible = s.slot !== 3;
    for (const o of this.sleeve) o.visible = s.slot === 1 && s.ads < 0.1 && !c.upperOneShot;
    this.align.matrix.copy(this.rest[s.slot - 1].inv); this.align.matrixWorldNeedsUpdate = true;

    this.raise *= Math.exp(-11 * dt); this.kick *= Math.exp(-17 * dt); const d = Math.exp(-11 * dt); this.swayX *= d; this.swayY *= d;
    const run = s.grounded && s.roll <= 0 ? Math.min(1, s.speed / 7) : 0; this.bob += dt * (6 + s.speed * 1.15);
    const calm = 1 - s.ads * 0.88, hip = HIP[s.slot - 1], busy = s.reloading || s.jammed ? 1 : 0, ads = s.slot === 3 ? 0 : s.ads;
    const x = hip.x * (1 - ads), y = THREE.MathUtils.lerp(hip.y, -(this.rest[s.slot - 1].sight + 0.014), ads), z = THREE.MathUtils.lerp(hip.z, ADS_Z[s.slot - 1], ads);
    this.holder.position.set(
      x + Math.sin(this.bob) * 0.012 * run * calm + THREE.MathUtils.clamp(this.swayX, -0.05, 0.05) * calm,
      y - Math.abs(Math.cos(this.bob)) * 0.014 * run * calm - this.raise * 0.32 - s.roll * 0.16 + THREE.MathUtils.clamp(this.swayY, -0.04, 0.04) * calm + busy * 0.05,
      z + this.kick * (s.slot === 1 ? 0.035 : 0.022));
    this.holder.rotation.set(-this.raise * 0.7 + this.kick * -0.035 * calm, Math.PI + this.swayX * 0.9 * calm, s.roll * s.rollDir * 0.35);
    this.camera.fov = 52 - ads * 12;
    if (this.flashT > 0 && (this.flashT -= dt) <= 0) this.flash.visible = false;
    // Borrow the world's light: warm near the fire, brighter with the torch or a muzzle flash.
    this.key.intensity = 0.25 + s.fire * 2.4; this.key.position.set(0.4, 0.8, 0.6); this.torch.intensity = (s.light ? 0.7 : 0) + s.flash * 0.12;
  }
}
