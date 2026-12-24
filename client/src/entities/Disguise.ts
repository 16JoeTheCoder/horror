// The Extra: a mimic wearing one of the players. It is drawn as a normal squad member through the same Avatar
// and batch, so nothing about the picture gives it away except what is left out, the name and the torch, and one thing
// that is too much: its head never leaves the nearest living player, whatever way the body walks. A real neck gives up at 80 degrees.
// In phase 6 it has found a torch. Who really walks at night swings a torch about, looks at things and stumbles; this beam bobs like a pendulum.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PlayerSnap, WeaponSlot } from '../../../shared/protocol';
import { KCC_OFFSET } from '../../../shared/protocol';
import type { MonsterPose } from '../net/MonsterPose';
import { Avatar } from './Avatar';
import type { CharacterAssets } from './Characters';
import { KINDS } from './partMaterial';
import type { PartBatch } from './PartBatch';

/** Bit of CHOP_JOINTS for each bit of the mimic's own limbs: head, arm_l, arm_r, leg_l, leg_r. */
const LIMB_BITS = [0, 1, 2, 5, 6];
/** Stiffness of the stare (1/s^2, critically damped) and its top speed in rad/s. People turn their heads in jerks; this one glides. */
const PULL = 11, FAST = 2.4, UP = new THREE.Vector3(0, 1, 0);
/** yaw, pitch and their speeds are the stare in world space; `prey` is who it is on. */
/** torch, beat, lit: phase 6; rest = what the walk had done with the left arm, put back before its next step (the mixer skips what did not change). */
interface Worn { torch: THREE.Mesh | null; beat: number; lit: boolean; held: boolean; rest: THREE.Quaternion[]; avatar: Avatar; snap: PlayerSnap; attack: boolean; seen: boolean; prey: number; yaw: number; pitch: number; vy: number; vp: number }
const NOBODY: readonly PlayerSnap[] = [];
const _h1 = new THREE.Quaternion(), _h = new THREE.Vector3(), _f = new THREE.Vector3(), _q = new THREE.Quaternion(), _p = new THREE.Quaternion(), _t = new THREE.Quaternion();
/** Beats of the torch per second, whatever the legs do, and how far it swings up and down and to the side (rad). */
const BOB = 1.6, NOD = 0.055, SWAY = 0.075;
/** Its left arm with the torch: along the upper arm and the forearm, in the body's own frame. */
const UPPER = new THREE.Vector3(0.30, -0.90, 0.10).normalize(), FORE = new THREE.Vector3(-0.10, 0.02, 1).normalize(), DOWN = new THREE.Vector3(0, -1, 0), LENS = 0.115;
const ARM = ['upperArm_l', 'forearm_l', 'hand_l'] as const;
const turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** A rubber torch along +Z, lens in front, gripped in the middle. Paint is baked in, so the squad's batch draws it. */
let lamp: { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial } | null = null;
function lampParts() {
  if (lamp) return lamp; const add = (g: THREE.BufferGeometry, z: number, kind: (typeof KINDS)[number], rough: number, c: readonly [number, number, number]) => {
    g.rotateX(Math.PI / 2); g.translate(0, 0, z); g.deleteAttribute('uv'); const n = g.attributes.position.count, a = new Float32Array(n * 4); for (let i = 0; i < n; i++) a.set([...c, KINDS.indexOf(kind) + rough], i * 4); g.setAttribute('aPaint', new THREE.BufferAttribute(a, 4)); return g;
  };
  const cyl = (a: number, b: number, h: number) => new THREE.CylinderGeometry(a, b, h, 12), parts = [add(cyl(0.017, 0.018, 0.15), -0.03, 'leather', 0.6, [0.022, 0.022, 0.024]), add(cyl(0.030, 0.018, 0.045), 0.065, 'gunmetal', 0.5, [0.05, 0.05, 0.055]), add(cyl(0.031, 0.031, 0.022), 0.097, 'gunmetal', 0.4, [0.07, 0.07, 0.075]), add(cyl(0.026, 0.026, 0.004), 0.1085, 'glow', 0.3, [2.2, 1.95, 1.45])];
  const geometry = mergeGeometries(parts)!; for (const g of parts) g.dispose(); return lamp = { geometry, material: new THREE.MeshStandardMaterial() };
}

export class Disguise {
  private worn = new Map<number, Worn>();
  constructor(private scene: THREE.Object3D, private assets: CharacterAssets, private batch: PartBatch) {}

  /** Its own torch (phase 6): where the light sits and which way it points, in the world. False = it carries none, or has lost that arm. */
  beam(id: number, at: THREE.Vector3, dir: THREE.Vector3): boolean {
    const w = this.worn.get(id); if (!w || !w.lit || !w.torch) return false; const e = w.torch.matrixWorld.elements; dir.set(e[8], e[9], e[10]).normalize(); at.set(e[12], e[13], e[14]).addScaledVector(dir, LENS); return true;
  }

  /** `squad` is everyone in the last snapshot. Without it the head stays where the walk puts it. */
  sync(extras: readonly { pose: MonsterPose; worn: PlayerSnap }[], dt: number, squad: readonly PlayerSnap[] = NOBODY) {
    for (const w of this.worn.values()) w.seen = false;
    for (let i = 0; i < extras.length; i++) {
      const { pose: m, worn: p } = extras[i]; let w = this.worn.get(m.id);
      if (!w) {
        const avatar = new Avatar(this.assets, -1000 - m.id, p.char_id); this.scene.add(avatar.holder); this.batch.adopt(avatar.holder);
        this.worn.set(m.id, w = { torch: null, beat: 0, lit: false, held: false, rest: ARM.map(() => new THREE.Quaternion()), avatar, snap: { ...p, v: [0, 0, 0] }, attack: false, seen: true, prey: 0, yaw: m.yaw, pitch: 0, vy: 0, vp: 0 });
      }
      w.seen = true; if (w.avatar.charId !== p.char_id) { w.avatar.setCharacter(p.char_id); w.held = false; }
      // Only what shows on the body is copied. Everything that is an action or a state of the real one stays neutral.
      const s = w.snap, a = w.avatar; s.char_id = p.char_id; s.weapon = m.phase === 6 ? 2 : Math.min(3, Math.max(1, p.weapon)) as WeaponSlot; s.atts = p.atts; s.slot = p.slot; // one hand has to be free
      s.v[0] = Math.sin(m.yaw) * m.speed; s.v[1] = 0; s.v[2] = Math.cos(m.yaw) * m.speed;
      s.grounded = true; s.crouch = p.crouch && m.speed < 2.8; s.sprint = m.speed > 5; s.aiming = false; s.roll_t = 0; s.roll_dir = 0; s.reload_t = 0; s.jammed = false; s.reviving = false; s.downed = s.dead = false; s.light = false; s.voice = 0;
      let limbs = p.limbs; for (let b = 0; b < LIMB_BITS.length; b++) if (m.limbs & (1 << b)) limbs |= 1 << LIMB_BITS[b]; s.limbs = limbs;
      const strike = m.state === 'attack' || m.state === 'windup'; if (strike && !w.attack) a.fire(3); w.attack = strike;
      if (w.held) { w.held = false; for (let i = 0; i < 3; i++) a.ctrl.bones[ARM[i]].quaternion.copy(w.rest[i]); }
      a.updatePlaying(dt, m.x, m.y + KCC_OFFSET, m.z, m.yaw, 0, s); this.stare(w, squad, dt); w.lit = m.phase === 6 && !a.ctrl.severed.has('upperArm_l') && !a.ctrl.severed.has('forearm_l'); this.light(w, dt);
    }
    for (const [id, w] of this.worn) if (!w.seen) this.drop(id, w);
  }
  /** Lays the left arm over whatever the walk does with it, and lets the beam bob: always as fast, always as far. */
  private light(w: Worn, dt: number) {
    const a = w.avatar, b = a.ctrl.bones; if (w.torch) w.torch.visible = w.lit; if (!w.lit) return; w.beat = (w.beat + dt * BOB) % 2;
    if (!w.torch) { const l = lampParts(); w.torch = new THREE.Mesh(l.geometry, l.material); w.torch.name = 'extra_torch'; }
    if (w.torch.parent !== b['hand_l']) { b['hand_l'].add(w.torch); w.torch.position.set(0, -0.075, 0.015); } // a new character has new bones
    a.holder.updateMatrixWorld(true); const nod = NOD * Math.sin(w.beat * 6.2832), sway = SWAY * Math.sin(w.beat * 3.1416); a.holder.getWorldQuaternion(_h1);
    for (let i = 0; i < 3; i++) w.rest[i].copy(b[ARM[i]].quaternion); w.held = true;
    for (let i = 0; i < 3; i++) {
      _f.copy(i ? FORE : UPPER); if (i) { _f.y += nod; _f.x += sway; } _f.normalize(); const o = b[ARM[i]]; _q.setFromUnitVectors(DOWN, _f).premultiply(_h1); o.quaternion.copy(o.parent!.getWorldQuaternion(_p).invert().multiply(_q)); o.updateMatrixWorld(true);
    }
    // The hand hangs along -Y like every limb, so the torch lies along its fingers and looks where they point.
    w.torch.rotation.set(Math.PI / 2 + 0.10, 0, 0); w.torch.updateMatrixWorld(true);
  }
  /** Turns the head after the animation has had its say. The controller puts the bone back before its next step. */
  private stare(w: Worn, squad: readonly PlayerSnap[], dt: number) {
    const c = w.avatar.ctrl, head = c.bones['head']; if (!head || c.severed.has('neck')) return;
    head.getWorldPosition(_h); let best: PlayerSnap | null = null, d = Infinity;
    // Whoever it watches keeps it until somebody else is a good metre nearer, or it would dither between two people.
    for (const p of squad) { if (!p.connected || p.dead) continue; const k = Math.hypot(p.p[0] - _h.x, p.p[2] - _h.z) - (p.id === w.prey ? 1.2 : 0); if (k < d) { d = k; best = p; } }
    if (!best) return; w.prey = best.id; const x = best.p[0] - _h.x, z = best.p[2] - _h.z, y = best.p[1] + best.height * 0.92 - _h.y;
    const step = Math.min(dt, 0.05), damp = 2 * Math.sqrt(PULL), clamp = THREE.MathUtils.clamp;
    w.vy = clamp(w.vy + (turn(Math.atan2(x, z) - w.yaw) * PULL - w.vy * damp) * step, -FAST, FAST); w.yaw = turn(w.yaw + w.vy * step);
    w.vp += ((clamp(-Math.atan2(y, Math.hypot(x, z)), -0.6, 0.6) - w.pitch) * PULL - w.vp * damp) * step; w.pitch += w.vp * step;
    // From where the animation left the face to where it has to be: about the world's up, then up or down.
    head.getWorldQuaternion(_q); _f.set(0, 0, 1).applyQuaternion(_q); const tilt = -Math.asin(clamp(_f.y, -1, 1));
    _t.setFromAxisAngle(UP, w.yaw - Math.atan2(_f.x, _f.z)).multiply(_q); _f.set(Math.cos(w.yaw), 0, -Math.sin(w.yaw)); _t.premultiply(_q.setFromAxisAngle(_f, w.pitch - tilt));
    head.quaternion.copy(head.parent!.getWorldQuaternion(_p).invert().multiply(_t));
  }
  /** Head height, for voices. */
  anchor(id: number): THREE.Object3D | null { return this.worn.get(id)?.avatar.ctrl.bones['head'] ?? null; }
  private drop(id: number, w: Worn) { this.batch.release(w.avatar.holder); w.avatar.dispose(); this.worn.delete(id); }
  clear() { for (const [id, w] of this.worn) this.drop(id, w); }
}
