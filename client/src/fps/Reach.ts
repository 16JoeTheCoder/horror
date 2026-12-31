// What F and G would do right now, for the prompt. Same rules, order, ranges and wall checks as the server:
// `nearest` in interact.rs, `step` in carry.rs, `free_seat` in vehicle.rs and the revive rule of `step_life` in combat.rs.
import * as THREE from 'three';
import type { BreakableSnap, InteractInit, NpcSnap, PickupSnap, PlayerSnap, TrapSnap, TrolleySnap, VehicleSnap, WorldInit } from '../../../shared/protocol';
import { CARRY_RANGE, CART_SEATS, INTERACT_RANGE, REVIVE_RANGE } from '../../../shared/protocol';
import design from '../../../shared/game_design.json';
import type { Physics } from '../physics/World';

/** F revives or uses, G carries, drops, climbs, lays a trap or slides to the wheel. missing = a slot without what goes in, a terminal without its card, a locker with somebody in it: F does nothing there. */
export type Reach = { act: 'revive' | 'carry' | 'drop' | 'climb'; id: number } | { act: 'use'; at: InteractInit; missing: boolean } | { act: 'door'; id: number; open: boolean }
  /** Get on: `load` = the friend on your back goes there, not you. */
  | { act: 'seat'; id: number; seat: number; load: number } | { act: 'leave' } | { act: 'wheel' } | { act: 'trap'; id: number; set: boolean } | { act: 'lay'; left: number } | { act: 'core'; id: number } | { act: 'put_core' }
  /** The mine trolley: load = the core goes in, else it comes out. */
  | { act: 'trolley'; id: number; load: boolean }
  /** The gate of a crypt that has shut: hold F. alone = from inside, because nobody is left to do it from outside. */
  | { act: 'heave'; id: number; alone: boolean }
  /** A survivor: ask, or (stay) take along again. */
  | { act: 'person'; id: number; stay: boolean };
/** What moves or changes between snapshots. All of it straight from the wire, not smoothed: the server measures from the same places. */
export interface Around { vehicles: readonly VehicleSnap[]; traps: readonly TrapSnap[]; pickups: readonly PickupSnap[]; trolleys?: readonly TrolleySnap[]; npcs?: readonly NpcSnap[] }

/** Bits of PlayerSnap.limbs that take a leg away. */
const LEGS = 0b1_1110_0000;
/** Traps one person can carry (toys.rs). */
export const POCKET = 2;
const [HX, HY, HZ] = design.vehicle.half, SEATS = design.vehicle.seats, NONE: Around = { vehicles: [], traps: [], pickups: [] };
/** How straight you look at somebody to speak to them, and how many metres they stand back behind everything else (interact.rs). */
const FACE = 0.9, LAST = 2.6;
/** A locker is used at its door, not in its middle: there it is a solid that no reach goes through. */
const FRONT = 0.36;
type Who = 'revive' | 'carry' | 'drop' | 'climb';
const out: Reach[] = [], hold = { act: 'revive' as Who, id: 0 }, lift = { act: 'carry' as Who, id: 0 };
const use: { act: 'use'; at: InteractInit; missing: boolean } = { act: 'use', at: null as unknown as InteractInit, missing: false };
const hinge = { act: 'door' as const, id: 0, open: false }, seat = { act: 'seat' as const, id: 0, seat: 0, load: 0 }, trap = { act: 'trap' as const, id: 0, set: false }, lay = { act: 'lay' as const, left: 0 }, core = { act: 'core' as const, id: 0 }, cart = { act: 'trolley' as const, id: 0, load: false };
const soul = { act: 'person' as const, id: 0, stay: false };
const gate = { act: 'heave' as const, id: 0, alone: false };
const LEAVE = { act: 'leave' as const }, WHEEL = { act: 'wheel' as const }, PUT = { act: 'put_core' as const };
const _l = new THREE.Vector3(), _q = new THREE.Quaternion(), _p = new THREE.Vector3();
const alive = (p: PlayerSnap) => !p.downed && !p.dead;
export const isCoreSlot = (t: { kind: string; key: string }) => t.kind === 'fuse_slot' && /^core_/.test(t.key);

/** The squad's bag is not on the wire, but `used` tells: a fuse that is gone and not yet in a slot is in somebody's pocket. */
function carried(w: WorldInit, used: readonly number[], key: string): boolean {
  let n = 0; for (const t of w.interacts) if (t.key === key && used.includes(t.id)) n += t.kind === 'fuse' || t.kind === 'keycard' ? 1 : t.kind === 'fuse_slot' ? -1 : 0;
  return n > 0;
}
/** A terminal asks for a card only if there is one for it on the map. */
function locked(w: WorldInit, used: readonly number[], key: string): boolean { for (const t of w.interacts) if (t.kind === 'keycard' && t.key === key) return !used.includes(t.id); return false; }
/** The free seat closest to these feet, -1 = full. The wheel is for people who can hold it. */
function freeSeat(v: VehicleSnap, feet: readonly number[], drives: boolean): number {
  let best = -1, near = Infinity; _q.fromArray(v.q);
  for (let s = drives ? 0 : 1; s < CART_SEATS; s++) { if (v.seats[s]) continue; _p.fromArray(SEATS[s]).applyQuaternion(_q); const d = Math.hypot(v.p[0] + _p.x - feet[0], v.p[1] + _p.y - feet[1], v.p[2] + _p.z - feet[2]); if (d < near) { near = d; best = s; } }
  return best;
}

/** survival.rs, `crypts`: within this many metres of the gate, below the lip of the trench; inside = behind it, up to 2.2 m to the side. */
const HEAVE = 2.4, LIP = -6, STEP = -6.5, ASIDE = 2.2;
const behind = (p: PlayerSnap, g: readonly number[]) => (p.p[2] - g[2]) * Math.sign(g[2]) > 0 && Math.abs(p.p[0] - g[0]) < ASIDE && p.p[1] < STEP;
function barred(w: WorldInit, doors: readonly BreakableSnap[], me: PlayerSnap, all: readonly PlayerSnap[]): boolean {
  if (w.map_id !== 'endless' || me.p[1] >= LIP) return false;
  for (const b of w.breakables) { if (b.kind !== 'shutter' || Math.hypot(me.p[0] - b.p[0], me.p[2] - b.p[2]) >= HEAVE || doors.find(s => s.id === b.id)?.on !== false) continue;
    gate.id = b.id; gate.alone = behind(me, b.p); return !gate.alone || !all.some(p => p.connected && alive(p) && !behind(p, b.p)); }
  return false;
}

let _eye: THREE.Vector3, _look: THREE.Vector3, _phys: Physics;
/** Distance to a point in front of you with nothing in between, else Infinity. Nothing further than `best` is worth a ray. */
function dist(px: number, py: number, pz: number, best: number): number {
  const x = px - _eye.x, y = py - _eye.y, z = pz - _eye.z, d = Math.hypot(x, y, z);
  if (d > INTERACT_RANGE || d >= best || (d >= 0.8 && (_look.x * x + _look.y * y + _look.z * z) / d <= 0.5)) return Infinity;
  const k = 1 - Math.min(0.25 / Math.max(d, 0.3), 0.8); // things hang on walls, so the ray stops a little short
  return _phys.walled(_eye, x * k, y * k, z * k) ? Infinity : d;
}

/** eye = `FpsController.hand`, look = `FpsController.aimDir`. At most one entry for F, then one for G.
 *  The array and its entries are reused by the next call: read them, do not keep them. */
export function reach(w: WorldInit, used: readonly number[], doors: readonly BreakableSnap[], me: PlayerSnap, eye: THREE.Vector3, look: THREE.Vector3, phys: Physics, all: readonly PlayerSnap[], near: Around = NONE): Reach[] {
  out.length = 0; if (!me.connected || me.dead || me.grabbed_by) return out; _eye = eye; _look = look; _phys = phys;
  const free = alive(me) && me.carried_by === 0 && me.roll_t <= 0, aboard = me.vehicle !== 0, legs = (me.limbs & LEGS) === 0; let load = 0;
  if (free) {
    let help = REVIVE_RANGE, who = 0, ride = CARRY_RANGE;
    for (const p of all) {
      if (p.id === me.id || p.carried_by !== 0) continue;
      const d = aboard ? Math.hypot(p.p[0] - me.p[0], p.p[1] - me.p[1], p.p[2] - me.p[2]) : Math.hypot(p.p[0] - eye.x, p.p[1] - me.p[1], p.p[2] - eye.z);
      if ((p.downed || p.dead && w.map_id === 'st_jude') && p.connected && p.vehicle === me.vehicle && d <= help && (d < help || !who)) { help = d; who = p.id; } // aboard, only friends aboard are in reach
      if (legs && !aboard && p.vehicle === 0 && p.grabbed_by === 0 && p.locker === 0 && p.connected && !p.dead && p.carrying === 0 && (p.downed || p.limbs & LEGS) && d <= ride && (d < ride || !load)) { ride = d; load = p.id; }
    }
    if (who) { if (me.carrying === 0) { hold.id = who; out.push(hold); } } // hands full: neither a revive nor anything else
    else if (aboard || me.locker) out.push(LEAVE);
    else {
      let best = Infinity, pick: Reach | null = null, d = 0;
      for (const t of w.interacts) { const f = t.kind === 'locker' ? FRONT : 0; if (!used.includes(t.id) && (!me.core || isCoreSlot(t)) && (d = dist(t.p[0] + Math.sin(t.yaw) * f, t.p[1], t.p[2] + Math.cos(t.yaw) * f, best)) < best) { best = d; pick = use; use.at = t; } }
      // Doors: at eye height in the middle of the frame, open or shut.
      for (const b of w.breakables) {
        if (b.kind !== 'door') continue; const s = doors.find(s => s.id === b.id); if (!s || s.hp <= 0) continue;
        if ((d = dist(b.p[0], Math.min(b.p[1] + 2 * b.half[1], Math.max(b.p[1], eye.y)), b.p[2], best)) < best) { best = d; pick = hinge; hinge.id = b.id; hinge.open = s.on; }
      }
      // Arms full of core: only a pump takes what is in them, and an elbow opens a door. Else a cart: the nearest point of its
      // box, a little taller than it is.
      if (!me.core) for (const v of near.vehicles) {
        _q.fromArray(v.q); _l.set(eye.x - v.p[0], eye.y - v.p[1], eye.z - v.p[2]).applyQuaternion(_q.invert());
        _l.set(Math.min(HX, Math.max(-HX, _l.x)), Math.min(HY + 0.6, Math.max(-HY, _l.y)), Math.min(HZ, Math.max(-HZ, _l.z))).applyQuaternion(_q.fromArray(v.q));
        if ((d = dist(v.p[0] + _l.x, v.p[1] + _l.y, v.p[2] + _l.z, best)) >= best) continue;
        const s = freeSeat(v, me.p, me.carrying === 0); if (s < 0) continue; best = d; pick = seat; seat.id = v.id; seat.seat = s; seat.load = me.carrying;
      }
      if (!me.core) for (const t of near.traps) if ((!t.set || me.traps < POCKET) && (d = dist(t.p[0], t.p[1] + 0.1, t.p[2], best)) < best) { best = d; pick = trap; trap.id = t.id; trap.set = t.set; }
      if (!me.core) for (const p of near.pickups) if (p.kind === 'core' && (d = dist(p.p[0], p.p[1] + 0.25, p.p[2], best)) < best) { best = d; pick = core; core.id = p.id; }
      if (near.trolleys) for (const t of near.trolleys) if (t.core !== (me.core !== 0) && (d = dist(t.p[0], t.p[1] + 0.7, t.p[2], best)) < best) { best = d; pick = cart; cart.id = t.id; cart.load = me.core !== 0; }
      if (!me.core && near.npcs) for (const n of near.npcs) { if (n.state !== 'follow' && n.state !== 'stay') continue;
        const x = n.p[0] - eye.x, y = n.p[1] + 1.4 - eye.y, z = n.p[2] - eye.z, l = Math.hypot(x, y, z); if (l + LAST >= best || (look.x * x + look.y * y + look.z * z) / Math.max(l, 0.01) <= FACE) continue;
        if ((d = dist(n.p[0], n.p[1] + 1.4, n.p[2], Infinity)) + LAST < best) { best = d + LAST; pick = soul; soul.id = n.id; soul.stay = n.state === 'stay'; } }
      if (pick === use) use.missing = use.at.kind === 'terminal' ? locked(w, used, use.at.key) : use.at.kind === 'locker' ? me.carrying !== 0 || all.some(p => p.locker === use.at.id) : isCoreSlot(use.at) ? me.core === 0 : use.at.kind === 'fuse_slot' && !carried(w, used, use.at.key);
      if (!pick && !me.core && barred(w, doors, me, all)) pick = gate;
      if (pick && !((pick === core || pick === soul) && me.carrying)) out.push(pick); // a friend on the back and a core before you: F does nothing
    }
  }
  if (me.locker) return out;
  if (aboard) { if (me.seat !== 0 && alive(me) && near.vehicles.some(v => v.id === me.vehicle && v.seats[0] === 0)) out.push(WHEEL); }
  else if (me.core) out.push(PUT);
  else if (me.carrying !== 0) { lift.act = 'drop'; lift.id = me.carrying; out.push(lift); }
  else if (me.carried_by !== 0) { if (alive(me)) { lift.act = 'climb'; lift.id = me.carried_by; out.push(lift); } }
  else if (free && load) { lift.act = 'carry'; lift.id = load; out.push(lift); }
  else if (free && legs && me.traps > 0 && me.grounded) { lay.left = me.traps; out.push(lay); }
  return out;
}
