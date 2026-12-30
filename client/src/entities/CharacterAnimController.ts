// CharacterAnimController: layered locomotion + weapon upper body, quaternion aim pitch,
// analytic 2-bone left-hand IK, dismemberment. One instance per SkeletonUtils.clone() of master_rig.glb.
import * as THREE from 'three';

export type Stance = 'rifle' | 'pistol' | 'melee' | 'none';
export const LOWER_BONES = ['root', 'hips', 'thigh_l', 'thigh_r', 'shin_l', 'shin_r', 'foot_l', 'foot_r'];
export const UPPER_BONES = ['spine_01', 'spine_02', 'neck', 'head', 'clavicle_l', 'upperArm_l', 'forearm_l', 'hand_l',
  'clavicle_r', 'upperArm_r', 'forearm_r', 'hand_r'];
export const CHOP_JOINTS = ['neck', 'upperArm_l', 'upperArm_r', 'forearm_l', 'forearm_r', 'thigh_l', 'thigh_r', 'shin_l', 'shin_r'];
const FULL_BODY = new Set(['roll_left', 'roll_right', 'revive_kneel', 'downed_crawl']);
const HOLD: Record<Stance, string | null> = { rifle: 'hold_rifle', pistol: 'hold_pistol', melee: 'hold_melee', none: null };
const HOLD_L = new THREE.Vector3(-0.032, -0.085, 0);       // left hand hold point (manifest.holdPoints.hand_l)
const POLE_L = new THREE.Vector3(0.75, -0.65, -0.1).normalize(); // elbow outward + down (same as authoring)
const AIM_SPLIT = { spine_01: 0.20, spine_02: 0.35, head: 0.45, clavicle: 0.45 };
const FADE = 0.12;
const RELOAD_EVENTS = { magDrop: 0.22, magGrab: 0.50, magSeat: 0.85 };

type Slot = 'lower' | 'upper' | 'full';
interface Ent { action: THREE.AnimationAction; slot: Slot; w: number; target: number; fade: number }

const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _q4 = new THREE.Quaternion();
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _box = new THREE.Box3();

function filterClip(c: THREE.AnimationClip, bones: string[], suffix: string) {
  const set = new Set(bones);
  return new THREE.AnimationClip(c.name + suffix, c.duration, c.tracks.filter(t => set.has(t.name.split('.')[0])).map(t => t.clone()));
}
function frameQuat(x: THREE.Vector3, y: THREE.Vector3, out: THREE.Quaternion) {
  const Y = _v3.copy(y).normalize();
  const X = _v4.copy(x).addScaledVector(Y, -x.dot(Y)).normalize();
  const Z = new THREE.Vector3().crossVectors(X, Y);
  return out.setFromRotationMatrix(_m.makeBasis(X, Y, Z));
}

export interface Debris { obj: THREE.Object3D; vel: THREE.Vector3; ang: THREE.Vector3; sleep: boolean; axis: THREE.Vector3 }

export class CharacterAnimController {
  readonly root: THREE.Object3D;
  readonly mixer: THREE.AnimationMixer;
  readonly bones: Record<string, THREE.Object3D> = {};
  readonly clips: Record<string, THREE.AnimationClip> = {};
  stance: Stance = 'none';
  locomotion = 'idle';
  aimPitch = 0;                 // radians, + = look up, clamped to +-70 deg
  ikWeight = 1;
  /** Radians the chest turns back from its bladed hold, which has the left shoulder in front. The gun arm and the head do not turn with it.
   *  Avatar sets it: a body whose legs go left and whose chest points right looks wrung out. 0 = exactly the clips, as the viewmodel needs them. */
  open = 0;
  gaitRate = 1;                 // playback rate of the lower-body gait (ground speed / clip speed, negative = backwards)
  weapon: THREE.Object3D | null = null;
  readonly severed = new Set<string>();
  readonly debris: Debris[] = [];
  onEvent?: (name: string) => void;
  private ents = new Map<string, Ent>();
  private additive!: THREE.AnimationAction;
  upperOneShot: string | null = null;
  private fullName: string | null = null;
  private airTimer = -1;
  private lastUpperTime = 0;
  private handMag: THREE.Object3D | null = null;
  private blood: { pts: THREE.Points; vel: Float32Array; life: number; src: THREE.Object3D }[] = [];

  constructor(root: THREE.Object3D, clips: THREE.AnimationClip[], readonly scene?: THREE.Object3D) {
    this.root = root;
    root.traverse(o => { if (o.name) this.bones[o.name] = this.bones[o.name] ?? o; });
    root.traverse(o => { if (o.name.startsWith('stump_')) o.visible = false; });
    this.mixer = new THREE.AnimationMixer(root);
    for (const c of clips) this.clips[c.name] = c;
    for (const c of clips) {
      const add = (key: string, clip: THREE.AnimationClip, slot: Slot) => {
        const a = this.mixer.clipAction(clip); a.enabled = true; a.setEffectiveWeight(0); a.play();
        this.ents.set(key, { action: a, slot, w: 0, target: 0, fade: /revive|downed/.test(c.name) && slot === 'full' ? 0.35 : FADE });
      };
      if (c.name === 'fire_recoil') continue;
      add(`full:${c.name}`, c, 'full');                       // unfiltered (full body / unarmed locomotion)
      add(`lower:${c.name}`, filterClip(c, LOWER_BONES, '#lower'), 'lower');
      add(`upper:${c.name}`, filterClip(c, UPPER_BONES, '#upper'), 'upper');
    }
    for (const e of this.ents.values()) {
      const name = e.action.getClip().name.split('#')[0];
      if (!this.loops(name)) { e.action.setLoop(THREE.LoopOnce, 1); e.action.clampWhenFinished = true; e.action.stop(); }
    }
    const fire = filterClip(this.clips['fire_recoil'], UPPER_BONES, '#add');
    THREE.AnimationUtils.makeClipAdditive(fire);
    this.additive = this.mixer.clipAction(fire);
    this.additive.blendMode = THREE.AdditiveAnimationBlendMode;
    this.additive.setLoop(THREE.LoopOnce, 1); this.additive.clampWhenFinished = false;
    this.setLocomotion('idle', true);
  }

  private loops(n: string) { return !['jump_start', 'jump_land', 'roll_left', 'roll_right', 'fire_recoil', 'reload', 'melee_swing'].includes(n); }
  private ent(k: string) { return this.ents.get(k)!; }
  private activate(slot: Slot, key: string | null, instant = false, restart = false) {
    for (const [k, e] of this.ents) {
      if (e.slot !== slot) continue;
      const on = k === key; e.target = on ? 1 : 0;
      if (on && (restart || !e.action.isRunning())) { e.action.reset(); e.action.play(); }
      if (instant) e.w = e.target;
    }
  }
  private lowerUsesFull() { return this.stance === 'none'; }

  // ---------- public state API ----------
  setLocomotion(name: string, instant = false) {
    const legs = (['thigh_l', 'shin_l'].some(j => this.severed.has(j)) ? 'l' : '') + (['thigh_r', 'shin_r'].some(j => this.severed.has(j)) ? 'r' : '');
    if (legs.length === 2) { this.setFullBody('downed_crawl'); return; }
    if (legs.length === 1 && !name.startsWith('jump')) name = `limp_hop_${legs}`;
    const prev = this.locomotion; this.locomotion = name;
    const lk = this.lowerKey(name);
    const ne = this.ent(lk);
    // phase-sync between cyclic gaits so feet don't skate during the blend
    const pe = this.ents.get(this.lowerKey(prev));
    const cyclic = (n: string) => ['walk', 'run', 'crouch_walk', 'limp_hop_l', 'limp_hop_r'].includes(n);
    if (pe && prev !== name && cyclic(prev) && cyclic(name) && pe.w > 0) {
      ne.action.play(); ne.action.time = (pe.action.time / pe.action.getClip().duration) * ne.action.getClip().duration;
      this.activateLower(lk, instant, false);
    } else this.activateLower(lk, instant, !this.loops(name));
  }
  private lowerKey(n: string) { return (this.lowerUsesFull() ? 'full:' : 'lower:') + n; }
  private activateLower(key: string, instant: boolean, restart: boolean) {
    // lower slot = 'lower:*' entries, or unfiltered 'full:*' locomotion entries when unarmed
    for (const [k, e] of this.ents) {
      const isLoco = e.slot === 'lower' || (e.slot === 'full' && !FULL_BODY.has(k.slice(5)) && !(k.slice(5) in HOLDNAMES));
      if (!isLoco) continue;
      const on = k === key; e.target = on ? 1 : 0;
      if (on && (restart || !e.action.isRunning())) { e.action.reset(); e.action.play(); }
      if (instant) e.w = e.target;
    }
  }
  setStance(s: Stance, weapon: THREE.Object3D | null = this.weapon) {
    if (this.severed.has('upperArm_r') || this.severed.has('forearm_r')) s = 'none';
    if (s !== this.stance) this.ikWeight = 0;
    this.stance = s; this.upperOneShot = null;
    this.attachWeapon(s === 'none' ? null : weapon);
    this.activate('upper', HOLD[s] ? `upper:${HOLD[s]}` : null);
    this.setLocomotion(this.locomotion);
  }
  attachWeapon(w: THREE.Object3D | null) {
    if (this.weapon && this.weapon !== w) this.weapon.removeFromParent();
    this.weapon = w;
    if (w) { w.position.set(0, 0, 0); w.quaternion.identity(); this.bones['weaponMount'].add(w); }
  }
  fire() { if (this.stance === 'rifle' || this.stance === 'pistol') { this.additive.reset(); this.additive.setEffectiveWeight(1); this.additive.play(); } }
  reload() { if (this.stance === 'rifle' || this.stance === 'pistol') this.upper('reload'); }
  jam(on = true) { if (this.stance === 'rifle') on ? this.upper('jam_panic') : this.endUpper(); }
  melee() { if (this.stance !== 'none') this.upper('melee_swing'); }
  private upper(n: string) { this.upperOneShot = n; this.lastUpperTime = 0; this.activate('upper', `upper:${n}`, false, true); }
  private endUpper() { this.upperOneShot = null; this.activate('upper', HOLD[this.stance] ? `upper:${HOLD[this.stance]}` : null); this.restoreMag(); }
  roll(dir: 'left' | 'right') { if (!this.fullName || this.fullName.startsWith('roll')) this.setFullBody(`roll_${dir}`, true); }
  setFullBody(n: string | null, restart = false) {
    this.fullName = n;
    for (const [k, e] of this.ents) if (e.slot === 'full' && FULL_BODY.has(k.slice(5))) {
      e.target = k === `full:${n}` ? 1 : 0;
      if (e.target && (restart || !e.action.isRunning())) { e.action.reset(); e.action.play(); }
    }
  }
  jump(air = 0.45) { if (this.fullName) return; this.airTimer = air; this.setLocomotion('jump_start'); }
  setAimPitchDeg(d: number) { this.aimPitch = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(d, -70, 70)); }

  // ---------- frame update ----------
  // three's PropertyMixer skips writing a value that did not change since its last write, so every channel the
  // procedural pass touches is restored to the mixer's own output before the next mixer.update().
  private proc = ['spine_01', 'spine_02', 'clavicle_l', 'clavicle_r', 'head', 'upperArm_l', 'forearm_l', 'hand_l'];
  private procSaved: THREE.Quaternion[] = [];
  private hipsSavedY = NaN;
  private segBoxes: { bone: THREE.Object3D; pts: THREE.Vector3[] }[] = [];
  floorLift = 0;

  update(dt: number) {
    if (this.procSaved.length) this.proc.forEach((n, i) => this.bones[n].quaternion.copy(this.procSaved[i]));
    if (!Number.isNaN(this.hipsSavedY)) this.bones['hips'].position.y = this.hipsSavedY;
    this.stepStateMachine(dt);
    let fullW = 0;
    for (const [k, e] of this.ents) {
      const r = dt / e.fade; e.w += THREE.MathUtils.clamp(e.target - e.w, -r, r);
      if (e.slot === 'full' && FULL_BODY.has(k.slice(5))) fullW += e.w;
    }
    fullW = Math.min(1, fullW);
    let upperW = 0;
    for (const [k, e] of this.ents) {
      const isFullBody = e.slot === 'full' && FULL_BODY.has(k.slice(5));
      const ew = isFullBody ? e.w : e.w * (1 - fullW);
      if (e.slot === 'upper') upperW += ew;
      e.action.setEffectiveWeight(ew);
      e.action.enabled = ew > 1e-4 || e.target > 0;
    }
    for (const n of ['walk', 'run', 'crouch_walk', 'limp_hop_l', 'limp_hop_r']) for (const p of ['lower:', 'full:']) this.ent(p + n).action.timeScale = this.gaitRate;
    this.additive.setEffectiveWeight(1 - fullW);
    this.mixer.update(dt);                                           // Step A
    if (this.procSaved.length) this.proc.forEach((n, i) => this.procSaved[i].copy(this.bones[n].quaternion)); else this.procSaved = this.proc.map(n => this.bones[n].quaternion.clone());
    this.hipsSavedY = this.bones['hips'].position.y;
    this.stabiliseChest(upperW); if (this.open) this.openChest(this.open * Math.min(1, upperW));
    this.applyAimPitch(this.aimPitch * (1 - fullW));                 // Step B
    const want = this.weapon && this.stance !== 'none' && !this.upperOneShotNoIK() && !this.fullName && fullW < 0.5 &&
      !this.severed.has('upperArm_l') && !this.severed.has('forearm_l') ? 1 : 0;
    this.ikWeight += THREE.MathUtils.clamp(want - this.ikWeight, -dt / 0.15, dt / 0.15);
    if (this.ikWeight > 1e-3 && this.weapon) this.solveLeftHand(this.ikWeight);   // Step C
    this.floorClamp();                                               // Step D: nothing visible below y = 0
    this.stepDebris(dt);
  }
  private floorClamp() {
    if (!this.segBoxes.length) {
      this.root.updateMatrixWorld(true);
      for (const [name, b] of Object.entries(this.bones)) {
        const seg = (b as THREE.Object3D).children.find(c => c.name === `seg_${name}`); if (!seg) continue;
        const inv = _inv.copy(b.matrixWorld).invert(), box = new THREE.Box3(), pts: THREE.Vector3[] = [];
        seg.traverse(o => { if ((o as THREE.Mesh).isMesh) { const g = (o as THREE.Mesh).geometry; g.computeBoundingBox(); box.copy(g.boundingBox!).applyMatrix4(_m2.multiplyMatrices(inv, o.matrixWorld));
          for (let i = 0; i < 8; i++) pts.push(new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z)); } });
        this.segBoxes.push({ bone: b, pts });
      }
    }
    this.root.updateMatrixWorld(true);
    const baseY = this.root.getWorldPosition(_v1).y; let minY = Infinity;
    for (const s of this.segBoxes) {
      let vis = true; for (let o: THREE.Object3D | null = s.bone; o && o !== this.root; o = o.parent) if (!o.visible) { vis = false; break; }
      if (!vis) continue;
      for (const p of s.pts) minY = Math.min(minY, _v2.copy(p).applyMatrix4(s.bone.matrixWorld).y - baseY);
    }
    this.floorLift = minY < 0 ? -minY : 0;
    if (this.floorLift > 0) { this.bones['hips'].position.y += this.floorLift; this.bones['hips'].updateMatrixWorld(true); }
  }
  private upperOneShotNoIK() { return this.upperOneShot === 'reload' || this.upperOneShot === 'jam_panic'; }

  private stepStateMachine(dt: number) {
    // lower one-shots
    const le = this.ents.get(this.lowerKey(this.locomotion));
    if (this.locomotion === 'jump_start' && le && le.action.time >= le.action.getClip().duration - 0.02) this.setLocomotion('jump_air');
    if (this.locomotion === 'jump_air') { this.airTimer -= dt; if (this.airTimer <= 0) this.setLocomotion('jump_land'); }
    if (this.locomotion === 'jump_land' && le && le.action.time >= le.action.getClip().duration - FADE) this.setLocomotion(this.resumeLoco);
    if (this.fullName?.startsWith('roll')) {
      const e = this.ent(`full:${this.fullName}`);
      if (e.action.time >= e.action.getClip().duration - FADE) this.setFullBody(this.bothLegsGone() ? 'downed_crawl' : null);
    }
    if (this.upperOneShot && this.upperOneShot !== 'jam_panic') {
      const e = this.ent(`upper:${this.upperOneShot}`); const t = e.action.time;
      if (this.upperOneShot === 'reload') {
        for (const [ev, et] of Object.entries(RELOAD_EVENTS)) if (this.lastUpperTime < et && t >= et) this.reloadEvent(ev);
      }
      this.lastUpperTime = t;
      if (t >= e.action.getClip().duration - FADE) this.endUpper();
    }
  }
  resumeLoco = 'idle';
  private bothLegsGone() { return ['thigh_l', 'shin_l'].some(j => this.severed.has(j)) && ['thigh_r', 'shin_r'].some(j => this.severed.has(j)); }

  // Chest stabilisation: upper clips were authored over an un-rotated pelvis. Cancel the locomotion pelvis
  // yaw/roll (keeps counter-rotation clean) but keep its forward lean; the lean is given back at the shoulder
  // girdle + head in the aim pass so the weapon and eyes stay on the aim line (crouch fits the 1.15 m capsule).
  private leanComp = 0;
  private stabiliseChest(w: number) {
    this.leanComp = 0;
    if (w <= 1e-4) return;
    const s1 = this.bones['spine_01'], hips = this.bones['hips'];
    const f = _v1.set(0, 0, 1).applyQuaternion(hips.quaternion);
    const lean = THREE.MathUtils.clamp(Math.atan2(-f.y, Math.hypot(f.x, f.z)), -0.3, 1.1);
    _q2.setFromAxisAngle(_v2.set(1, 0, 0), lean);
    _q1.copy(hips.quaternion).invert().multiply(_q2).multiply(s1.quaternion);
    s1.quaternion.slerp(_q1, Math.min(1, w));
    this.leanComp = lean * Math.min(1, w);
  }

  private openChest(a: number) {
    // The hold keeps both spine bones nearly upright, so their own y is the axis of the body to within a few degrees.
    const turn = _q1.setFromAxisAngle(_v1.set(0, 1, 0), a), back = _q2.copy(turn).invert(), b = this.bones;
    b['spine_02'].quaternion.premultiply(turn); b['clavicle_r'].quaternion.premultiply(back); b['head'].quaternion.premultiply(back);
  }

  // Step B: distribute camera pitch about the character's lateral axis (quaternion premultiply, no Euler).
  // spine_01 20%, spine_02 35%, head 45% (+ the same 45% on both clavicles so arms + weapon track 100%).
  private applyAimPitch(p: number) {
    const L = this.leanComp;
    if (Math.abs(p) < 1e-5 && Math.abs(L) < 1e-5) return;
    const rootQ = this.root.getWorldQuaternion(_q4);
    const axisW = _v1.set(1, 0, 0).applyQuaternion(rootQ);
    const rot = (name: string, ang: number) => {
      const b = this.bones[name]; if (!b || Math.abs(ang) < 1e-6) return;
      const pq = b.parent!.getWorldQuaternion(_q2).invert();
      const ax = _v2.copy(axisW).applyQuaternion(pq).normalize();
      b.quaternion.premultiply(_q3.setFromAxisAngle(ax, ang));
    };
    rot('spine_01', -p * AIM_SPLIT.spine_01); rot('spine_02', -p * AIM_SPLIT.spine_02);
    rot('clavicle_l', -p * AIM_SPLIT.clavicle - L); rot('clavicle_r', -p * AIM_SPLIT.clavicle - L);
    rot('head', -p * AIM_SPLIT.head - L * 0.75);
  }

  // Step C: analytic 2-bone IK of the left arm onto the weapon's leftHandGrip
  private solveLeftHand(weight: number) {
    const grip = this.weapon!.getObjectByName('leftHandGrip'); if (!grip) return;
    // No matrix pass here or after: getWorld* brings its own chain up to date, and floorClamp, next, the whole tree.
    const ua = this.bones['upperArm_l'], fa = this.bones['forearm_l'], hd = this.bones['hand_l'];
    const gp = grip.getWorldPosition(new THREE.Vector3()), hq = grip.getWorldQuaternion(new THREE.Quaternion());
    const wrist = gp.clone().sub(HOLD_L.clone().applyQuaternion(hq));
    const A = ua.getWorldPosition(new THREE.Vector3());
    const L1 = fa.position.length(), L2 = hd.position.length();
    const d = wrist.clone().sub(A); const dist = Math.max(d.length(), 1e-6); const dv = d.divideScalar(dist);
    const dc = THREE.MathUtils.clamp(dist, Math.abs(L1 - L2) + 1e-3, L1 + L2 - 1e-4);
    const pole = POLE_L.clone().applyQuaternion(this.root.getWorldQuaternion(new THREE.Quaternion()));
    const perp = pole.addScaledVector(dv, -pole.dot(dv)).normalize();
    const ca = THREE.MathUtils.clamp((L1 * L1 + dc * dc - L2 * L2) / (2 * L1 * dc), -1, 1), sa = Math.sqrt(1 - ca * ca);
    const elbow = A.clone().addScaledVector(dv, ca * L1).addScaledVector(perp, sa * L1);
    const end = A.clone().addScaledVector(dv, dc);
    const h = new THREE.Vector3().crossVectors(perp, dv).normalize().negate();
    const Ru = frameQuat(h, A.clone().sub(elbow), new THREE.Quaternion());
    const Rf = frameQuat(h, elbow.clone().sub(end), new THREE.Quaternion());
    const loc = Rf.clone().invert().multiply(hq);
    const tw = new THREE.Quaternion(0, loc.y, 0, loc.w);
    if (tw.lengthSq() > 1e-10) { tw.normalize(); Rf.multiply(tw); loc.premultiply(tw.invert()); }
    const pu = ua.parent!.getWorldQuaternion(new THREE.Quaternion()).invert();
    ua.quaternion.slerp(pu.multiply(Ru), weight);
    fa.quaternion.slerp(Ru.clone().invert().multiply(Rf), weight);
    hd.quaternion.slerp(loc, weight);
  }

  // ---------- reload magazine handling ----------
  private reloadEvent(ev: string) {
    this.onEvent?.(ev);
    const mag = this.weapon?.getObjectByName('magSocket'); if (!mag) return;
    if (ev === 'magDrop') { this.spawnDebris([mag], mag, new THREE.Vector3(0, -0.5, 0)); mag.visible = false; }
    if (ev === 'magGrab') {
      this.handMag = mag.clone(); this.handMag.visible = true;
      this.bones['hand_l'].add(this.handMag);
      this.handMag.position.set(-0.03, -0.12, 0.0); this.handMag.quaternion.setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));
    }
    if (ev === 'magSeat') this.restoreMag();
  }
  private restoreMag() {
    this.handMag?.removeFromParent(); this.handMag = null;
    const mag = this.weapon?.getObjectByName('magSocket'); if (mag) mag.visible = true;
  }

  // ---------- dismemberment ----------
  chop(joint: string) {
    if (!CHOP_JOINTS.includes(joint) || this.severed.has(joint)) return;
    const bone = this.bones[joint]; if (!bone.visible) { this.severed.add(joint); return; }
    this.root.updateMatrixWorld(true);
    const stump = this.bones[`stump_${joint}`];
    const cap = stump.clone(); cap.visible = true;
    stump.matrixWorld.decompose(cap.position, cap.quaternion, cap.scale);
    cap.quaternion.multiply(_q1.setFromAxisAngle(_v1.set(1, 0, 0), Math.PI));   // cap faces back towards the body
    const out = new THREE.Vector3(0, 1, 0).applyQuaternion(stump.getWorldQuaternion(_q2));
    this.spawnDebris([bone, cap], bone, out.multiplyScalar(2.2).add(new THREE.Vector3(0, 2.0, 0)), true);
    bone.visible = false; stump.visible = true; this.severed.add(joint);
    const em = this.bones[`bleedEmitter_${joint}`]; if (em) this.bleed(em);
    if (joint === 'upperArm_r' || joint === 'forearm_r') { this.weapon = null; this.setStance('none'); }
    if (/^(thigh|shin)_/.test(joint)) { if (this.bothLegsGone()) this.setFullBody('downed_crawl'); else this.setLocomotion(this.resumeLoco); }
  }
  private spawnDebris(srcs: THREE.Object3D[], anchor: THREE.Object3D, vel: THREE.Vector3, cloneTree = false) {
    if (!this.scene) return;
    const g = new THREE.Group(); anchor.getWorldPosition(g.position); this.scene.add(g);
    const inv = _inv.makeTranslation(-g.position.x, -g.position.y, -g.position.z);
    for (const s of srcs) {
      if (s.parent === null) { s.position.sub(g.position); g.add(s); continue; }    // already a free object (cap)
      s.updateWorldMatrix(true, true);
      s.traverseVisible(o => {
        if (!(o as THREE.Mesh).isMesh || o.name.startsWith('stump_') || o.parent?.name.startsWith('stump_')) return;
        const m = new THREE.Mesh((o as THREE.Mesh).geometry, (o as THREE.Mesh).material);
        m.castShadow = true; _m2.multiplyMatrices(inv, o.matrixWorld).decompose(m.position, m.quaternion, m.scale);
        g.add(m);
      });
    }
    void cloneTree;
    const sz = new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3());
    const axis = sz.x >= sz.y && sz.x >= sz.z ? new THREE.Vector3(1, 0, 0) : sz.y >= sz.z ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
    const jitter = () => (Math.random() - 0.5) * 2;
    this.debris.push({ obj: g, vel: vel.clone().add(new THREE.Vector3(jitter() * 0.6, 0, jitter() * 0.6)), ang: new THREE.Vector3(jitter() * 9, jitter() * 9, jitter() * 9), sleep: false, axis });
  }
  private stepDebris(dt: number) {
    const box = _box;
    for (const d of this.debris) {
      if (d.sleep) continue;
      d.vel.y -= 9.81 * dt; d.obj.position.addScaledVector(d.vel, dt);
      d.obj.rotateOnWorldAxis(_v1.copy(d.ang).normalize(), d.ang.length() * dt);
      d.obj.updateMatrixWorld(true); box.setFromObject(d.obj);
      if (box.min.y < 0) {
        d.obj.position.y -= box.min.y;
        if (d.vel.y < 0) d.vel.y *= -0.32;
        d.vel.x *= 0.75; d.vel.z *= 0.75; d.ang.multiplyScalar(0.7);
        // topple: long axis falls flat while touching the ground
        const a = _v3.copy(d.axis).applyQuaternion(d.obj.quaternion); if (a.y < 0) a.negate();
        const h = _v4.set(a.x, 0, a.z); if (h.lengthSq() < 1e-4) h.set(1, 0, 0); h.normalize();
        const tq = _q1.setFromUnitVectors(a.normalize(), h);
        d.obj.quaternion.premultiply(_q2.identity().slerp(tq, Math.min(1, 6 * dt)));
        if (d.vel.lengthSq() < 0.02 && d.ang.lengthSq() < 0.05 && Math.abs(a.y) < 0.05) d.sleep = true;
      }
    }
    for (const b of this.blood) {
      b.life -= dt; const p = b.pts.geometry.attributes.position as THREE.BufferAttribute;
      const src = b.src.getWorldPosition(_v1), dir = _v2.set(0, 1, 0).applyQuaternion(b.src.getWorldQuaternion(_q1));
      for (let i = 0; i < p.count; i++) {
        let y = p.getY(i);
        if (y < 0.005 && b.life > 0.4) {   // re-emit from the stump in spurts
          p.setXYZ(i, src.x, src.y, src.z);
          b.vel.set([dir.x * 1.6 + (Math.random() - .5) * .8, dir.y * 1.6 + Math.random() * 1.2, dir.z * 1.6 + (Math.random() - .5) * .8], i * 3);
          continue;
        }
        b.vel[i * 3 + 1] -= 9.81 * dt;
        p.setXYZ(i, p.getX(i) + b.vel[i * 3] * dt, Math.max(0, y + b.vel[i * 3 + 1] * dt), p.getZ(i) + b.vel[i * 3 + 2] * dt);
        if (p.getY(i) <= 0) b.vel.set([0, 0, 0], i * 3);
      }
      p.needsUpdate = true;
    }
  }
  private bleed(src: THREE.Object3D) {
    if (!this.scene) return;
    const n = 60, pos = new Float32Array(n * 3);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ color: 0x9a0610, size: 0.035 }));
    pts.frustumCulled = false; this.scene.add(pts);
    this.blood.push({ pts, vel: new Float32Array(n * 3), life: 2.5, src });
  }
  reset() {
    for (const d of this.debris) d.obj.removeFromParent(); this.debris.length = 0;
    for (const b of this.blood) b.pts.removeFromParent(); this.blood.length = 0;
    for (const j of this.severed) { this.bones[j].visible = true; this.bones[`stump_${j}`].visible = false; }
    this.severed.clear(); this.restoreMag(); this.setFullBody(null);
  }

  // debug: pose a single unfiltered clip at an exact time (direct track sampling, bypasses the mixer)
  solo(name: string | null, t = 0) {
    if (!name) return;
    for (const tr of this.clips[name].tracks) {
      const [node, prop] = tr.name.split('.'); const o = this.bones[node]; if (!o) continue;
      const v = tr.createInterpolant().evaluate(Math.min(t, this.clips[name].duration));
      if (prop === 'quaternion') o.quaternion.fromArray(v as any).normalize();
      else if (prop === 'position') o.position.fromArray(v as any);
      else if (prop === 'scale') o.scale.fromArray(v as any);
    }
    this.root.updateMatrixWorld(true);
  }
}
const HOLDNAMES: Record<string, 1> = { hold_rifle: 1, hold_pistol: 1, hold_melee: 1, reload: 1, jam_panic: 1, melee_swing: 1 };
