// What F and G would do right now, for the prompt. Same rules, order, ranges and wall checks as the server:
// `nearest` in interact.rs, `step` in carry.rs and the revive rule of `step_life` in combat.rs.
import type * as THREE from 'three';
import type { BreakableSnap, InteractInit, PlayerSnap, WorldInit } from '../../../shared/protocol';
import { CARRY_RANGE, INTERACT_RANGE, REVIVE_RANGE } from '../../../shared/protocol';
import type { Physics } from '../physics/World';

/** F revives or uses, G carries, drops or climbs. missing = a fuse slot without its fuse: F does nothing there. */
export type Reach = { act: 'revive' | 'carry' | 'drop' | 'climb'; id: number } | { act: 'use'; at: InteractInit; missing: boolean } | { act: 'door'; id: number; open: boolean };

/** Bits of PlayerSnap.limbs that take a leg away. */
const LEGS = 0b1_1110_0000;
const out: Reach[] = [], hold = { act: 'revive' as 'revive' | 'carry' | 'drop' | 'climb', id: 0 }, lift = { act: 'carry' as 'revive' | 'carry' | 'drop' | 'climb', id: 0 };
const use: { act: 'use'; at: InteractInit; missing: boolean } = { act: 'use', at: null as unknown as InteractInit, missing: false };
const hinge = { act: 'door' as const, id: 0, open: false };
const alive = (p: PlayerSnap) => !p.downed && !p.dead;

/** The squad's bag is not on the wire, but `used` tells: a fuse that is gone and not yet in a slot is in somebody's pocket. */
function carried(w: WorldInit, used: readonly number[], key: string): boolean {
  let n = 0; for (const t of w.interacts) if (t.key === key && used.includes(t.id)) n += t.kind === 'fuse' || t.kind === 'keycard' ? 1 : t.kind === 'fuse_slot' ? -1 : 0;
  return n > 0;
}

/** eye = `FpsController.hand`, look = `FpsController.aimDir`. At most one entry for F, then one for G.
 *  The array and its entries are reused by the next call: read them, do not keep them. */
export function reach(w: WorldInit, used: readonly number[], doors: readonly BreakableSnap[], me: PlayerSnap, eye: THREE.Vector3, look: THREE.Vector3, phys: Physics, all: readonly PlayerSnap[]): Reach[] {
  out.length = 0; if (!me.connected || me.dead) return out;
  const free = alive(me) && me.carried_by === 0 && me.roll_t <= 0;
  if (free) {
    let near = REVIVE_RANGE, who = 0, ride = CARRY_RANGE, load = 0; const legs = (me.limbs & LEGS) === 0;
    for (const p of all) {
      if (p.id === me.id || p.carried_by !== 0) continue;
      const d = Math.hypot(p.p[0] - eye.x, p.p[1] - me.p[1], p.p[2] - eye.z);
      if (p.downed && d <= near && (d < near || !who)) { near = d; who = p.id; }
      if (legs && p.connected && !p.dead && p.carrying === 0 && (p.downed || p.limbs & LEGS) && d <= ride && (d < ride || !load)) { ride = d; load = p.id; }
    }
    if (who) { if (me.carrying === 0) { hold.id = who; out.push(hold); } } // hands full: neither a revive nor anything else
    else {
      let best = Infinity, at: InteractInit | null = null;
      for (const t of w.interacts) {
        const x = t.p[0] - eye.x, y = t.p[1] - eye.y, z = t.p[2] - eye.z, d = Math.hypot(x, y, z);
        if (d > INTERACT_RANGE || d >= best || (d >= 0.8 && (look.x * x + look.y * y + look.z * z) / d <= 0.5) || used.includes(t.id)) continue;
        const k = 1 - Math.min(0.25 / Math.max(d, 0.3), 0.8); // things hang on walls, so the ray stops a little short
        if (!phys.walled(eye, x * k, y * k, z * k)) { best = d; at = t; }
      }
      // Doors: at eye height in the middle of the frame, open or shut.
      let door = false;
      for (const b of w.breakables) {
        if (b.kind !== 'door') continue; const s = doors.find(s => s.id === b.id); if (!s || s.hp <= 0) continue;
        const x = b.p[0] - eye.x, y = Math.min(b.p[1] + 2 * b.half[1], Math.max(b.p[1], eye.y)) - eye.y, z = b.p[2] - eye.z, d = Math.hypot(x, y, z);
        if (d > INTERACT_RANGE || d >= best || (d >= 0.8 && (look.x * x + look.y * y + look.z * z) / d <= 0.5)) continue;
        const k = 1 - Math.min(0.25 / Math.max(d, 0.3), 0.8); if (!phys.walled(eye, x * k, y * k, z * k)) { best = d; door = true; hinge.id = b.id; hinge.open = s.on; }
      }
      if (door) out.push(hinge); else if (at) { use.at = at; use.missing = at.kind === 'fuse_slot' && !carried(w, used, at.key); out.push(use); }
    }
    if (me.carrying === 0 && load) { lift.act = 'carry'; lift.id = load; out.push(lift); }
  }
  if (me.carrying !== 0) { lift.act = 'drop'; lift.id = me.carrying; out.push(lift); }
  else if (me.carried_by !== 0 && alive(me)) { lift.act = 'climb'; lift.id = me.carried_by; out.push(lift); }
  return out;
}
