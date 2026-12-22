// What the server will say to a building wish: `settle` and `check` of server/src/build.rs, in the same order and with the
// same numbers. It sends no answer to a refused wish, so the ghost has to know beforehand.
import type { BuildKind, EnemySnap, MapId, PlayerSnap, StructureSnap, Vec3 } from '../../../shared/protocol';
import { BUILD_GRID, BUILD_RANGE, CAPSULE_RADIUS, CLIFF_RADIUS, MAX_STRUCTURES } from '../../../shared/protocol';
import design from '../../../shared/game_design.json';
import { G_BUILD, RAPIER, type Physics } from '../physics/World';
import { heightAt, type WorldShape } from '../world/terrain';
import { DEFS } from './defs';

/** Hands full or not alive, too many structures, too little scrap, too far, too steep, no doorway, something is there. */
export type Refusal = 'hands' | 'limit' | 'scrap' | 'range' | 'slope' | 'opening' | 'blocked';
export interface Plan { at: Vec3; yaw: number; no: Refusal | null }
export interface Point { x: number; y: number; z: number }
export interface RuleCtx {
  world: WorldShape & { map_id: MapId }; phys: Physics; me: PlayerSnap;
  /** Where this player stands: `Predictor.cur`, or the snapshot's place. */
  feet: Point;
  /** Where they stood a moment ago. Inputs wait a tick or two on the server, a wish does not: both places have to do. */
  was?: Point;
  /** `me.scrap`, less what is already promised to wishes on their way. */
  scrap: number;
  structures: readonly StructureSnap[]; players: readonly PlayerSnap[]; enemies: readonly EnemySnap[];
}

const MAX_RISE = 0.7, SLACK = 0.06, f32 = Math.fround, TURN = f32(Math.PI / 12), NO_TURN = { x: 0, y: 0, z: 0, w: 1 };
/** Rust rounds halves away from zero, Math.round rounds them up. */
const round = (v: number) => Math.sign(v) * Math.round(Math.abs(v)), grid = (v: number) => round(f32(v) / BUILD_GRID) * BUILD_GRID;
const RADIUS = Object.fromEntries(Object.entries(design.enemies).map(([k, e]) => [k, e.radius])) as Record<EnemySnap['kind'], number>;

type Corners = Float64Array;
const mine: Corners = new Float64Array(8), other: Corners = new Float64Array(8);
/** Footprint corners on the ground plane: x, z, x, z ... */
function corners(out: Corners, x: number, z: number, yaw: number, hx: number, hz: number): Corners {
  const s = Math.sin(yaw), c = Math.cos(yaw);
  for (let i = 0; i < 4; i++) { const lx = i === 1 || i === 2 ? hx : -hx, lz = i > 1 ? hz : -hz; out[i * 2] = x + lx * c + lz * s; out[i * 2 + 1] = z - lx * s + lz * c; }
  return out;
}
/** Does some edge direction of `r` keep the two rectangles apart? */
function parted(r: Corners, a: Corners, b: Corners): boolean {
  for (let i = 0; i < 2; i++) {
    const ax = r[i * 2 + 2] - r[i * 2], az = r[i * 2 + 3] - r[i * 2 + 1]; let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (let k = 0; k < 8; k += 2) { const p = a[k] * ax + a[k + 1] * az, q = b[k] * ax + b[k + 1] * az; a0 = Math.min(a0, p); a1 = Math.max(a1, p); b0 = Math.min(b0, q); b1 = Math.max(b1, q); }
    if (!(a0 < b1 && b0 < a1)) return true;
  }
  return false;
}
const overlap = (a: Corners, b: Corners) => !parted(a, a, b) && !parted(b, a, b);

/** `WorldData::edge` and `limit`: where the cliff begins. */
function cliff(w: RuleCtx['world'], x: number, z: number): boolean {
  return w.map_id === 'camp' ? Math.hypot(x, z) > CLIFF_RADIUS - 1 : Math.sqrt(Math.sqrt(x ** 4 + z ** 4)) > w.map_size / 2 - 5;
}

const at: Vec3 = [0, 0, 0], result: Plan = { at, yaw: 0, no: null };
/** Fills `at` and `yaw`: on the grid, on the ground, in steps of 15 degrees; boards jump into the nearest doorway. False = no doorway. */
function settle(w: WorldShape, kind: BuildKind, p: Readonly<Vec3>, yaw: number): boolean {
  if (kind === 'boards') {
    let best = 1.2, door: WorldShape['breakables'][number] | null = null;
    for (const b of w.breakables) { if (b.kind !== 'door') continue; const d = Math.hypot(b.p[0] - p[0], b.p[2] - p[2]); if (d < best) { best = d; door = b; } }
    if (door) { at[0] = door.p[0] + Math.sin(door.yaw) * 0.16; at[1] = door.p[1]; at[2] = door.p[2] + Math.cos(door.yaw) * 0.16; result.yaw = door.yaw; return true; }
  }
  at[0] = grid(p[0]); at[2] = grid(p[2]); at[1] = heightAt(w, at[0], at[2]); result.yaw = round(f32(yaw) / TURN) * TURN; return kind !== 'boards';
}

let box: RAPIER.Cuboid | null = null, body: RAPIER.Capsule | null = null;
const centre = { x: 0, y: 0, z: 0 }, spin = { x: 0, y: 0, z: 0, w: 1 }, man = { x: 0, y: 0, z: 0 };
function inside(p: Point, height: number): boolean {
  if (Math.hypot(p.x - centre.x, p.z - centre.z) > 3) return false; // no footprint reaches that far
  body!.halfHeight = height / 2 - CAPSULE_RADIUS; man.x = p.x; man.y = p.y + height / 2; man.z = p.z; return box!.intersectsShape(centre, spin, body!, man, NO_TURN);
}

/** Where a wish would end up, and why not. The answer is reused by the next call: read it, do not keep it. */
export function plan(kind: BuildKind, p: Readonly<Vec3>, yaw: number, ctx: RuleCtx): Plan {
  const sane = Number.isFinite(p[0] + p[1] + p[2] + yaw); result.no = sane ? refuse(kind, ctx, settle(ctx.world, kind, p, yaw)) : 'hands'; return result;
}
const far = (q: Point) => Math.hypot(at[0] - q.x, at[2] - q.z) > BUILD_RANGE || Math.abs(at[1] - q.y) > 2.5;
function refuse(kind: BuildKind, ctx: RuleCtx, found: boolean): Refusal | null {
  const { me, feet, was, world: w } = ctx, def = DEFS[kind], [hx, hy, hz] = def.half, [x, y, z] = at, turn = result.yaw;
  if (!me.connected || me.downed || me.dead || me.carrying !== 0 || me.carried_by !== 0) return 'hands';
  if (ctx.structures.length >= MAX_STRUCTURES) return 'limit';
  if (ctx.scrap < def.cost) return 'scrap';
  if (!found) return 'opening';
  if (far(feet) || (was && far(was))) return 'range';
  let lo = y, hi = y; corners(mine, x, z, turn, hx, hz); for (let i = 0; i < 8; i += 2) { const g = heightAt(w, mine[i], mine[i + 1]); lo = Math.min(lo, g); hi = Math.max(hi, g); }
  if (hi - lo > MAX_RISE || cliff(w, x, z)) return 'slope';
  corners(mine, x, z, turn, hx - SLACK, hz - SLACK);
  for (const s of ctx.structures) { const h = DEFS[s.kind].half; if (overlap(mine, corners(other, s.p[0], s.p[2], s.yaw, h[0] - SLACK, h[2] - SLACK))) return 'blocked'; }
  for (const e of ctx.enemies) if (e.state !== 'dead' && Math.hypot(e.p[0] - x, e.p[2] - z) < RADIUS[e.kind] + Math.min(hx, hz) + 0.2) return 'blocked';
  // Clear of trees, rocks, houses, crates and people. The lowest part may dip into a slope.
  const foot = Math.min(hi - y + 0.12, 2 * hy - 0.1); box ??= new RAPIER.Cuboid(1, 1, 1); body ??= new RAPIER.Capsule(0.5, CAPSULE_RADIUS);
  const half = box.halfExtents; half.x = hx - SLACK; half.y = (2 * hy - foot) / 2; half.z = hz - SLACK;
  centre.x = x; centre.y = y + foot + half.y; centre.z = z; spin.y = Math.sin(turn / 2); spin.w = Math.cos(turn / 2);
  // Teammates are not in the client's physics world, so everybody is asked by hand.
  if (inside(feet, me.height) || (was && inside(was, me.height))) return 'blocked';
  for (const q of ctx.players) if (q.id !== me.id) { man.x = q.p[0]; man.y = q.p[1]; man.z = q.p[2]; if (inside(man, q.height)) return 'blocked'; }
  return kind !== 'boards' && ctx.phys.world.intersectionWithShape(centre, spin, box, undefined, G_BUILD) ? 'blocked' : null;
}
