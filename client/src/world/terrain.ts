import type { BreakableInit, IndoorInit, InteractInit, LandmarkInit, RockInit, SolidInit, TreeInit, Vec3 } from '../../../shared/protocol';
import { CAMP_RADIUS, CLIFF_RADIUS, GRID_RES, MAP_SIZE } from '../../../shared/protocol';

/** The part of WorldInit that both meshes and colliders are built from. */
export interface WorldShape {
  heights: number[]; grid_res: number; map_size: number; trees: TreeInit[]; rocks: RockInit[];
  solids: SolidInit[]; landmarks: LandmarkInit[]; breakables: BreakableInit[]; interacts: InteractInit[]; indoors: IndoorInit[];
  /** Branches a monster can wait on (Perches.ts). */
  perches: Vec3[];
  /** Seed of the map: Variation.ts grows the same woods for everybody from it. The title screen has none. */
  seed?: number;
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
export type BigKind = keyof typeof BIG;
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
