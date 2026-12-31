// People who were here before you. They are drawn by the same Avatar and the same batch as the squad, unarmed, and a tenth of a second in the past like everything else that walks.
// What they are shows in how they hold themselves: hugging their knees, creeping along behind you, or standing much too still.
import * as THREE from 'three';
import type { GameEvent, NpcSnap, PlayerSnap, Snapshot, Vec3, WeaponSlot } from '../../../shared/protocol';
import { KCC_OFFSET, TICK_HZ } from '../../../shared/protocol';
import type { RagdollSystem } from '../physics/RagdollSystem';
import { Avatar } from './Avatar';
import { CHOP_JOINTS } from './CharacterAnimController';
import type { CharacterAssets } from './Characters';
import type { PartBatch } from './PartBatch';
import { newMount, type Mount } from './Poses';

const DELAY = 0.1, KEEP = 24, JUMP = 9, UP = new THREE.Vector3(0, 1, 0);
/** What comes off, in this order, and which way it flies: left, up, forward of the body (m/s). */
const TORN: readonly (readonly [string, number, number, number])[] = [['upperArm_l', 5, 3, 1], ['thigh_r', -4, 2, -2], ['neck', 0, 5, -3]];
const ACTS = { wait: 'huddle', follow: 'nervous', odd: 'odd', flee: null, held: null, dead: 'lie', cower: 'huddle', stay: 'odd' } as const;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), clamp = THREE.MathUtils.clamp, wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** The part of RagdollSystem that takes a body apart. */
export type Flesh = Pick<RagdollSystem, 'sever' | 'spawn' | 'remove' | 'blood'>;
interface Unit { avatar: Avatar; snap: PlayerSnap; hold: Mount; held: number; doll: ReturnType<Flesh['spawn']> | null; seen: number; now: NpcSnap }

export class Npcs {
  /** Set it whenever there is a new RagdollSystem: `torn` goes through it. Without one the body only lies down. */
  flesh: Flesh | null = null;
  private units = new Map<number, Unit>(); private buf: { tick: number; list: readonly NpcSnap[] }[] = []; private offset = NaN; private frame = 0;
  constructor(private scene: THREE.Object3D, private assets: CharacterAssets, private parts: PartBatch) {}

  /** Every snapshot, with the same clock value that Interp gets. */
  push(s: Snapshot, now: number) {
    const L = this.buf, last = L[L.length - 1]; if (last && s.tick < last.tick) return; const e = L.length >= KEEP ? L.shift()! : { tick: 0, list: s.npcs }; e.tick = s.tick; e.list = s.npcs; L.push(e);
    const o = now - s.tick / TICK_HZ; if (Number.isNaN(this.offset) || Math.abs(o - this.offset) > 1) this.offset = o; else this.offset += (o - this.offset) * (o < this.offset ? 0.25 : 0.02);
  }
  /** `eye` = whoever looks: the one that stands wrong looks back. */
  update(now: number, dt: number, eye: THREE.Vector3) {
    this.frame++; const L = this.buf; if (!L.length) return; const t = (now - this.offset - DELAY) * TICK_HZ; let b = 0; while (b < L.length - 1 && L[b].tick < t) b++;
    const B = L[b], A = L[b > 0 ? b - 1 : 0], span = B.tick - A.tick, k = span > 0 ? clamp((t - A.tick) / span, 0, 1) : 1;
    for (let i = 0; i < B.list.length; i++) {
      const v = B.list[i]; let u = this.units.get(v.id), from = v; if (!u) this.units.set(v.id, u = this.spawn(v)); u.seen = this.frame; u.now = v; if (u.doll) continue;
      for (let n = 0; n < A.list.length; n++) if (A.list[n].id === v.id) from = A.list[n]; _a.fromArray(from.p); _b.fromArray(v.p); if (_a.distanceToSquared(_b) > JUMP) from = v;
      _a.fromArray(from.p).lerp(_b, k); const yaw = from.yaw + wrap(v.yaw - from.yaw) * k, speed = from.speed + (v.speed - from.speed) * k, s = u.snap, a = u.avatar; s.v[0] = Math.sin(yaw) * speed; s.v[2] = Math.cos(yaw) * speed;
      if (v.state === 'held') { u.held += dt; const h = u.hold; h.how = 'hand'; h.by = v.id; h.t = u.held; h.pos.copy(_a); h.quat.setFromAxisAngle(UP, yaw); a.mount(h); } else { u.held = 0; a.mount(null); }
      a.behave(ACTS[v.state], wrap(Math.atan2(eye.x - _a.x, eye.z - _a.z) - yaw)); a.updatePlaying(dt, _a.x, _a.y + KCC_OFFSET, _a.z, yaw, 0, s);
    }
    for (const [id, u] of this.units) if (u.seen !== this.frame) this.drop(id, u);
  }
  /** `npc` events. Only `torn` shows on the body: by a monster in pieces, by a bullet in one. */
  event(e: Extract<GameEvent, { kind: 'npc' }>) {
    const u = this.units.get(e.id), f = this.flesh; if (e.what !== 'torn' || !u || u.doll || !f) return; const a = u.avatar, yaw = a.holder.rotation.y, c = Math.cos(yaw), n = Math.sin(yaw), out: Vec3 = [0, 0, 0]; a.holder.updateMatrixWorld(true);
    if (e.key !== 'shot') for (const [limb, x, y, z] of TORN) { const bone = a.ctrl.bones[limb]; if (!bone || a.ctrl.severed.has(limb)) continue; out[0] = x * c + z * n; out[1] = y; out[2] = z * c - x * n; f.sever(bone, a.ctrl.bones[`stump_${limb}`], out); a.ctrl.chop(limb); u.snap.limbs |= 1 << CHOP_JOINTS.indexOf(limb); }
    (a.ctrl.bones['spine_02'] ?? a.holder).getWorldPosition(_a); f.blood.burst(_a, _b.set(-n * 1.5, 1.5, -c * 1.5), e.key === 'shot' ? 14 : 40); out[0] = -n * 2; out[1] = 1; out[2] = -c * 2; u.doll = f.spawn(a.root, _b.set(0, 0, 0), out, a.ctrl.severed); a.hidden = true; a.root.visible = false;
  }
  /** The head, for a voice. Null = there is nobody by that number. */
  anchor(id: number): THREE.Object3D | null { return this.units.get(id)?.avatar.ctrl.bones['head'] ?? null; }
  /** Calls back for everybody who still stands, with the place of their soles. The vector is reused. */
  each(f: (n: NpcSnap, at: THREE.Vector3) => void) { for (const u of this.units.values()) if (!u.doll && u.now.state !== 'dead') f(u.now, _a.copy(u.avatar.holder.position)); }

  private spawn(v: NpcSnap): Unit {
    const avatar = new Avatar(this.assets, -5000 - v.id, v.char_id); avatar.holder.name = `npc_${v.id}`; this.scene.add(avatar.holder); this.parts.adopt(avatar.holder);
    // A player who does nothing at all. Weapon 0 is no slot: the hands stay empty.
    const snap: PlayerSnap = { id: v.id, name: v.name, char_id: v.char_id, slot: 0, ready: false, connected: true, bot: false, slung: false, ack: 0, p: [0, 0, 0], v: [0, 0, 0], yaw: 0, pitch: 0, height: 1.8, grounded: true, crouch: false, sprint: false, aiming: false, roll_dir: 0, roll_t: 0, roll_cd: 0, roll_v: [0, 0], stagger: 0, hp: 60, downed: false, dead: false, bleedout: 0, revive: 0, reviving: false,
      weapon: 0 as WeaponSlot, ammo: [0, 0], jammed: false, reload_t: 0, clear_t: 0, light: false, beam: 0, charge: 0, fault: 'none', cranking: false, voice: 0, mic: false, limbs: 0, fear: 0, lens: 0, mag_check: false, haunts: 0, carried_by: 0, carrying: 0, grabbed_by: 0, trip_t: 0, snare_t: 0, traps: 0, on_air: false, core: 0, locker: 0, propped: 0, vehicle: 0, seat: 0, scrap: 0, nades: [0, 0], atts: 0, has_shotgun: false, no_mic: false, radio_off: false, breath: 0, holding: false, ping_cd: 0, tired: 0, rest_t: 0, injector: 0, chalk: 0, wires: 0, tape: 0, badge: 'none', frost: 0 };
    return { avatar, snap, hold: newMount(), held: 0, doll: null, seen: this.frame, now: v };
  }
  private drop(id: number, u: Unit) { if (u.doll) this.flesh?.remove(u.doll); this.parts.release(u.avatar.holder); u.avatar.dispose(); this.units.delete(id); }
  /** On every WorldInit, before the old RagdollSystem goes, and on the way back to the menu. */
  clear() { for (const [id, u] of this.units) this.drop(id, u); this.buf.length = 0; this.offset = NaN; }
}
