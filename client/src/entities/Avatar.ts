// One visible squad member: drives the merged CharacterAnimController from snapshot state.
import * as THREE from 'three';
import type { PlayerSnap } from '../../../shared/protocol';
import { CARRY_LIFT, KCC_OFFSET, SPRINT_SPEED } from '../../../shared/protocol';
import { CHOP_JOINTS, type CharacterAnimController } from './CharacterAnimController';
import { STANCES, type CharacterAssets } from './Characters';
import { holdRider, ride } from './Carry';
import { applyPersonality } from './Personality';

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0);
const WALK_CLIP = 1.3, RUN_CLIP = 3.6, CROUCH_CLIP = 0.95;

export class Avatar {
  readonly holder = new THREE.Group();
  root!: THREE.Object3D;
  ctrl!: CharacterAnimController;
  readonly ring: THREE.Mesh;
  charId = -1;
  /** Ragdoll owns the visuals while set. */
  hidden = false;
  private weapons: THREE.Object3D[] = [];
  private weaponSlot = 0;
  private lobby = false;
  private rollKey = 0; private wasRolling = false;
  private air = false; private reloading = false; private jammed = false; private full: string | null = null;
  private twist = 0; private voice = 0;
  private saved: { b: THREE.Object3D; q: THREE.Quaternion }[] = []; private kept = 0;
  /** Carrying: the part played last, how far into its pose (0..1), how limp a rider hangs (0..1), and the other one. */
  private part: 'carrier' | 'rider' = 'carrier'; private carried = false; private carryK = 0; private limp = 0; private mate: Avatar | null = null;
  private t = Math.random() * 10;

  constructor(private assets: CharacterAssets, readonly id: number, charId: number) {
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.5, 40), new THREE.MeshBasicMaterial({ color: 0x2bff6e, transparent: true, opacity: 0, depthWrite: false, fog: false, toneMapped: false }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = 0.045; this.holder.add(this.ring);
    this.setCharacter(charId);
  }

  setCharacter(charId: number) {
    if (charId === this.charId) return;
    this.charId = charId; this.root?.removeFromParent(); this.saved = []; this.kept = 0; this.carryK = 0;
    const c = this.assets.spawn(charId); this.root = c.root; this.ctrl = c.ctrl; this.holder.add(this.root);
    this.weapons = [1, 2, 3].map(s => this.assets.weapon(s));
    this.weaponSlot = 0; this.full = null; this.air = this.reloading = this.jammed = this.wasRolling = false; this.lobby = false;
  }

  setVoice(level: number) { this.voice = level; }

  /**
   * Every frame before `updatePlaying`, or once when it changes. `other` is the one on the far end: a rider then sits square
   * on the carrier's back and turns only the chest to where they look. Without it a rider faces their own way.
   */
  carry(as: 'carrier' | 'rider' | null, other: Avatar | null = null) { this.carried = as !== null; if (as) { this.part = as; this.mate = other; } }

  /** Campfire pose: unarmed idle plus a per-character personality layer (chef keeps his pipe). */
  updateLobby(dt: number, x: number, y: number, z: number, yaw: number) {
    if (!this.lobby) {
      this.lobby = true; this.carried = false; this.carryK = 0; for (const w of this.weapons) w.visible = true; this.weaponSlot = 0; this.ctrl.reset(); this.ctrl.setAimPitchDeg(0);
      this.ctrl.setStance('none'); this.ctrl.resumeLoco = 'idle'; this.ctrl.setLocomotion('idle', true);
      if (this.charId === 3) this.ctrl.attachWeapon(this.weapons[2]);
    }
    this.holder.position.set(x, y, z); this.holder.rotation.y = yaw;
    this.tick(dt, () => applyPersonality(this.charId, this.t, this.ctrl.bones, this.touch));
  }

  updatePlaying(dt: number, x: number, y: number, z: number, yaw: number, pitch: number, s: PlayerSnap) {
    const c = this.ctrl;
    if (this.lobby) { this.lobby = false; this.weaponSlot = 0; }
    this.carryK = THREE.MathUtils.clamp(this.carryK + (this.carried && !s.dead ? dt : -dt) / 0.28, 0, 1);
    const k = this.carryK * this.carryK * (3 - 2 * this.carryK), rider = this.part === 'rider' && k > 0, seat = rider && this.mate ? this.mate.holder.rotation.y : yaw;
    // A rider's position is the carrier's feet plus the lift. The body hangs from the back, so it is posed from the ground up.
    this.holder.position.set(x, y - KCC_OFFSET - (rider ? CARRY_LIFT * k : 0), z); this.holder.rotation.y = yaw + Math.atan2(Math.sin(seat - yaw), Math.cos(seat - yaw)) * k;
    const slack = s.downed || s.dead; this.limp = this.carryK === 0 ? +slack : THREE.MathUtils.clamp(this.limp + (slack ? dt : -dt) / 0.3, 0, 1);
    this.syncLimbs(s.limbs);
    if (s.weapon !== this.weaponSlot && !c.severed.has('upperArm_r')) { this.weaponSlot = s.weapon; c.setStance(STANCES[s.weapon - 1], this.weapons[s.weapon - 1]); this.reloading = this.jammed = false; }

    // One-shots and overrides.
    const rolling = s.roll_t > 0;
    if (rolling && (!this.wasRolling || s.roll_dir !== this.rollKey)) c.roll(s.roll_dir < 0 ? 'left' : 'right');
    this.wasRolling = rolling; this.rollKey = s.roll_dir;
    const full = rider && this.carried ? null : s.downed || s.dead ? 'downed_crawl' : s.reviving ? 'revive_kneel' : null;
    if (full !== this.full) { this.full = full; if (full || !rolling) c.setFullBody(full); }
    const reloading = s.reload_t > 0; if (reloading && !this.reloading) c.reload(); this.reloading = reloading;
    if (s.jammed !== this.jammed) { this.jammed = s.jammed; c.jam(s.jammed); }
    c.setAimPitchDeg(THREE.MathUtils.radToDeg(pitch));

    // Gait from real ground velocity in the character's own frame (+x left, +z forward).
    const sin = Math.sin(yaw), cos = Math.cos(yaw), fwd = s.v[0] * sin + s.v[2] * cos, left = s.v[0] * cos - s.v[2] * sin, speed = Math.hypot(fwd, left);
    let dir = speed > 0.3 ? Math.atan2(left, fwd) : 0, back = 1;
    if (Math.abs(dir) > 1.75) { dir -= Math.sign(dir) * Math.PI; back = -1; }
    this.twist += (THREE.MathUtils.clamp(dir, -1.2, 1.2) - this.twist) * (1 - Math.exp(-12 * dt));
    const moving = speed > 0.3, name = s.crouch ? (moving ? 'crouch_walk' : 'crouch_idle') : !moving ? 'idle' : speed > 2.4 ? 'run' : 'walk';
    const clip = s.crouch ? CROUCH_CLIP : speed > 2.4 ? RUN_CLIP : WALK_CLIP;
    c.gaitRate = moving ? back * THREE.MathUtils.clamp(speed / clip, 0.5, SPRINT_SPEED / RUN_CLIP) : 1;
    c.resumeLoco = name;
    const airborne = !s.grounded && !rolling && !full && Math.abs(s.v[1]) > 1.2;
    if (airborne && !this.air) c.jump(5);
    if (!airborne && this.air) c.setLocomotion('jump_land');
    this.air = airborne;
    if (!airborne && !c.locomotion.startsWith('jump')) { const want = [...c.severed].some(j => /thigh|shin/.test(j)) ? `limp_hop_${[...c.severed].some(j => /_l$/.test(j) && /thigh|shin/.test(j)) ? 'l' : 'r'}` : name; if (c.locomotion !== want) c.setLocomotion(name); }

    if (c.weapon) c.weapon.visible = !(rider && slack); // nothing in a hand that hangs
    this.tick(dt, () => {
      if (k > 0) { this.root.updateMatrixWorld(true); if (rider) ride(this.root, this.touch, k, this.limp, Math.atan2(Math.sin(yaw - seat), Math.cos(yaw - seat)), this.t); else holdRider(this.root, this.touch, k, this.t); return; }
      if (full || rolling || Math.abs(this.twist) < 1e-3) return;
      // Legs face the travel direction, chest stays on the aim line.
      const hips = c.bones['hips'], sp = c.bones['spine_01']; this.touch('hips'); this.touch('spine_01');
      _q.copy(hips.quaternion);
      hips.quaternion.premultiply(_q2.setFromAxisAngle(Y, this.twist));
      sp.quaternion.premultiply(_q).premultiply(_q2.copy(hips.quaternion).invert());
    });
  }

  fire(slot: number) { if (slot === 3) this.ctrl.melee(); else this.ctrl.fire(); }
  muzzle(out: THREE.Vector3) { const m = this.ctrl.weapon?.getObjectByName('muzzleSocket'); return m ? m.getWorldPosition(out) : this.holder.getWorldPosition(out).add(new THREE.Vector3(0, 1.3, 0)); }

  /** Applies newly severed limbs, or a full reset when the mask clears. */
  syncLimbs(mask: number) {
    const c = this.ctrl;
    if (mask === 0 && c.severed.size) { c.reset(); this.full = null; this.weaponSlot = 0; c.setLocomotion('idle'); }
    CHOP_JOINTS.forEach((j, i) => { if (mask & (1 << i) && !c.severed.has(j)) c.chop(j); });
  }

  // The mixer skips channels whose value did not change, so every bone the extra layer edits is put
  // back to the controller's own output before the next controller update.
  private touch = (name: string) => {
    const b = this.ctrl.bones[name]; for (let i = 0; i < this.kept; i++) if (this.saved[i].b === b) return b;
    const s = this.saved[this.kept] ??= { b, q: new THREE.Quaternion() }; this.kept++; s.b = b; s.q.copy(b.quaternion); return b;
  };
  private tick(dt: number, layer: () => void) {
    this.t += dt;
    for (let i = 0; i < this.kept; i++) this.saved[i].b.quaternion.copy(this.saved[i].q); this.kept = 0; this.root.position.set(0, 0, 0);
    this.ctrl.update(dt); layer();
    this.root.visible = !this.hidden;
    const m = this.ring.material as THREE.MeshBasicMaterial, v = Math.min(1, this.voice / 120);
    m.opacity += ((v > 0.08 ? 0.35 + v * 0.65 : 0) - m.opacity) * Math.min(1, dt * 12);
    this.ring.scale.setScalar(1 + v * 0.28 + Math.sin(this.t * 9) * 0.05 * v);
    this.ring.visible = m.opacity > 0.01;
  }
  dispose() { this.holder.removeFromParent(); }
}
