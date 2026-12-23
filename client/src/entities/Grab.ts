// A monster with somebody in its hands, seen from outside. The server decides who (`PlayerSnap.grabbed_by`), so nothing here
// can outlive it: whoever is not asked for in a frame is not held in the next one, whichever side went missing.
import * as THREE from 'three';
import type { GameEvent, PlayerSnap } from '../../../shared/protocol';
import type { HostKind } from './MonsterAnim';
import type { MonsterView } from './Monsters';
import { newMount, type Hold, type Mount } from './Poses';

/** Where the soles of the victim are in the monster's own frame, and how the body is turned there. Close to `socket` in grab.rs, which is where
 *  their camera and their hit box are; the shrieker's follows its jaw instead. */
interface Place { how: Hold; at: readonly [number, number, number]; turn: readonly [number, number, number] }
const LIFT: Record<HostKind, Place> = {
  shrieker: { how: 'jaw', at: [0, 0.16, 0.66], turn: [0, Math.PI, 0] }, lurker: { how: 'hand', at: [0, 0.14, 0.62], turn: [0, Math.PI, 0] }, mimic: { how: 'hand', at: [0, 0.18, 0.60], turn: [0, Math.PI, 0] },
  // On its side under the arm: head to the front, belly to the ground.
  brute: { how: 'under', at: [-0.84, 1.20, -0.92], turn: [1.50, 0, 0] }, crawler: { how: 'hand', at: [0, 0, 0.6], turn: [0, Math.PI, 0] },
  matriarch: { how: 'hand', at: [0, 0.88, 1.50], turn: [0, Math.PI, 0] }, abomination: { how: 'hand', at: [0, 0.88, 1.60], turn: [0, Math.PI, 0] },
};
const DRAG: Record<HostKind, Place> = { ...LIFT, lurker: { how: 'back', at: [-0.04, 1.14, 0.74], turn: [-1.70, 0, 0] } };
/** Top of a skull above the soles, and how deep it goes in. */
const SKULL = 1.60, BITE = -0.02;
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler();

export class Grabs {
  private drags = new Set<number>(); private since = new Map<number, { by: number; t: number; frame: number }>(); private frame = 0; private m = newMount();
  constructor(private monsters: MonsterView) {}

  /** `grab` says whether it is a kidnapping; everything else is in the snapshots. */
  event(e: GameEvent) { if (e.kind === 'grab') { if (e.drag) this.drags.add(e.target); else this.drags.delete(e.target); } else if (e.kind === 'grab_end') { this.drags.delete(e.target); if (!e.saved) this.monsters.fling(e.by); } }
  /** Once per frame, before the first `mount`. */
  update(dt: number) { this.frame++; this.since.forEach((s, id) => { if (this.frame - s.frame > 2) this.since.delete(id); else s.t += dt; }); }

  /** Where the monster holds this player, for Avatar.mount; also puts the monster's arms round them. Ask for the local player as well: their own
   *  camera sees those arms. Null = nobody holds them, or that monster is not on this client. The object is reused by the next call. */
  mount(p: PlayerSnap): Mount | null {
    if (!p.grabbed_by) return null; const h = this.monsters.holder(p.grabbed_by); if (!h) return null;
    let s = this.since.get(p.id); if (!s || s.by !== p.grabbed_by) this.since.set(p.id, s = { by: p.grabbed_by, t: 0, frame: 0 }); s.frame = this.frame;
    const drag = this.drags.has(p.id), o = (drag ? DRAG : LIFT)[h.kind], m = this.m; this.monsters.hold(p.grabbed_by, drag);
    m.how = o.how; m.t = s.t; m.by = s.by; m.quat.copy(h.root.quaternion).multiply(_q.setFromEuler(_e.set(o.turn[0], o.turn[1], o.turn[2], 'YXZ'))); m.pos.set(o.at[0], o.at[1], o.at[2]);
    if (o.how === 'jaw') { h.jaw.updateWorldMatrix(true, false); h.root.worldToLocal(_p.set(0, 0.01, 0.13).applyMatrix4(h.jaw.matrixWorld)); m.pos.z = _p.z + BITE; m.pos.y = Math.max(0.06, _p.y - SKULL); }
    m.pos.applyQuaternion(h.root.quaternion).add(h.root.position); return m;
  }
  clear() { this.drags.clear(); this.since.clear(); }
}
