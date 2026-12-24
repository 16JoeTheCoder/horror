import type { BreakableInit, IndoorInit, InteractInit, LandmarkInit, MapId, RockInit, SolidInit, TreeInit, Vec3, ZoneInit } from '../../../shared/protocol';
import { CAMP_RADIUS, CLIFF_RADIUS, GRID_RES, MAP_SIZE } from '../../../shared/protocol';

/** The part of WorldInit that both meshes and colliders are built from. */
export interface WorldShape {
  heights: number[]; grid_res: number; map_size: number; trees: TreeInit[]; rocks: RockInit[];
  solids: SolidInit[]; landmarks: LandmarkInit[]; breakables: BreakableInit[]; interacts: InteractInit[]; indoors: IndoorInit[];
  /** Branches a monster can wait on (Perches.ts). */
  perches: Vec3[];
  /** Seed of the map: Variation.ts grows the same woods for everybody from it. The title screen has none. */
  seed?: number; map_id?: MapId; zones?: ZoneInit[]; /** x, z, radius. */ pools?: Vec3[];
}

/** Roads of mud, the same as in server/src/maps/{pinefall,site09}.rs: x, z of both ends. */
const ROADS: Partial<Record<MapId, readonly (readonly [number, number, number, number])[]>> = {
  pinefall: [[-80, 80, -60, 68], [-60, 68, -18, 66], [-44, 44, -58, 16], [-24, 44, -32, 48], [-64, -12, -58, -50], [-24, -14, -52, -4], [56, 24, 48, 0], [8, 40, 48, 36], [-68, -68, -90, -90]],
  site09: [[-84, 82, -52, 80], [-52, 80, -40, 77], [-40, 77, -30, 76], [-30, 76, -16, 60], [44, 60, 58, 60], [58, 60, 84, 46], [84, 46, 92, 41], [92, 14, 92, 6], [78, -102, 92, -112], [92, -112, 114, -96], [114, -96, 120, -70], [120, -70, 121, -6]],
};
/** Height at which the water of a map has always stood (WATER_HIGH). */
export const FLOOD = -0.55;
/** Gallows Hill (server/src/maps/endless.rs): the land falls between two distances from the fire to the foot. The ring trench there: how far
 *  out, how deep, how wide from its middle to flat land, how high its water comes, and half of what each opening takes of a turn. */
export const HILL = { from: 50, to: 60, foot: -5, ring: 65, bed: -6.5, rim: 4.2, flood: -5.75, bridge: 0.11 } as const;
export const isHill = (w: { map_id?: MapId }) => w.map_id === 'endless';
/** Level of the land before anybody dug: 0 but at the foot of the hill. */
export function landAt(w: { map_id?: MapId }, x: number, z: number): number { if (!isHill(w)) return 0; const t = Math.min(1, Math.max(0, (Math.hypot(x, z) - HILL.from) / (HILL.to - HILL.from))); return HILL.foot * t * t * (3 - 2 * t); }
const inTrench = (w: WorldShape, x: number, z: number) => isHill(w) && Math.abs(Math.hypot(x, z) - HILL.ring) < HILL.rim;
/** Metres from the middle of the nearest road. */
export function roadDist(w: WorldShape, x: number, z: number): number {
  let d = Infinity; for (const [ax, az, bx, bz] of (w.map_id && ROADS[w.map_id]) || []) { const dx = bx - ax, dz = bz - az, t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); d = Math.min(d, Math.hypot(x - ax - dx * t, z - az - dz * t)); } return d;
}
/** 0..1: how much of this ground somebody dug out. `y` is its height. */
export function dug(w: WorldShape, x: number, z: number, y: number): number {
  if (y > -0.05 || !w.zones) return 0; if (isHill(w)) { y -= landAt(w, x, z); if (y > -0.05) return 0; if (inTrench(w, x, z)) return Math.min(1, (-0.05 - y) / 0.5); }
  for (const o of w.zones) if (o.p[1] < 0 && Math.abs(x - o.p[0]) < o.half[0] + 2.2 && Math.abs(z - o.p[2]) < o.half[2] + 2.2) return Math.min(1, (-0.05 - y) / 0.5); return 0;
}
/** Bed of a pool, up to a hand above the line where the water stood. */
export const drowned = (w: WorldShape, x: number, z: number, y: number) => y < (isHill(w) ? HILL.flood : FLOOD) + 0.22 && !!w.pools?.some(p => Math.hypot(x - p[0], z - p[1]) < p[2]);
/** Nothing grows here: road, water or a passage. */
export function barren(w: WorldShape, x: number, z: number, room = 0): boolean {
  if (!w.zones?.length && !w.pools?.length) return false; const y = heightAt(w, x, z); if (isDam(w) && (y < -1.5 || onDam(w, x, z))) return true; return drowned(w, x, z, y) || dug(w, x, z, y) > 0 || roadDist(w, x, z) < 1.9 + room;
}

/** The trees that stand now. Forest.build fills it; monsters look up the trunk they hide behind. */
export const woods: { trees: readonly TreeInit[] } = { trees: [] };
/** The tree whose trunk is nearest to a point, if one is within `reach` metres of its bark. Walks the whole list: once per event, not per frame. */
export function trunkNear(trees: readonly TreeInit[], x: number, z: number, reach = Infinity): TreeInit | null {
  let best: TreeInit | null = null, d = reach; for (const t of trees) { const k = Math.hypot(t.p[0] - x, t.p[2] - z) - t.r; if (k < d) { d = k; best = t; } } return best;
}
/** Radius of a trunk at world height y, as Forest.ts draws it. */
export const trunkRadius = (t: TreeInit, y: number) => t.r * (1 - 0.55 * Math.min(1, Math.max(0, (y - t.p[1] + 0.3) / t.h)));

/** Exact surface height: same triangle split as Rapier's heightfield and server/src/world.rs. */
export function heightAt(w: Pick<WorldShape, 'heights' | 'grid_res' | 'map_size'>, x: number, z: number): number {
  const h = w.heights, n = w.grid_res - 1, c = (v: number) => Math.min(n - 1e-4, Math.max(0, (v / w.map_size + 0.5) * n));
  const gx = c(x), gz = c(z), ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz;
  const at = (i: number, j: number) => h[j * w.grid_res + i];
  if (fx + fz <= 1) { const a = at(ix, iz); return a + fx * (at(ix + 1, iz) - a) + fz * (at(ix, iz + 1) - a); }
  const d = at(ix + 1, iz + 1);
  return d + (1 - fx) * (at(ix, iz + 1) - d) + (1 - fz) * (at(ix + 1, iz) - d);
}

/** Half sizes of the big things in Camp Endless, as modelled in tools/sculta/world/yard.sculta. The server decides where
 *  they stand: any box solid of exactly this size is drawn as that thing instead of a timber wall. The numbers are odd
 *  enough that no wall ever has them. */
export const BIG = { wreck: [0.86, 0.66, 2.05], digger: [1.3, 1.45, 1.95], block: [0.9, 0.5, 0.6], tyres: [0.36, 0.42, 0.35], woodpile: [1.1, 0.56, 0.41] } as const;
/** Sandbags, desks, crates and switches of Sector-9: redline/dressing.ts draws them. */
export const fitted = (w: WorldShape, s: SolidInit) => w.map_id === 'redline_sector9' && s.shape === 'box' && (s.half[0] === 2 && s.half[1] === 0.5 && s.half[2] === 0.35 || w.interacts.some(t => Math.hypot(t.p[0] - s.p[0], t.p[2] - s.p[2]) < 0.05 && Math.max(s.half[0], s.half[2]) < 1));
export type BigKind = keyof typeof BIG;
/** Blackwater Dam (server/src/maps/site09.rs). */
export const isDam = (w: { map_id?: MapId }) => w.map_id === 'site09';
/** A lid of planks or steel you walk on, flush with the ground: over a ditch it is earth (Forest.ts), over the canyon a grate (Dam.ts). */
export const flush = (s: SolidInit) => s.shape === 'box' && s.half[1] <= 0.07;
/** The road on top of the dam and the bars beside it: x from the gatehouse to the other bank, z round 60. */
export const onDam = (w: { map_id?: MapId }, x: number, z: number) => isDam(w) && Math.abs(z - 60) < 7 && x > -18 && x < 46;
/** Middle line of the canyon at some z. */
export const canyonX = (z: number) => 14 + Math.sin(z * 0.045) * 4;
/** Where the cage of the lift stands: x and z of its middle, half its width, half its length between the two gates, floor and roof. */
export const CAGE = { x: 78, z: -84.5, half: 2, long: 4, floor: -4, roof: -1.2, /** Panels at both ends, between them the walls are bars. */ bars: 3.05, /** How far behind the bars the rock runs past. */ deep: 0.42 } as const;
export function bigOf(s: SolidInit): BigKind | null {
  if (s.shape === 'box') for (const k in BIG) if (BIG[k as BigKind].every((v, i) => Math.abs(v - s.half[i]) < 2e-3)) return k as BigKind; return null;
}

/** Metres from the inner walls of a house, negative inside. Same turn as `House::place` on the server. */
export function outside(r: IndoorInit, x: number, z: number): number {
  const s = Math.sin(r.yaw), c = Math.cos(r.yaw), dx = x - r.p[0], dz = z - r.p[2];
  return Math.max(Math.abs(dx * c - dz * s) - r.half[0], Math.abs(dx * s + dz * c) - r.half[2]);
}

export function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Backdrop for the title screen, before any server world exists. Same silhouette, no gameplay. */
export function menuWorld(): WorldShape {
  const r = rng(77), heights: number[] = [], step = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let iz = 0; iz < GRID_RES; iz++) for (let ix = 0; ix < GRID_RES; ix++) {
    const x = (ix / (GRID_RES - 1) - 0.5) * MAP_SIZE, z = (iz / (GRID_RES - 1) - 0.5) * MAP_SIZE, d = Math.hypot(x, z);
    heights.push((Math.sin(x * 0.21 + 1) * 0.6 + Math.sin(z * 0.17 + x * 0.09) * 0.7 + 0.5) * step(CAMP_RADIUS + 2, CAMP_RADIUS + 11, d) + 15 * step(CLIFF_RADIUS, CLIFF_RADIUS + 4, d));
  }
  const ground = { heights, grid_res: GRID_RES, map_size: MAP_SIZE }, trees: TreeInit[] = [];
  while (trees.length < 230) {
    const a = r() * Math.PI * 2, d = Math.sqrt(240 + r() * 1900), x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (trees.some(t => Math.hypot(t.p[0] - x, t.p[2] - z) < 2.8)) continue;
    trees.push({ p: [x, heightAt(ground, x, z), z], r: 0.17 + r() * 0.17, h: 7.5 + r() * 6 });
  }
  const tents: RockInit[] = [{ kind: 'tent', p: [-9.4, 0, -7.6], half: [1.2, 1.9, 1.7], yaw: 0.8 }, { kind: 'tent', p: [9.2, 0, -8.4], half: [1.2, 1.9, 1.7], yaw: -0.75 }];
  const logs: RockInit[] = [0, 1, 2].map(i => {
    const a = Math.PI * (0.75 + 0.25 * i) + Math.PI / 2;
    return { kind: 'log', p: [Math.cos(a) * 4.6, 0.2, Math.sin(a) * 4.6], half: [0.9, 0.2, 0.2], yaw: -a + Math.PI / 2 };
  });
  return { ...ground, trees, rocks: [...logs, ...tents], solids: [], landmarks: [{ key: 'campfire', p: [0, 0, 0], yaw: 0 }], breakables: [], interacts: [], indoors: [], perches: [] };
}
