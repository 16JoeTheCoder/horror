// The Extra: a mimic wearing one of the players. It is drawn as a normal squad member through the same Avatar
// and batch, so nothing about the picture gives it away except what is left out: the name and the torch.
import * as THREE from 'three';
import type { PlayerSnap, WeaponSlot } from '../../../shared/protocol';
import { KCC_OFFSET } from '../../../shared/protocol';
import type { MonsterPose } from '../net/MonsterPose';
import { Avatar } from './Avatar';
import type { CharacterAssets } from './Characters';
import type { PartBatch } from './PartBatch';

/** Bit of CHOP_JOINTS for each bit of the mimic's own limbs: head, arm_l, arm_r, leg_l, leg_r. */
const LIMB_BITS = [0, 1, 2, 5, 6];
interface Worn { avatar: Avatar; snap: PlayerSnap; attack: boolean; seen: boolean }

export class Disguise {
  private worn = new Map<number, Worn>();
  constructor(private scene: THREE.Object3D, private assets: CharacterAssets, private batch: PartBatch) {}

  sync(extras: readonly { pose: MonsterPose; worn: PlayerSnap }[], dt: number) {
    for (const w of this.worn.values()) w.seen = false;
    for (let i = 0; i < extras.length; i++) {
      const { pose: m, worn: p } = extras[i]; let w = this.worn.get(m.id);
      if (!w) {
        const avatar = new Avatar(this.assets, -1000 - m.id, p.char_id); this.scene.add(avatar.holder); this.batch.adopt(avatar.holder);
        this.worn.set(m.id, w = { avatar, snap: { ...p, v: [0, 0, 0] }, attack: false, seen: true });
      }
      w.seen = true; if (w.avatar.charId !== p.char_id) w.avatar.setCharacter(p.char_id);
      // Only what shows on the body is copied. Everything that is an action or a state of the real one stays neutral.
      const s = w.snap, a = w.avatar; s.char_id = p.char_id; s.weapon = Math.min(3, Math.max(1, p.weapon)) as WeaponSlot; s.atts = p.atts;
      s.v[0] = Math.sin(m.yaw) * m.speed; s.v[1] = 0; s.v[2] = Math.cos(m.yaw) * m.speed;
      s.grounded = true; s.crouch = p.crouch && m.speed < 2.8; s.sprint = m.speed > 5; s.aiming = false; s.roll_t = 0; s.roll_dir = 0; s.reload_t = 0; s.jammed = false; s.reviving = false; s.downed = s.dead = false; s.light = false; s.voice = 0;
      let limbs = p.limbs; for (let b = 0; b < LIMB_BITS.length; b++) if (m.limbs & (1 << b)) limbs |= 1 << LIMB_BITS[b]; s.limbs = limbs;
      const strike = m.state === 'attack' || m.state === 'windup'; if (strike && !w.attack) a.fire(3); w.attack = strike;
      a.updatePlaying(dt, m.x, m.y + KCC_OFFSET, m.z, m.yaw, 0, s);
    }
    for (const [id, w] of this.worn) if (!w.seen) this.drop(id, w);
  }
  /** Head height, for voices. */
  anchor(id: number): THREE.Object3D | null { return this.worn.get(id)?.avatar.ctrl.bones['head'] ?? null; }
  private drop(id: number, w: Worn) { this.batch.release(w.avatar.holder); w.avatar.dispose(); this.worn.delete(id); }
  clear() { for (const [id, w] of this.worn) this.drop(id, w); }
}
