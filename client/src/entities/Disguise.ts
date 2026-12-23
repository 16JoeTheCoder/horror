// The Extra: a mimic wearing one of the players. It is drawn as a normal squad member through the same Avatar
// and batch, so nothing about the picture gives it away except what is left out, the name and the torch, and one thing
// that is too much: its head never leaves the nearest living player, whatever way the body walks. A real neck gives up at 80 degrees.
import * as THREE from 'three';
import type { PlayerSnap, WeaponSlot } from '../../../shared/protocol';
import { KCC_OFFSET } from '../../../shared/protocol';
import type { MonsterPose } from '../net/MonsterPose';
import { Avatar } from './Avatar';
import type { CharacterAssets } from './Characters';
import type { PartBatch } from './PartBatch';

/** Bit of CHOP_JOINTS for each bit of the mimic's own limbs: head, arm_l, arm_r, leg_l, leg_r. */
const LIMB_BITS = [0, 1, 2, 5, 6];
/** Stiffness of the stare (1/s^2, critically damped) and its top speed in rad/s. People turn their heads in jerks; this one glides. */
const PULL = 11, FAST = 2.4, UP = new THREE.Vector3(0, 1, 0);
/** yaw, pitch and their speeds are the stare in world space; `prey` is who it is on. */
interface Worn { avatar: Avatar; snap: PlayerSnap; attack: boolean; seen: boolean; prey: number; yaw: number; pitch: number; vy: number; vp: number }
const NOBODY: readonly PlayerSnap[] = [];
const _h = new THREE.Vector3(), _f = new THREE.Vector3(), _q = new THREE.Quaternion(), _p = new THREE.Quaternion(), _t = new THREE.Quaternion();
const turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class Disguise {
  private worn = new Map<number, Worn>();
  constructor(private scene: THREE.Object3D, private assets: CharacterAssets, private batch: PartBatch) {}

  /** `squad` is everyone in the last snapshot. Without it the head stays where the walk puts it. */
  sync(extras: readonly { pose: MonsterPose; worn: PlayerSnap }[], dt: number, squad: readonly PlayerSnap[] = NOBODY) {
    for (const w of this.worn.values()) w.seen = false;
    for (let i = 0; i < extras.length; i++) {
      const { pose: m, worn: p } = extras[i]; let w = this.worn.get(m.id);
      if (!w) {
        const avatar = new Avatar(this.assets, -1000 - m.id, p.char_id); this.scene.add(avatar.holder); this.batch.adopt(avatar.holder);
        this.worn.set(m.id, w = { avatar, snap: { ...p, v: [0, 0, 0] }, attack: false, seen: true, prey: 0, yaw: m.yaw, pitch: 0, vy: 0, vp: 0 });
      }
      w.seen = true; if (w.avatar.charId !== p.char_id) w.avatar.setCharacter(p.char_id);
      // Only what shows on the body is copied. Everything that is an action or a state of the real one stays neutral.
      const s = w.snap, a = w.avatar; s.char_id = p.char_id; s.weapon = Math.min(3, Math.max(1, p.weapon)) as WeaponSlot; s.atts = p.atts;
      s.v[0] = Math.sin(m.yaw) * m.speed; s.v[1] = 0; s.v[2] = Math.cos(m.yaw) * m.speed;
      s.grounded = true; s.crouch = p.crouch && m.speed < 2.8; s.sprint = m.speed > 5; s.aiming = false; s.roll_t = 0; s.roll_dir = 0; s.reload_t = 0; s.jammed = false; s.reviving = false; s.downed = s.dead = false; s.light = false; s.voice = 0;
      let limbs = p.limbs; for (let b = 0; b < LIMB_BITS.length; b++) if (m.limbs & (1 << b)) limbs |= 1 << LIMB_BITS[b]; s.limbs = limbs;
      const strike = m.state === 'attack' || m.state === 'windup'; if (strike && !w.attack) a.fire(3); w.attack = strike;
      a.updatePlaying(dt, m.x, m.y + KCC_OFFSET, m.z, m.yaw, 0, s); this.stare(w, squad, dt);
    }
    for (const [id, w] of this.worn) if (!w.seen) this.drop(id, w);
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
