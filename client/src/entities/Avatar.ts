// One visible squad member: drives the merged CharacterAnimController from snapshot state.
import * as THREE from 'three';
import type { PlayerSnap } from '../../../shared/protocol';
import { CARRY_LIFT, KCC_OFFSET, SPRINT_SPEED } from '../../../shared/protocol';
import { CHOP_JOINTS, type CharacterAnimController } from './CharacterAnimController';
import { STANCES, type CharacterAssets } from './Characters';
import { holdRider, ride } from './Carry';
import { dress, pumpAt, rack } from './Weapons';
import { announce, CORE_AT, fall, FALL_SEC, hang, huddle, hug, lie, nervous, newMount, odd, propped, sit, snared, type Mount } from './Poses';
import { applyPersonality } from './Personality';

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0);
const _s = new THREE.Vector3(), _w = new THREE.Vector3(), _d = new THREE.Vector3(), _o = new THREE.Vector3(), _e = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _m = new THREE.Matrix4();
const _hand = new THREE.Quaternion(), _ru = new THREE.Quaternion(), _rf = new THREE.Quaternion(), _t = new THREE.Quaternion();
/** Share of a sidestep that the pelvis turns; the thighs do the rest. All of it in the pelvis wrings the waist by 90 degrees. */
const PELVIS = 0.5;
/** The swing on top of the clip, which drives the pipe with both hands from the elbows. Seconds since the blow; how far the right wrist goes beyond
 *  the clip (metres: left, up, forward); extra turn of the chest; where the free left hand is, in the body's frame. The right shoulder goes back, then leads. */
const BLOW: readonly (readonly number[])[] = [
  [0.00, 0, 0, 0, 0, 0.20, 1.18, 0.34], [0.13, -0.08, 0.16, -0.04, -0.12, 0.17, 1.24, 0.42], [0.22, -0.04, 0.12, 0.22, 0.42, 0.33, 1.10, 0.20], [0.30, 0.00, 0.03, 0.20, 0.40, 0.38, 1.04, 0.02], [0.40, 0, 0, 0.06, 0.16, 0.30, 1.06, 0.16], [0.50, 0, 0, 0, 0, 0.20, 1.10, 0.30]];
const SWING = 0.5, ELBOW_R = new THREE.Vector3(-0.62, -0.75, -0.2).normalize(), ELBOW_L = new THREE.Vector3(0.70, -0.65, -0.3).normalize();
/** Rotation with y along `y` and x as near to `x` as that allows. */
const frame = (x: THREE.Vector3, y: THREE.Vector3, out: THREE.Quaternion) => { _y.copy(y).normalize(); _x.copy(x).addScaledVector(_y, -x.dot(_y)).normalize(); return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z.crossVectors(_x, _y))); };
const near = (v: number, on: boolean, dt: number, sec: number) => THREE.MathUtils.clamp(v + (on ? dt : -dt) / sec, 0, 1), soft = (x: number) => x * x * (3 - 2 * x);
const WALK_CLIP = 1.3, RUN_CLIP = 3.6, CROUCH_CLIP = 0.95;

/** How somebody behaves who is not one of the players (Npcs.ts). */
export type Act = 'huddle' | 'nervous' | 'odd' | 'lie';

/** Ids below this are Npcs.ts. */
const STRANGERS = -5000;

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
  /** The gun that hangs across the back, and its wire slot (CS19). */
  private back: { gun: THREE.Object3D; slot: number } | null = null;
  private lobby = false;
  private rollKey = 0; private wasRolling = false;
  private air = false; private reloading = false; private jammed = false; private full: string | null = null;
  private twist = 0; private voice = 0; private blow = SWING; private pumped = 9;
  private saved: { b: THREE.Object3D; q: THREE.Quaternion }[] = []; private kept = 0;
  /** Carrying: the part played last, how far into its pose (0..1), how limp a rider hangs (0..1), and the other one. */
  private part: 'carrier' | 'rider' = 'carrier'; private carried = false; private carryK = 0; private limp = 0; private mate: Avatar | null = null;
  private t = Math.random() * 10;
  /** A seat or a monster's grip, how far into it, and whether somebody asked for it this frame. */
  private seat = newMount(); private mounted = false; private mountK = 0;
  private tripT = 9; private tripK = 0; private plate = new THREE.Vector3(); private snareK = 0; private airK = 0; private coreK = 0; private core: THREE.Object3D | null = null;

  private act: Act | null = null; private actK = 0; private actT = 0; private look = 0; private playing: Act | null = null;

  constructor(private assets: CharacterAssets, readonly id: number, charId: number) {
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.5, 40), new THREE.MeshBasicMaterial({ color: 0x2bff6e, transparent: true, opacity: 0, depthWrite: false, fog: false, toneMapped: false }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = 0.045; this.holder.add(this.ring);
    this.setCharacter(charId);
  }

  setCharacter(charId: number) {
    if (charId === this.charId) return;
    this.hold(false); this.unsling(); this.charId = charId; this.root?.removeFromParent(); this.saved = []; this.kept = 0; this.carryK = 0;
    const c = this.assets.spawn(charId); this.root = c.root; this.ctrl = c.ctrl; this.holder.add(this.root);
    this.weapons = [1, 2, 3, 4].map(s => this.assets.weapon(s));
    this.weaponSlot = 0; this.full = null; this.air = this.reloading = this.jammed = this.wasRolling = false; this.lobby = false;
  }

  setVoice(level: number) { this.voice = level; }

  /**
   * Every frame before `updatePlaying`, or once when it changes. `other` is the one on the far end: a rider then sits square
   * on the carrier's back and turns only the chest to where they look. Without it a rider faces their own way.
   */
  carry(as: 'carrier' | 'rider' | null, other: Avatar | null = null) { this.carried = as !== null; if (as) { this.part = as; this.mate = other; } }

  /** Every frame before `updatePlaying`: a seat on the Mule (`Mules.mount`) or the grip of a monster (`Grabs.mount`), null = on their own feet. It is copied. */
  mount(m: Mount | null) { this.mounted = m !== null; if (m) { const s = this.seat; if (s.how !== m.how || s.by !== m.by) this.mountK = Math.min(this.mountK, 0.3); s.how = m.how; s.by = m.by; s.turn = m.turn; s.t = m.t; s.pos.copy(m.pos); s.quat.copy(m.quat); } }
  /** Every frame before `updatePlaying`, Npcs.ts only. `look` = where the eyes want to go, radians from the way the body faces. */
  behave(act: Act | null, look = 0) { this.act = act; this.look = look; }
  /** The plate of the trap they stand in (`Traps.under`), world space, for as long as `snare_t` runs. */
  snare(at: THREE.Vector3 | null) { if (at) this.plate.copy(at); else if (this.snareK === 0) this.plate.setScalar(NaN); }
  /** Before this body becomes a ragdoll: the core falls on its own, as a pickup. */
  private unsling() { if (!this.back) return; const g = this.back.gun; g.removeFromParent(); g.position.set(0, 0, 0); g.rotation.set(0, 0, 0); this.back = null; }
  letGo() { this.hold(false); this.coreK = 0; }
  private hold(on: boolean) {
    if (on === !!this.core) return; if (!on) { this.assets.toys.drop(this.core!); this.core = null; return; }
    this.core = this.assets.toys.core(); this.core.position.copy(CORE_AT); this.core.rotation.set(-0.10, 0.5, 0); this.ctrl.bones['spine_02'].add(this.core);
  }

  /** Campfire pose: unarmed idle plus a per-character personality layer (chef keeps his pipe). */
  updateLobby(dt: number, x: number, y: number, z: number, yaw: number) {
    if (!this.lobby) {
      this.lobby = true; this.root.userData.rim = 0; this.carried = false; this.carryK = this.mountK = this.tripK = this.snareK = this.airK = this.coreK = this.actK = 0; this.mounted = false; this.hold(false); this.unsling(); for (const w of this.weapons) w.visible = true; this.weaponSlot = 0; this.ctrl.reset(); this.ctrl.setAimPitchDeg(0);
      this.ctrl.setStance('none'); this.ctrl.resumeLoco = 'idle'; this.ctrl.setLocomotion('idle', true);
      if (this.charId === 3) this.ctrl.attachWeapon(this.weapons[2]);
    }
    this.holder.position.set(x, y, z); this.holder.rotation.set(0, yaw, 0);
    this.tick(dt, () => applyPersonality(this.charId, this.t, this.ctrl.bones, this.touch));
  }

  updatePlaying(dt: number, x: number, y: number, z: number, yaw: number, pitch: number, s: PlayerSnap) {
    // The thin line of light in a player's colour, which PartBatch reads off the root: 1 to 6, 0 = none. Never on the dead, nor on a stranger (Npcs.ts); the Extra wears the one of whom it wears.
    this.root.userData.rim = this.id > STRANGERS && !s.dead ? s.slot + 1 : 0; const c = this.ctrl;
    if (this.lobby) { this.lobby = false; this.weaponSlot = 0; }
    this.carryK = THREE.MathUtils.clamp(this.carryK + (this.carried && !s.dead ? dt : -dt) / 0.28, 0, 1);
    const k = this.carryK * this.carryK * (3 - 2 * this.carryK), rider = this.part === 'rider' && k > 0, seat = rider && this.mate ? this.mate.holder.rotation.y : yaw;
    // A rider's position is the carrier's feet plus the lift. The body hangs from the back, so it is posed from the ground up.
    this.holder.position.set(x, y - KCC_OFFSET - (rider ? CARRY_LIFT * k : 0), z); this.holder.rotation.set(0, yaw + Math.atan2(Math.sin(seat - yaw), Math.cos(seat - yaw)) * k, 0);
    this.mountK = near(this.mountK, this.mounted && !s.dead, dt, 0.16); const mk = soft(this.mountK), m = this.seat, seated = mk > 0 && (m.how === 'drive' || m.how === 'sit'), gone = mk > 0;
    if (gone) { this.holder.position.lerp(m.pos, mk); this.holder.quaternion.slerp(m.quat, mk); }
    // Snapshots only count down in steps of a tick; the fall itself runs on this clock.
    if (s.trip_t > 0 && (this.tripT > FALL_SEC || Math.abs(FALL_SEC - s.trip_t - this.tripT) > 0.12)) this.tripT = FALL_SEC - s.trip_t; else this.tripT += dt;
    const down = !gone && !s.downed && !s.dead && this.tripT < FALL_SEC; this.tripK = down ? Math.min(1, this.tripT / 0.09) * (1 - THREE.MathUtils.smoothstep(this.tripT, FALL_SEC - 0.13, FALL_SEC)) : 0;
    const well = !gone && !s.downed && !s.dead && k === 0; this.snareK = near(this.snareK, well && s.snare_t > 0 && !down, dt, 0.12); this.airK = near(this.airK, well && s.on_air && !down, dt, 0.25);
    this.hold(s.core !== 0 && !s.downed && !s.dead && !gone); this.coreK = near(this.coreK, !!this.core && !down, dt, 0.2);
    const slack = s.downed || s.dead; this.limp = this.carryK === 0 ? +slack : THREE.MathUtils.clamp(this.limp + (slack ? dt : -dt) / 0.3, 0, 1);
    this.syncLimbs(s.limbs);
    // On its sling the gun lies across the back and both arms are free.
    const slung = s.slung && !s.dead && !s.downed && !gone && !s.core && !c.severed.has('upperArm_r');
    if (slung && this.back?.slot !== s.weapon) {
      this.unsling(); const gun = this.weapons[Math.max(0, s.weapon - 1)]; this.back = { gun, slot: s.weapon }; c.setStance('none'); this.weaponSlot = 0; this.reloading = this.jammed = false;
      gun.position.set(0.0, 0.0, -0.155); gun.rotation.set(-Math.PI / 2, 0.6, Math.PI / 2); c.bones['spine_02'].add(gun); gun.visible = true;
    } else if (!slung && this.back) { this.unsling(); this.weaponSlot = 0; }
    if (!slung && s.weapon !== this.weaponSlot && !c.severed.has('upperArm_r')) { this.weaponSlot = s.weapon; c.setStance(STANCES[s.weapon - 1], this.weapons[s.weapon - 1]); this.reloading = this.jammed = false; this.pumped = 9; rack(this.weapons[3], 0); }
    if (s.weapon) dress(this.weapons[s.weapon - 1], s.atts); if (this.pumped < 1) { this.pumped += dt; rack(this.weapons[3], pumpAt(this.pumped)); }

    // One behaviour fades out before the next fades in, and a dead one is where it was put, at once.
    if (this.playing !== this.act && this.actK === 0) { this.playing = this.act; this.actT = 0; } this.actK = near(this.actK, this.playing !== null && this.playing === this.act, dt, this.playing === 'lie' ? 0.01 : 0.45); this.actT += dt; const put = s.dead && s.propped > 0 && !gone && !(rider && this.carried);

    // One-shots and overrides.
    const rolling = s.roll_t > 0 && !gone;
    if (rolling && (!this.wasRolling || s.roll_dir !== this.rollKey)) c.roll(s.roll_dir < 0 ? 'left' : 'right');
    this.wasRolling = rolling; this.rollKey = s.roll_dir;
    const full = (rider && this.carried) || gone || put ? null : s.downed || s.dead ? 'downed_crawl' : s.reviving ? 'revive_kneel' : null;
    if (full !== this.full) { this.full = full; if (full || !rolling) c.setFullBody(full); }
    const reloading = s.reload_t > 0; if (reloading && !this.reloading) c.reload(); this.reloading = reloading;
    if (s.jammed !== this.jammed) { this.jammed = s.jammed; c.jam(s.jammed); }
    c.setAimPitchDeg(THREE.MathUtils.radToDeg(pitch));

    // Gait from real ground velocity in the character's own frame (+x left, +z forward).
    const sin = Math.sin(yaw), cos = Math.cos(yaw), walks = gone || down || this.snareK > 0.5 ? 0 : 1, fwd = (s.v[0] * sin + s.v[2] * cos) * walks, left = (s.v[0] * cos - s.v[2] * sin) * walks, speed = Math.hypot(fwd, left);
    let dir = speed > 0.3 ? Math.atan2(left, fwd) : 0, back = 1;
    if (Math.abs(dir) > 1.75) { dir -= Math.sign(dir) * Math.PI; back = -1; }
    this.twist += (THREE.MathUtils.clamp(dir, -1.2, 1.2) - this.twist) * (1 - Math.exp(-12 * dt));
    c.open = s.weapon === 1 || s.weapon === 4 ? 0.06 + 0.10 * Math.max(0, this.twist) / 1.2 : s.weapon === 3 ? 0.11 * Math.max(0, this.twist) / 1.2 : 0;
    const moving = speed > 0.3, name = s.crouch && !gone ? (moving ? 'crouch_walk' : 'crouch_idle') : !moving ? 'idle' : speed > 2.4 ? 'run' : 'walk';
    const clip = s.crouch && !gone ? CROUCH_CLIP : speed > 2.4 ? RUN_CLIP : WALK_CLIP;
    c.gaitRate = moving ? back * THREE.MathUtils.clamp(speed / clip, 0.5, SPRINT_SPEED / RUN_CLIP) : 1;
    c.resumeLoco = name;
    const airborne = !s.grounded && !gone && !down && !rolling && !full && Math.abs(s.v[1]) > 1.2;
    if (airborne && !this.air) c.jump(5);
    if (!airborne && this.air) c.setLocomotion('jump_land');
    this.air = airborne;
    if (!airborne && !c.locomotion.startsWith('jump')) { const want = [...c.severed].some(j => /thigh|shin/.test(j)) ? `limp_hop_${[...c.severed].some(j => /_l$/.test(j) && /thigh|shin/.test(j)) ? 'l' : 'r'}` : name; if (c.locomotion !== want) c.setLocomotion(name); }

    if (c.weapon) c.weapon.visible = !((rider || seated) && slack) && !(seated && m.how === 'drive') && !this.core && !put; // nothing in a hand that hangs
    this.tick(dt, () => {
      if (put) { this.blow = SWING; this.root.updateMatrixWorld(true); propped(this.root, this.touch, s.propped, this.id % 2 ? 1 : -1); return; }
      if (gone) {
        this.blow = SWING; this.root.updateMatrixWorld(true); if (!seated) { hang(this.root, this.touch, mk, m); return; }
        _d.set(Math.sin(yaw), 0, Math.cos(yaw)).applyQuaternion(_t.copy(m.quat).invert()); sit(this.root, this.touch, mk, m, Math.atan2(_d.x, _d.z), pitch, this.limp, Math.hypot(s.v[0], s.v[2])); return;
      }
      if (k > 0) { this.root.updateMatrixWorld(true); if (rider) ride(this.root, this.touch, k, this.limp, Math.atan2(Math.sin(yaw - seat), Math.cos(yaw - seat)), this.t); else holdRider(this.root, this.touch, k, this.t); return; }
      if (full || rolling) { this.blow = SWING; return; }
      if (down) { this.blow = SWING; this.root.updateMatrixWorld(true); fall(this.root, this.touch, this.tripK, this.tripT); return; }
      if (Math.abs(this.twist) > 1e-3) {
        // Legs face the travel direction, chest stays on the aim line.
        const hips = c.bones['hips'], sp = c.bones['spine_01']; this.touch('hips'); this.touch('spine_01');
        _q.copy(hips.quaternion); hips.quaternion.premultiply(_q2.setFromAxisAngle(Y, this.twist * PELVIS));
        sp.quaternion.premultiply(_q).premultiply(_q2.copy(hips.quaternion).invert());
        _y.copy(Y).applyQuaternion(_q2); _q.setFromAxisAngle(_y, this.twist * (1 - PELVIS)); this.touch('thigh_l').quaternion.premultiply(_q); this.touch('thigh_r').quaternion.premultiply(_q);
      }
      if (this.actK > 0) {
        const w = soft(this.actK), f = this.playing; this.root.updateMatrixWorld(true); if (f === 'huddle') huddle(this.root, this.touch, w, this.t); else if (f === 'nervous') nervous(this.root, this.touch, w, THREE.MathUtils.smoothstep(speed, 3, 5.5), this.t); else if (f === 'odd') odd(this.root, this.touch, w, this.look, this.actT); else lie(this.root, this.touch, w); return;
      }
      if (this.snareK > 0) { this.root.updateMatrixWorld(true); this.holder.worldToLocal(_w.copy(this.plate)); const ok = Math.hypot(_w.x, _w.z) < 0.6; snared(this.root, this.touch, soft(this.snareK), ok ? _w.x : 0.12, ok ? _w.z : 0.12, this.t); }
      if (this.coreK > 0) { this.root.updateMatrixWorld(true); hug(this.root, this.touch, soft(this.coreK)); return; }
      if (this.airK > 0) { this.root.updateMatrixWorld(true); announce(this.root, this.touch, soft(this.airK), Math.min(1, this.voice / 160), this.t); return; }
      if (this.blow < SWING) { this.blow += dt; if (this.blow < SWING && c.stance === 'melee') this.strike(this.blow); }
    });
  }

  fire(slot: number) { if (slot === 3) { this.ctrl.melee(); this.blow = 0; } else { this.ctrl.fire(); if (slot === 4) this.pumped = 0; } }
  /** The arm that holds the pipe leads: the chest winds up and turns through, the right arm reaches out, the left hand lets go and swings back against it. */
  private strike(t: number) {
    let i = 1; while (BLOW[i][0] < t) i++; const a = BLOW[i - 1], b = BLOW[i], f = (t - a[0]) / (b[0] - a[0]), k = f * f * (3 - 2 * f), at = (n: number) => a[n] + (b[n] - a[n]) * k, bones = this.ctrl.bones;
    // Where the clip has the pipe, before the chest moves it.
    this.holder.updateMatrixWorld(true); bones['hand_r'].getWorldPosition(_w); bones['hand_r'].getWorldQuaternion(_hand); this.holder.getWorldQuaternion(_t); _w.add(_d.set(at(1), at(2), at(3)).applyQuaternion(_t));
    const turn = at(4); this.touch('spine_02').quaternion.premultiply(_q.setFromAxisAngle(Y, turn)); this.touch('head').quaternion.premultiply(_q.invert()); bones['spine_02'].updateMatrixWorld(true);
    this.reach('_r', ELBOW_R, 1);
    // The left hand opens within a tenth of a second and is back on the pipe when the blow is over.
    const free = THREE.MathUtils.smoothstep(t, 0, 0.09) * (1 - THREE.MathUtils.smoothstep(t, 0.34, SWING)); if (free <= 0) return;
    this.holder.localToWorld(_w.set(at(5), at(6), at(7))); this.reach('_l', ELBOW_L, free, true);
  }
  /** Two-bone arm to the wrist at _w (and the hand to _hand, or `loose`: straight on from the forearm). */
  private reach(side: '_l' | '_r', pole: THREE.Vector3, weight: number, loose = false) {
    const ua = this.touch('upperArm' + side), fa = this.touch('forearm' + side), hd = this.touch('hand' + side), l1 = fa.position.length(), l2 = hd.position.length();
    ua.getWorldPosition(_s); _d.subVectors(_w, _s); const d = THREE.MathUtils.clamp(_d.length(), Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.985); _d.normalize();
    const along = (l1 * l1 + d * d - l2 * l2) / (2 * d), out = Math.sqrt(Math.max(0, l1 * l1 - along * along)); _o.copy(pole).applyQuaternion(this.holder.getWorldQuaternion(_t)); _o.addScaledVector(_d, -_o.dot(_d)).normalize();
    _e.copy(_s).addScaledVector(_d, along).addScaledVector(_o, out); _w.copy(_s).addScaledVector(_d, d); const hinge = _d.cross(_o).normalize(); // minus (pole x reach), as the clips have it
    frame(hinge, _s.sub(_e), _ru); frame(hinge, _e.sub(_w), _rf);
    if (loose) _hand.copy(_rf); else { _t.copy(_rf).invert().multiply(_hand); _t.set(0, _t.y, 0, _t.w); if (_t.lengthSq() > 1e-8) _rf.multiply(_t.normalize()); }
    ua.parent!.getWorldQuaternion(_t).invert(); ua.quaternion.slerp(_t.multiply(_ru), weight); fa.quaternion.slerp(_ru.invert().multiply(_rf), weight); hd.quaternion.slerp(_rf.invert().multiply(_hand), weight);
  }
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
    this.ring.visible = m.opacity > 0.01 && this.mountK === 0; // a ring on the ground says nothing about somebody who is not on it
  }
  dispose() { this.hold(false); this.holder.removeFromParent(); }
}
