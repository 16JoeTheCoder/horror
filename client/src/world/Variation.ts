// Seeded variety for the woods: which kind of tree or stone stands where, how it is shaped, and the few shapes they are all made
// of. Runs once per world and allocates nothing afterwards. Two rules. Everything comes from the map's seed, so everybody
// sees the same forest. And nothing lies about collision: trunks and gameplay rocks fill the server's colliders, while whatever
// has none (undergrowth, pebbles, the horizon ring) is thin, low, or beyond the edge of the playable ground.
//
// Trees come in three classes from the server's r and h (or, for an older server, from the same hash of the position):
//   giants  r 0.55..0.95, h 24..36: buttressed feet, dead stubs only above 8 m, a roof of a crown the player has to look up at.
//   grown   r 0.24..0.46, h 13..23: dense fir to the ground, high pine, half-dead, snapped snag, forked double trunk.
//   young   r 0.10..0.19, h 4..9: thin, crowded, dead twigs at lens height.
// Each tree has three levels of detail in the two batches Forest.ts already has: near (mesh trunk + card crown), mid (cheap
// mesh + two cards) and far (one crossed silhouette card, no trunk mesh). Trunks taper inside the collider cylinder of radius r;
// roots may spread wider but never higher than about 0.32 m above the ground.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RockInit, TreeInit } from '../../../shared/protocol';
import { cellUv, type CardName } from './Canopy';
import { hillOf } from './Hill';
import { barren, heightAt, outside, rng, trunkNear, type WorldShape } from './terrain';

export type TreeFamily = 'giant' | 'grown' | 'young' | 'sapling';
export type TreeClass = 'giant' | 'grown' | 'young';
export type RockFamily = 'boulder' | 'slab' | 'outcrop' | 'pebbles';

/** One tree: its trunk and crown at near distance, the cheaper shapes of mid and far distance, and how far it leans (bend trunk radii towards +local x). */
export interface TreeLook { t: TreeInit; family: Exclude<TreeFamily, 'sapling'>; design: number; /** Index into trunks() at near and mid detail. */ trunk: number; midStem: number; /** Index into crowns() at near, mid and far detail; -1 = bare. */ crown: number; midCrown: number; farCrown: number; bend: number; yaw: number; turn: number; wide: number; tall: number; bark: THREE.Color; leaf: THREE.Color }
/** A crown or undergrowth instance without a collider of its own. */
export interface Sprout { x: number; y: number; z: number; crown: number; yaw: number; wide: number; tall: number; leaf: THREE.Color }
/** One tree of the horizon ring beyond the playable edge: a far silhouette card, never a collider. */
export interface RingTree { x: number; y: number; z: number; crown: number; yaw: number; wide: number; tall: number; tone: THREE.Color }
/** A giant that fell and was caught by its neighbours: look only. */
export interface Fallen { x: number; y: number; z: number; yaw: number; pitch: number; roll: number; r: number; h: number; trunk: number; tone: THREE.Color }
export interface Pebble { x: number; y: number; z: number; size: THREE.Vector3; turn: THREE.Euler; tone: THREE.Color }
export interface Woods { trees: TreeLook[]; sprouts: Sprout[]; ring: RingTree[]; fallen: Fallen[]; pebbles: Pebble[]; stats: WoodStats }
/** `spread` = standard deviation of the drawn tree heights over their mean. */
export interface WoodStats { trees: Record<TreeFamily, number>; rocks: Record<RockFamily, number>; height: { min: number; mean: number; max: number; spread: number } }

const _c = new THREE.Color(), _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _a = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
const { clamp, lerp, smoothstep } = THREE.MathUtils;
/** How many units tall a limb's cross-section looks when the unit y is scaled by the tree's height: h/r of a typical tree. */
const RATIO = 36;

/** Deterministic 0..1 hash of a place (rounded to centimetres) and a salt. */
function hashAt(x: number, z: number, salt: number, seed: number) { let h = Math.imul(Math.round(x * 37) | 0, 374761393) ^ Math.imul(Math.round(z * 41) | 0, 668265263) ^ Math.imul(salt + 1, 2246822519) ^ seed; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

/** Smooth noise over the map, 0..1: groves instead of an even mix. */
function field(seed: number, size: number) {
  const at = (x: number, z: number) => { let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ seed; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  return (x: number, z: number) => { x /= size; z /= size; const i = Math.floor(x), k = Math.floor(z), u = smoothstep(x - i, 0, 1), v = smoothstep(z - k, 0, 1); return lerp(lerp(at(i, k), at(i + 1, k), u), lerp(at(i, k + 1), at(i + 1, k + 1), u), v); };
}

export function rockFamily(o: RockInit): Exclude<RockFamily, 'pebbles'> | null { return o.kind === 'ball' ? 'boulder' : o.kind !== 'box' ? null : o.half[1] < o.half[0] * 0.7 ? 'slab' : 'outcrop'; }

/** The nearest point of any mud road to (x, z): its distance and the direction towards it. Null on maps without roads. */
function roadNear(w: WorldShape, x: number, z: number): { d: number; dx: number; dz: number } | null {
  const roads = w.map_id === 'pinefall' ? [[-80, 80, -60, 68], [-60, 68, -18, 66], [-44, 44, -58, 16], [-24, 44, -32, 48], [-64, -12, -58, -50], [-24, -14, -52, -4], [56, 24, 48, 0], [8, 40, 48, 36], [-68, -68, -90, -90]]
    : w.map_id === 'site09' ? [[-84, 82, -52, 80], [-52, 80, -40, 77], [-40, 77, -30, 76], [-30, 76, -16, 60], [44, 60, 58, 60], [58, 60, 84, 46], [84, 46, 92, 41], [92, 14, 92, 6], [78, -102, 92, -112], [92, -112, 114, -96], [114, -96, 120, -70], [120, -70, 121, -6]]
      : null;
  if (!roads) return null; let best: { d: number; dx: number; dz: number } | null = null;
  for (const [ax, az, bx, bz] of roads) { const vx = bx - ax, vz = bz - az, t = clamp(((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz), 0, 1), px = ax + vx * t, pz = az + vz * t, dx = px - x, dz = pz - z, d = Math.hypot(dx, dz) || 1e-4; if (!best || d < best.d) best = { d, dx: dx / d, dz: dz / d }; }
  return best;
}

/** r, h and class of a tree. An older server sends 0.17..0.34 by 6..14; then the same hash places the tree in one of the three classes. */
function classify(t: TreeInit, seed: number, legacy: boolean, k: number): { r: number; h: number; cls: TreeClass } {
  if (!legacy) { const cls: TreeClass = t.r >= 0.5 || t.h >= 24 ? 'giant' : t.r <= 0.205 || t.h <= 9.6 ? 'young' : 'grown'; return { r: t.r, h: t.h, cls }; }
  const pick = Math.floor(hashAt(t.p[0], t.p[2], k * 11, seed) * 9), u1 = hashAt(t.p[0], t.p[2], k * 11 + 3, seed), u2 = hashAt(t.p[0], t.p[2], k * 11 + 5, seed);
  if (pick === 0) return { r: 0.55 + 0.4 * u1, h: 24 + 12 * u2, cls: 'giant' };
  if (pick <= 5) return { r: 0.24 + 0.22 * u1, h: 13 + 10 * u2, cls: 'grown' };
  return { r: 0.10 + 0.09 * u1, h: 4 + 5 * u2, cls: 'young' };
}

/** Decides what grows and lies where. Pure: the same world gives the same woods. `bare` says how trodden a spot is, 0 = path or floor, 1 = wild. */
export function planWoods(w: WorldShape, wild: (x: number, z: number) => number): Woods {
  const seed = Math.imul((w.seed ?? 77) ^ 0x5bd1e995, 0x9e3779b1) >>> 0, r = rng(seed), grove = field(seed ^ 0x51, 19), hue = field(seed ^ 0xc3, 27), wet = field(seed ^ 0x17, 12);
  const high = new Set(w.perches.map(p => trunkNear(w.trees, p[0], p[2]))), gallows = hillOf(w).gallows, legacy = w.trees.length > 0 && w.trees.every(t => t.r < 0.45 && t.h < 15.5);
  const stats: WoodStats = { trees: { giant: 0, grown: 0, young: 0, sapling: 0 }, rocks: { boulder: 0, slab: 0, outcrop: 0, pebbles: 0 }, height: { min: Infinity, mean: 0, max: 0, spread: 0 } };
  const pick = <T,>(l: readonly T[]) => l[Math.min(l.length - 1, Math.floor(r() * l.length))]; let sum = 0, square = 0;
  const sprouts: Sprout[] = [], ring: RingTree[] = [], fallen: Fallen[] = [];
  const trees = w.trees.map((t, k): TreeLook => {
    const [x, , z] = t.p, cls0 = classify(t, seed, legacy, k), r0 = cls0.r, h0 = cls0.h, cls = cls0.cls, eff: TreeInit = { p: t.p, r: r0, h: h0 };
    const h1 = hashAt(x, z, 1, seed), h2 = hashAt(x, z, 2, seed), h3 = hashAt(x, z, 3, seed), h4 = hashAt(x, z, 4, seed), hueK = hue(x, z), perch = high.has(t), hung = t === gallows?.a || t === gallows?.b;
    // Design, lean and size: never two equal ones side by side.
    let design = 0, crown = -1, midCrown = -1, farCrown = 21, trunk = 0, midStem = 3, wide = 0.5 * h0;
    const road = roadNear(w, x, z), nearRoad = road && road.d <= 11;
    let leanAng = 0, leanDir: [number, number] = [Math.cos(h1 * 6.283), Math.sin(h1 * 6.283)];
    const toss = hashAt(x, z, 5, seed), maxLean = cls === 'giant' ? 0.13 : cls === 'grown' ? 0.24 : 0.18;
    if (hung || (nearRoad ? toss < 0.72 : toss < 0.36)) { leanAng = (cls === 'giant' ? 0.07 : 0.05) + (cls === 'giant' ? 0.07 : 0.10) * h2, leanDir = road && nearRoad ? [road.dx * Math.cos((h3 - 0.5) * 0.9) - road.dz * Math.sin((h3 - 0.5) * 0.9), road.dx * Math.sin((h3 - 0.5) * 0.9) + road.dz * Math.cos((h3 - 0.5) * 0.9)] : leanDir; }
    leanAng = Math.min(leanAng, maxLean);
    const bend = Math.tan(leanAng) * h0 / r0, yaw = leanAng > 0.001 ? Math.atan2(-leanDir[1], leanDir[0]) : h1 * 6.283;
    if (cls === 'giant') {
      design = Math.floor(h1 * 3) % 3; trunk = design; midStem = 3 + (design % 2); crown = design; midCrown = 14 + (design % 2); farCrown = 22; wide = (0.50 + 0.10 * h2) * h0;
      stats.trees.giant++;
    } else if (cls === 'grown') {
      design = perch || hung ? 1 : Math.floor(h1 * 5) % 5;
      if (design === 0) { trunk = 5; midStem = 12; crown = 3 + (h2 < 0.5 ? 0 : 1); midCrown = 16; farCrown = 23; wide = (0.50 + 0.14 * h2) * h0; }
      else if (design === 1) { trunk = 6; midStem = 13; crown = 5 + (h2 < 0.5 ? 0 : 1); midCrown = 17; farCrown = 22; wide = (0.40 + 0.10 * h2) * h0; }
      else if (design === 2) { trunk = 7; midStem = 14; crown = 7; midCrown = 18; farCrown = 22; wide = (0.44 + 0.12 * h2) * h0; }
      else if (design === 3) { trunk = 8; midStem = 15; crown = h3 < 0.38 ? -1 : 8 + (h2 < 0.5 ? 0 : 1); midCrown = 19; farCrown = 24; wide = (0.42 + 0.12 * h2) * h0; }
      else { trunk = 9 + (Math.floor(h2 * 3) % 3); midStem = 16; crown = 12 + (h3 < 0.5 ? 0 : 1); midCrown = 16; farCrown = 23; wide = (0.42 + 0.10 * h2) * h0; }
      stats.trees.grown++;
    } else {
      design = perch ? 1 : Math.floor(h1 * 2) % 2; trunk = 17 + design; midStem = 19; crown = 10 + (h2 < 0.5 ? 0 : 1); midCrown = 20; farCrown = 25; wide = (0.40 + 0.12 * h2) * h0;
      stats.trees.young++;
    }
    const tall = h0 * (0.99 + 0.05 * h4), top = h0 * tall - 0.3; sum += top; square += top * top; stats.height.min = Math.min(stats.height.min, top); stats.height.max = Math.max(stats.height.max, top);
    const bark = new THREE.Color(), leaf = new THREE.Color();
    if (cls === 'giant') { bark.setRGB(0.86 + 0.16 * hueK, 0.88, 0.92 + 0.08 * hueK).multiplyScalar(0.76 + 0.3 * h3); leaf.setRGB(0.76 + 0.22 * hueK, 0.94, 1.0).multiplyScalar(0.78 + 0.3 * h4); }
    else if (cls === 'grown') { bark.setRGB(0.88 + 0.18 * hueK, 0.9, 0.9 + 0.06 * hueK).multiplyScalar(0.78 + 0.32 * h3); leaf.setRGB(0.78 + 0.3 * hueK, 0.96 + 0.06 * h4, 1.04 - 0.22 * hueK).multiplyScalar(0.8 + 0.34 * h4); if (design === 3) leaf.setRGB(0.8, 0.74, 0.66).multiplyScalar(0.76 + 0.25 * h3); }
    else { bark.setRGB(0.86 + 0.14 * hueK, 0.86, 0.88).multiplyScalar(0.78 + 0.3 * h3); leaf.setRGB(0.8 + 0.24 * hueK, 0.96, 0.98).multiplyScalar(0.78 + 0.3 * h4); }
    if (design === 2 && cls === 'grown') leaf.setRGB(0.8, 0.78, 0.7).multiplyScalar(0.8 + 0.2 * h4);
    return { t: eff, family: cls, design, trunk, midStem, crown, midCrown, farCrown, bend, yaw, turn: h4 * 6.283, wide, tall, bark, leaf };
  });
  const n = Math.max(1, trees.length); stats.height.mean = sum / n; stats.height.spread = Math.sqrt(Math.max(0, square / n - stats.height.mean ** 2)) / (stats.height.mean || 1); if (!trees.length) stats.height.min = 0;

  // Undergrowth and pebbles: one try per cell of a jittered grid, so neither rows nor heaps form. Undergrowth wants two trees
  // close by: it never grows into the open, where it would be mistaken for cover.
  const pebbles: Pebble[] = [], reach = w.map_size / 2 - 5.5, CELL = 3.1, cells = Math.ceil(reach / CELL), free = (x: number, z: number, room: number) => !w.rocks.some(o => Math.hypot(o.p[0] - x, o.p[2] - z) < Math.max(o.half[0], o.half[2]) + room) && !w.indoors.some(o => outside(o, x, z) < 1) && !w.solids.some(s => Math.hypot(s.p[0] - x, s.p[2] - z) < Math.max(s.half[0], s.half[2]) + room);
  for (let iz = -cells; iz < cells; iz++) for (let ix = -cells; ix < cells; ix++) {
    const x = (ix + 0.1 + 0.8 * r()) * CELL, z = (iz + 0.1 + 0.8 * r()) * CELL, u = r(), v = r(), size = r(), shape = r(), wildness = wild(x, z); if (Math.max(Math.abs(x), Math.abs(z)) > reach || wildness < 0.7 || barren(w, x, z, 0.5)) continue;
    let close = 0; for (const t of w.trees) { const d = Math.hypot(t.p[0] - x, t.p[2] - z); if (d < 4.8) close++; } if (close < 2) { if (v < 0.075 && free(x, z, 0.15)) cluster(x, z, 4 + Math.floor(r() * 6), 0.5 + r() * 0.4); continue; }
    if (u < 0.16 + 0.56 * smoothstep(wet(x, z), 0.35, 0.75) && free(x, z, 0.4)) {
      const kind = shape < 0.17 && grove(x, z) > 0.55 ? 'sapling' : shape < 0.27 ? 'twig' : 'fern';
      if (kind === 'sapling') { const tall = 0.9 + size * size * 1.9; sprouts.push({ x, y: heightAt(w, x, z) - 0.03, z, crown: pick([29, 30]), yaw: r() * 6.283, tall, wide: tall * (0.36 + r() * 0.14), leaf: new THREE.Color(0.8 + 0.3 * hue(x, z), 0.98, 0.95).multiplyScalar(0.74 + r() * 0.3) }); }
      else if (kind === 'twig') { const tall = 0.65 + size * 0.7; sprouts.push({ x, y: heightAt(w, x, z) - 0.03, z, crown: 31, yaw: r() * 6.283, tall, wide: tall * (0.95 + r() * 0.5), leaf: new THREE.Color(0.86, 0.83, 0.78).multiplyScalar(0.8 + r() * 0.3) }); }
      else { const tall = 0.55 + size * 0.6; sprouts.push({ x, y: heightAt(w, x, z) - 0.03, z, crown: pick([26, 27, 28]), yaw: r() * 6.283, tall, wide: tall * (1.3 + r() * 0.5), leaf: new THREE.Color(0.86 + 0.26 * hue(x, z), 1.0, 0.86).multiplyScalar(0.72 + r() * 0.34) }); }
      stats.trees.sapling++;
    } else if (v < 0.075 && free(x, z, 0.15)) cluster(x, z, 4 + Math.floor(r() * 6), 0.5 + r() * 0.4);
  }
  for (const o of w.rocks) { const f = rockFamily(o); if (!f) continue; stats.rocks[f]++; const k = 3 + Math.floor(r() * 5); for (let i = 0; i < k; i++) { const a = r() * 6.283, d = Math.max(o.half[0], o.half[2]) * (f === 'boulder' ? 0.86 : 1.0) + 0.08 + r() * 0.3; pebble(o.p[0] + Math.cos(a) * d, o.p[2] + Math.sin(a) * d, 1.6); } }
  function cluster(x: number, z: number, count: number, spread: number) { stats.rocks.pebbles++; for (let i = 0; i < count; i++) { const a = r() * 6.283, d = Math.sqrt(r()) * spread; pebble(x + Math.cos(a) * d, z + Math.sin(a) * d); } }
  function pebble(x: number, z: number, big = 1) { const s = (0.045 + 0.10 * r() * r()) * big, g = 0.62 + r() * 0.4, moss = r() < 0.35 ? 0.5 + r() * 0.5 : 0; pebbles.push({ x, y: heightAt(w, x, z) + s * 0.12, z, size: new THREE.Vector3(s * (0.9 + r() * 0.7), s * (0.55 + r() * 0.35), s * (0.8 + r() * 0.5)), turn: new THREE.Euler((r() - 0.5) * 0.5, r() * 6.283, (r() - 0.5) * 0.5), tone: new THREE.Color(g * lerp(1, 0.62, moss), g * lerp(1, 0.86, moss), g * lerp(1, 0.42, moss)) }); }

  // The horizon: a closed ring of silhouettes two rows deep on the rising rim beyond the playable edge, so no view ever ends on bare sky.
  if (w.map_id && w.map_id !== 'st_jude' && w.trees.length > 0) {
    const limit = w.map_size / 2 - 4, half = w.map_size / 2 - 1.2, N = 260;
    for (const [row, e] of [[0, limit + 1.7], [1, limit + 4.1]] as const) for (let i = 0; i < N; i++) {
      const a = (i + row * 0.5 + (r() - 0.5) * 0.6) / N * 6.283, ca = Math.cos(a), sa = Math.sin(a), rr = e / Math.pow(Math.abs(ca) ** 4 + Math.abs(sa) ** 4, 0.25), x = clamp(ca * rr, -half, half), z = clamp(sa * rr, -half, half), h1 = r(), h2 = r(), h3 = r(), cls = h3 < 0.3 ? 1 : 0;
      if (w.indoors.some(o => outside(o, x, z) < 1)) continue;
      // A low, continuous, uneven tree line rising from just behind the rim: no giants, bases at shore level so no card floats.
      void cls; const tall = 8 + h1 * 6 + row * 2.5, wide = 0.54 * tall + h2 * 0.8, yBase = heightAt(w, x * 0.978, z * 0.978) - 0.3;
      // Where the edge is a cliff they stand on top of it, at the very rim: at its foot half of every card would stick in the rock.
      const top = Math.max(heightAt(w, x, z), heightAt(w, clamp(x * 1.03, -half, half), clamp(z * 1.03, -half, half))), cliff = w.map_id !== 'pinefall' && top - yBase > 1.5;
      ring.push({ x, y: cliff ? top - 0.4 : yBase, z, crown: h3 < 0.14 ? 24 : h2 < 0.55 ? 22 : 23, yaw: h1 * 6.283, wide, tall, tone: new THREE.Color().setRGB(0.8 + 0.2 * h1, 0.9, 0.95 + 0.1 * h2).multiplyScalar(0.7 + 0.25 * h3) });
    }
    // One fallen giant caught in its neighbours, only for the look (no collider).
    const cards: Record<string, [number, number, number, number]> = { pinefall: [-58, 60.5, 2.2, 0.62], site09: [-68, 78.5, 0.7, 0.58], endless: [26, 17, 1.9, 0.56] };
    const card = w.map_id && cards[w.map_id];
    if (card) fallen.push({ x: card[0], y: heightAt(w, card[0], card[1]) + 0.5, z: card[1], yaw: card[2], pitch: 0.42, roll: 0.18, r: card[3], h: 26, trunk: 0, tone: new THREE.Color(0.82, 0.86, 0.9) });
  }
  return { trees, sprouts, ring, fallen, pebbles, stats };
}

/** Where a trunk goes: at its place, turned so its lean points where the plan decided, sheared along +x. */
export const trunkMatrix = (l: TreeLook, out: THREE.Matrix4) => {
  const dx = Math.cos(l.yaw) * l.bend * l.t.r, dz = -Math.sin(l.yaw) * l.bend * l.t.r;
  out.compose(_p.set(l.t.p[0], l.t.p[1] - 0.3, l.t.p[2]), _q.setFromAxisAngle(UP, l.yaw), _s.set(l.t.r, l.t.h, l.t.r)); out.elements[4] = dx; out.elements[6] = dz; return out;
};
export function crownMatrix(l: TreeLook, out: THREE.Matrix4) {
  const dx = Math.cos(l.yaw) * l.bend * l.t.r, dz = -Math.sin(l.yaw) * l.bend * l.t.r;
  out.compose(_p.set(l.t.p[0], l.t.p[1] - 0.3, l.t.p[2]), _q.setFromAxisAngle(UP, l.turn), _s.set(l.wide, l.tall, l.wide)); out.elements[4] = dx; out.elements[6] = dz; return out;
}

// ---------- buffers ----------
interface Buf { pos: number[]; nor: number[]; uv: number[]; col: number[] }
const buf = (): Buf => ({ pos: [], nor: [], uv: [], col: [] });
function finish(b: Buf): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3)); g.computeBoundingSphere(); return g;
}
function vert(b: Buf, x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, c: THREE.Color) { b.pos.push(x, y, z); b.nor.push(nx, ny, nz); b.uv.push(u, v); b.col.push(c.r, c.g, c.b); }
function tri(b: Buf, A: number[], B: number[], C: number[], n: number[], c: THREE.Color) { for (const p of [A, B, C]) vert(b, p[0], p[1], p[2], n[0], n[1], n[2], 0, 0, c); }
/** A triangle whose normal is worked out from its winding, flipped to face mostly up. */
function triUp(b: Buf, A: number[], B: number[], C: number[], c: THREE.Color) {
  const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
  if (ny < 0) { tri(b, A, C, B, [-nx, -ny, -nz], c); } else tri(b, A, B, C, [nx, ny, nz], c);
}

/** A tapered round tube between two points in unit space (x, z in trunk radii; y in tree heights), y thickened by RATIO so limbs stay round. */
function tubeU(b: Buf, p0: number[], p1: number[], r0: number, r1: number, c: THREE.Color, sides = 5) {
  const ax = p1[0] - p0[0], ay = (p1[1] - p0[1]) * RATIO, az = p1[2] - p0[2], len = Math.hypot(ax, ay, az) || 1, dx = ax / len, dy = ay / len, dz = az / len;
  let ux = dz, uy = 0, uz = -dx, ul = Math.hypot(ux, uy, uz); if (ul < 1e-4) { ux = 1; uz = 0; ul = 1; } ux /= ul; uz /= ul;
  const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
  const A: number[][] = [], C: number[][] = [];
  for (let s = 0; s < sides; s++) { const a = s / sides * 6.283, ca = Math.cos(a), sa = Math.sin(a), nx = ux * ca + vx * sa, ny = uy * ca + vy * sa, nz = uz * ca + vz * sa, nl = Math.hypot(nx, ny * RATIO, nz) || 1; A.push([p0[0] + nx * r0, p0[1] + ny * r0 / RATIO, p0[2] + nz * r0, nx / nl, ny * RATIO / nl, nz / nl]); C.push([p1[0] + nx * r1, p1[1] + ny * r1 / RATIO, p1[2] + nz * r1, nx / nl, ny * RATIO / nl, nz / nl]); }
  for (let s = 0; s < sides; s++) { const n = (s + 1) % sides; for (const P of [A[s], C[s], A[n], A[n], C[s], C[n]]) vert(b, P[0], P[1], P[2], P[3], P[4], P[5], 0, 0, c); }
}

/** A horizontal limb from the trunk surface at height y, with an optional fork twig: lengths in radii, rise in tree heights. */
function limbAt(b: Buf, seedR: () => number, cx: number, y: number, rad: number, az: number, len: number, rise: number, thick: number, c: THREE.Color, fork: number) {
  const bx = cx + Math.cos(az) * rad * 0.82, bz = Math.sin(az) * rad * 0.82, tx = bx + Math.cos(az) * len, ty = y + rise, tz = bz + Math.sin(az) * len;
  tubeU(b, [bx, y, bz], [tx, ty, tz], thick, thick * 0.32, c, 5);
  if (seedR() < fork) { const k = 0.45 + seedR() * 0.25, az2 = az + (seedR() < 0.5 ? 0.8 : -0.8), l2 = len * (0.4 + seedR() * 0.3), fx = bx + (tx - bx) * k, fy = y + (ty - y) * k, fz = bz + (tz - bz) * k; tubeU(b, [fx, fy, fz], [fx + Math.cos(az2) * l2, fy + rise * 0.6 + 0.012, fz + Math.sin(az2) * l2], thick * 0.52, thick * 0.2, c, 4); }
}

/** Buttress roots spreading over the ground like fingers: wide at the foot of the trunk, pinched out at the tips, never higher than hUnit. */
function rootFins(b: Buf, seedR: () => number, n: number, reach: number, hUnit: number, c: THREE.Color) {
  for (let i = 0; i < n; i++) {
    const az = i / n * 6.283 + seedR() * 0.55, L = reach * (0.68 + 0.5 * seedR()), chord = 0.34 + 0.16 * seedR(), ts = [0, 0.35, 0.72, 1], R: number[][] = [], E: number[][][] = [];
    for (const t of ts) { const rr = lerp(0.86, L, t), hh = Math.max(0, hUnit * Math.pow(1 - t, 1.3)), ch = lerp(chord, 0.03, t); R.push([rr * Math.cos(az), hh + 0.001, rr * Math.sin(az)]); E.push([[rr * Math.cos(az - ch), 0.0005, rr * Math.sin(az - ch)], [rr * Math.cos(az + ch), 0.0005, rr * Math.sin(az + ch)]]); }
    for (let k = 0; k < ts.length - 1; k++) {
      const r0 = R[k], r1 = R[k + 1], l0 = E[k][0], l1 = E[k + 1][0], q0 = E[k][1], q1 = E[k + 1][1];
      triUp(b, r0, r1, l1, c); triUp(b, r0, l1, l0, c); triUp(b, r0, q0, q1, c); triUp(b, r0, q1, r1, c);
    }
  }
}

/** Grown tree trunk: tapered cylinder (100% of r at the foot, never wider above the root flare), a slight wobble, dead arms. */
function taperTint(cls: TreeClass, design: number, seed: number): (y: number) => THREE.Color {
  const base: [number, number, number] = cls === 'giant' ? [0.20, 0.19, 0.185] : design === 3 ? [0.27, 0.27, 0.29] : design === 2 ? [0.20, 0.19, 0.185] : cls === 'young' ? [0.21, 0.20, 0.18] : [0.20, 0.185, 0.17];
  const hi: [number, number, number] = design === 3 ? [0.36, 0.36, 0.39] : [0.29, 0.26, 0.235];
  return y => { const t = smoothstep(y, 0.05, 0.85); return _c.setRGB(base[0] + (hi[0] - base[0]) * t, base[1] + (hi[1] - base[1]) * t, base[2] + (hi[2] - base[2]) * t).multiplyScalar(0.9 + 0.1 * Math.sin(y * 23 + seed)).clone(); };
}

interface TrunkOpts { seed: number; sides: number; ys: number[]; top: number; taper: number; wobble: number; broken?: boolean; tint: (y: number) => THREE.Color }
/** Rings of a tapering trunk, unit space. Returns the radius at any y. */
function trunkRings(b: Buf, o: TrunkOpts): (y: number) => number {
  const { seed, sides } = o, r = rng(seed), lump = Array.from({ length: sides }, (_, i) => 1 + 0.045 * Math.sin(i * 2.1 + seed) + 0.03 * (r() - 0.5));
  const rad = (y: number) => { const u = clamp(y / Math.max(1e-4, o.top), 0, 1), base = 1 - (1 - o.taper) * Math.pow(u, 0.9), flare = y < 0.012 ? 0.16 * Math.pow(1 - y / 0.012, 2) : 0; return base * 0.985 + flare; };
  const cxy = (y: number) => [0.10 * o.wobble * Math.sin(y * 11 + seed) * Math.min(1, y * 5), 0.09 * o.wobble * Math.cos(y * 9.3 + seed * 1.7) * Math.min(1, y * 5)];
  const rings: { p: number[]; n: number[]; c: THREE.Color }[][] = [];
  o.ys.forEach((y, j) => {
    const top = j === o.ys.length - 1, arr: { p: number[]; n: number[]; c: THREE.Color }[] = [], [cx, cz] = cxy(y), rr0 = rad(y);
    for (let s = 0; s < sides; s++) {
      const a = s / sides * 6.283, ca = Math.cos(a), sa = Math.sin(a); let yy = y, k = 1;
      if (o.broken && top) { yy = Math.max(0.42 * o.top, y + (r() - 0.5) * 0.035); k = 0.84 + 0.14 * Math.sin(s * 2.4 + seed); }
      const rr = rr0 * lump[s] * k, nx = ca, nz = sa, nl = Math.hypot(nx, 0.06, nz);
      arr.push({ p: [cx + rr * ca, yy, cz + rr * sa], n: [nx / nl, 0.06 / nl, nz / nl], c: o.tint(yy) });
    }
    rings.push(arr);
  });
  for (let j = 0; j < rings.length - 1; j++) for (let s = 0; s < sides; s++) { const n = (s + 1) % sides, A = rings[j][s], B = rings[j][n], C = rings[j + 1][s], D = rings[j + 1][n]; for (const P of [A, C, B, B, C, D]) vert(b, P.p[0], P.p[1], P.p[2], P.n[0], P.n[1], P.n[2], 0, 0, P.c); }
  const last = rings[rings.length - 1], capY = o.broken ? o.top - 0.035 : o.top + 0.008, cc = o.tint(o.top), [cxT, czT] = cxy(o.top);
  for (let s = 0; s < sides; s++) { const A = last[s], B = last[(s + 1) % sides]; tri(b, A.p, B.p, [cxT, capY, czT], [0, 1, 0], cc); }
  return rad;
}

/** Unit trunks, in the order Forest.ts draws them: 0-2 giant near, 3-4 giant mid, 5-8 grown near (fir, pine, half-dead, snag), 9-11 double near, 12-16 grown mid, 17-18 young near, 19 young mid. */
export function trunks(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [], cols = (a: [number, number, number]) => new THREE.Color(a[0], a[1], a[2]);
  // Giants, near: 12 sides, buttressed roots like fingers, thick broken stubs only above 8 m (y > 0.33 at h 24).
  for (let v = 0; v < 3; v++) {
    const b = buf(), seed = 410 + v * 17, r = rng(seed), tint = taperTint('giant', 0, seed), ys = [0, 0.004, 0.0085, 0.012, 0.03, 0.08, 0.16, 0.28, 0.42, 0.56, 0.7, 0.84, 0.94, 0.985];
    const rad = trunkRings(b, { seed, sides: 10, ys, top: 0.99, taper: 0.60, wobble: 0.7, tint }); rootFins(b, r, 6 + (v % 2), 2.05 + 0.15 * v, 0.0088, tint(0.004));
    const limbCol = tint(0.5); for (let i = 0; i < 4; i++) { const y = 0.36 + r() * 0.38, az = r() * 6.283; limbAt(b, r, 0, y, rad(y), az, 1.6 + r() * 3.2, (r() - 0.3) * 0.05, 0.26 + r() * 0.16, limbCol, 0.6); }
    out.push(finish(b));
  }
  // Giants, mid: 7 sides, fewer rings, 3 root fins, 2 stubs.
  for (let v = 0; v < 2; v++) {
    const b = buf(), seed = 470 + v * 13, r = rng(seed), tint = taperTint('giant', 0, seed), rad = trunkRings(b, { seed, sides: 7, ys: [0, 0.006, 0.05, 0.2, 0.45, 0.7, 0.99], top: 0.99, taper: 0.62, wobble: 0.6, tint });
    rootFins(b, r, 3, 1.95, 0.0085, tint(0.004)); const lc = tint(0.5); for (let i = 0; i < 2; i++) { const y = 0.42 + r() * 0.3; limbAt(b, r, 0, y, rad(y), r() * 6.283, 1.8 + r() * 2.2, 0, 0.3, lc, 0); }
    out.push(finish(b));
  }
  // Grown, near.
  for (let design = 0; design < 4; design++) {
    const b = buf(), seed = 520 + design * 19, r = rng(seed), tint = taperTint('grown', design, seed), cls = 'grown' as const;
    const ys = design === 3 ? [0, 0.005, 0.012, 0.04, 0.12, 0.24, 0.36, 0.48, 0.58, 0.68] : [0, 0.005, 0.012, 0.035, 0.09, 0.18, 0.3, 0.44, 0.58, 0.72, 0.86, 0.96, 1];
    const top = design === 3 ? 0.64 + r() * 0.14 : 1;
    const rad = trunkRings(b, { seed, sides: 8, ys, top, taper: design === 0 ? 0.5 : 0.58, wobble: 0.8, broken: design === 3, tint });
    const lc = tint(0.3);
    if (design === 3) {
      for (let i = 0; i < 6; i++) { const y = 0.2 + r() * 0.36, az = r() * 6.283; limbAt(b, r, 0, y, rad(y), az, 2.6 + r() * 3.2, (r() - 0.35) * 0.07, 0.15 + r() * 0.1, lc, 0.7); }
      for (let k = 0; k < 4; k++) { const az = k / 4 * 6.283 + r(), rr = 0.44, h = 0.05 + r() * 0.08; tubeU(b, [Math.cos(az) * rr, top - 0.02, Math.sin(az) * rr], [Math.cos(az) * (rr + 0.1), top + h, Math.sin(az) * (rr + 0.1)], 0.1, 0.02, lc, 4); }
    } else if (design === 0) {
      for (let i = 0; i < 5; i++) { const y = 0.05 + r() * 0.2, az = r() * 6.283; limbAt(b, r, 0, y, rad(y), az, 2.0 + r() * 1.8, -0.025 + r() * 0.03, 0.07, lc, 0.35); }
    } else if (design === 1) {
      // Arms at head height, then bare trunk up to the crown.
      for (const y of [0.085, 0.12, 0.17, 0.24, 0.32]) { const az = r() * 6.283; limbAt(b, r, 0, y + r() * 0.02, rad(y), az, 2.8 + r() * 2.2, 0.02 + r() * 0.035, 0.1 + r() * 0.05, lc, 0.75); }
    } else {
      // Half dead: heavy arms on one side, a few stubs on the other.
      for (let i = 0; i < 4; i++) { const y = 0.1 + i * 0.09 + r() * 0.03, az = -0.5 + r() * 1.4; limbAt(b, r, 0, y, rad(y), az, 3.0 + r() * 2.0, -0.02 + r() * 0.05, 0.11, lc, 0.8); }
      for (let i = 0; i < 2; i++) { const y = 0.18 + i * 0.14; limbAt(b, r, 0, y, rad(y), Math.PI + (r() - 0.5) * 1.2, 1.8 + r(), 0.03, 0.08, lc, 0.4); }
    }
    void cls; out.push(finish(b));
  }
  // Grown double trunks, near: fork at 2-4 m (y 0.13, 0.18, 0.23 of h 13..23), two stems spreading apart.
  for (let v = 0; v < 3; v++) {
    const b = buf(), seed = 600 + v * 23, r = rng(seed), tint = taperTint('grown', 4, seed), forkY = [0.13, 0.18, 0.23][v];
    const rad = trunkRings(b, { seed, sides: 8, ys: [0, 0.005, 0.012, 0.045, forkY * 0.5, forkY], top: forkY, taper: 0.84, wobble: 0.7, tint });
    for (const side of [-1, 1]) {
      const topY = 0.94 + side * 0.05, spread = 1.5 + 0.9 * r() + v * 0.4, stemSides = 7, stemYs = [0, 0.18, 0.4, 0.62, 0.82, 1];
      const ringAt = (t: number) => { const y = lerp(forkY, topY, t), cx = side * spread * Math.pow(t, 1.05), cz = side * 0.18 * Math.sin(t * 3 + seed), rr = (0.64 - 0.34 * t) * (1 + 0.04 * Math.sin(t * 9 + seed)); const arr: { p: number[]; n: number[]; c: THREE.Color }[] = []; for (let s = 0; s < stemSides; s++) { const a = s / stemSides * 6.283, ca = Math.cos(a), sa = Math.sin(a); arr.push({ p: [cx + rr * ca, y, cz + rr * sa], n: [ca, 0.08, sa], c: tint(y) }); } return arr; };
      const rings = stemYs.map(ringAt);
      for (let j = 0; j < rings.length - 1; j++) for (let s = 0; s < stemSides; s++) { const n = (s + 1) % stemSides, A = rings[j][s], B = rings[j][n], C = rings[j + 1][s], D = rings[j + 1][n]; for (const P of [A, C, B, B, C, D]) vert(b, P.p[0], P.p[1], P.p[2], P.n[0], P.n[1], P.n[2], 0, 0, P.c); }
      const last = rings[rings.length - 1], capX = side * spread, capZ = side * 0.18 * Math.sin(3 + seed); for (let s = 0; s < stemSides; s++) tri(b, last[s].p, last[(s + 1) % stemSides].p, [capX, topY + 0.01, capZ], [0, 1, 0], tint(topY));
      for (let i = 0; i < 2; i++) { const t = 0.3 + i * 0.28, y = lerp(forkY, topY, t), az = r() * 6.283; limbAt(b, r, side * spread * Math.pow(t, 1.05), y, 0.5 - 0.25 * t, az, 2.4 + r() * 1.6, 0.02, 0.08, tint(y), 0.5); }
    }
    void rad; out.push(finish(b));
  }
  // Grown, mid: 6 sides, few rings, one or two arms.
  for (let design = 0; design < 5; design++) {
    const b = buf(), seed = 660 + design * 11, r = rng(seed), tint = taperTint('grown', design, seed), d3 = design === 3;
    const ys = d3 ? [0, 0.008, 0.08, 0.25, 0.45, 0.62] : [0, 0.008, 0.07, 0.25, 0.5, 0.75, 1], top = d3 ? 0.68 : 1;
    if (design === 4) {
      const rad = trunkRings(b, { seed, sides: 5, ys: [0, 0.008, 0.07, 0.2], top: 0.2, taper: 0.86, wobble: 0.6, tint });
      for (const side of [-1, 1]) { const rings: { p: number[]; n: number[]; c: THREE.Color }[][] = []; for (const t of [0, 0.35, 0.7, 1]) { const y = lerp(0.2, 0.95, t), cx = side * 2.0 * t, rr = 0.62 - 0.3 * t, arr: { p: number[]; n: number[]; c: THREE.Color }[] = []; for (let s = 0; s < 5; s++) { const a = s / 5 * 6.283; arr.push({ p: [cx + rr * Math.cos(a), y, rr * Math.sin(a)], n: [Math.cos(a), 0.08, Math.sin(a)], c: tint(y) }); } rings.push(arr); } for (let j = 0; j < rings.length - 1; j++) for (let s = 0; s < 5; s++) { const n = (s + 1) % 5, A = rings[j][s], B = rings[j][n], C = rings[j + 1][s], D = rings[j + 1][n]; for (const P of [A, C, B, B, C, D]) vert(b, P.p[0], P.p[1], P.p[2], P.n[0], P.n[1], P.n[2], 0, 0, P.c); } }
      void rad;
    } else {
      const rad = trunkRings(b, { seed, sides: 6, ys, top, taper: 0.58, wobble: 0.7, broken: d3, tint }), lc = tint(0.3);
      for (let i = 0; i < (d3 ? 3 : 1); i++) { const y = d3 ? 0.25 + r() * 0.3 : 0.1 + r() * 0.1; limbAt(b, r, 0, y, rad(y), r() * 6.283, 2.6 + r() * 2.2, (r() - 0.3) * 0.04, 0.13, lc, d3 ? 0.5 : 0.3); }
    }
    out.push(finish(b));
  }
  // Young, near: thin trunks, dead lower twigs that scratch at the lens.
  for (let v = 0; v < 2; v++) {
    const b = buf(), seed = 720 + v * 29, r = rng(seed), tint = taperTint('young', 0, seed), rad = trunkRings(b, { seed, sides: 6, ys: [0, 0.008, 0.03, 0.12, 0.28, 0.48, 0.7, 0.9, 1], top: 1, taper: 0.45, wobble: 1.1, tint });
    const nT = 9 + v * 2; for (let i = 0; i < nT; i++) { const y = 0.2 + r() * 0.3, az = r() * 6.283; limbAt(b, r, 0, y, rad(y), az, 2.4 + r() * 2.4, (r() - 0.25) * 0.05, 0.09 + r() * 0.04, tint(y), 0.35); }
    out.push(finish(b));
  }
  // Young, mid: a stick.
  {
    const b = buf(), seed = 760, tint = taperTint('young', 0, seed);
    trunkRings(b, { seed, sides: 4, ys: [0, 0.01, 0.3, 0.7, 1], top: 1, taper: 0.45, wobble: 0.8, tint });
    out.push(finish(b));
  }
  void cols;
  // Culling spheres in unit space: height 0..1, a little wider than the trunk so roots and arms stay inside the frustum test.
  for (const g of out) g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.52, 0), 0.62);
  return out;
}

// ---------- crowns ----------
function uvCell(c: CardName): [number, number][] { const [u0, v0, u1, v1] = cellUv(c); return [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]; }
function card(b: Buf, p: THREE.Vector3[], n: THREE.Vector3, uv: [number, number][], color: THREE.Color) { for (const i of [0, 1, 2, 0, 2, 3]) { const q = p[i]; vert(b, q.x, q.y, q.z, n.x, n.y, n.z, uv[i][0], uv[i][1], color); } }
const WHITE = new THREE.Color(1, 1, 1);
/** Vertical plane facing outward at `a`, from height `from` to `to`, full width 2w in the instance's unit space. */
function upright(b: Buf, cell: CardName, a: number, from: number, to: number, w = 0.5, ox = 0) {
  const c = Math.cos(a), s = Math.sin(a), P = (x: number, y: number) => new THREE.Vector3(ox + x * c, y, -x * s), n = new THREE.Vector3(s * 0.42, 0.9, c * 0.42).normalize();
  card(b, [P(-w, from), P(w, from), P(w, to), P(-w, to)], n, uvCell(cell), WHITE);
}
/** A vertical strip (hanging moss or a broken limb card) from `x0,z0` at angle a. */
function strip(b: Buf, cell: CardName, a: number, from: number, to: number, w: number, ox: number, oz: number) {
  const c = Math.cos(a), s = Math.sin(a), P = (x: number, y: number) => new THREE.Vector3(ox + x * c, y, oz - x * s), n = new THREE.Vector3(s * 0.42, 0.9, c * 0.42).normalize();
  card(b, [P(-w, from), P(w, from), P(w, to), P(-w, to)], n, uvCell(cell), WHITE);
}
/** Horizontal whorl of boughs (seen from above or below), centred on ox, oz. */
function skirt(b: Buf, cell: CardName, a: number, y: number, half: number, ox = 0, oz = 0) {
  const c = Math.cos(a), s = Math.sin(a), Q = (x: number, z: number) => new THREE.Vector3(ox + x * c + z * s, y, oz - x * s + z * c);
  card(b, [Q(-half, -half), Q(half, -half), Q(half, half), Q(-half, half)], UP, uvCell(cell), WHITE);
}
interface CrownOpts { from: number; to?: number; fan?: CardName; rot?: number; planes?: number; fanY?: number; fanHalf?: number; skirts?: number[]; moss?: boolean }
/** A crown of alpha-tested cards: crossed vertical branch silhouettes and horizontal whorls for volume from below. */
function cardCrown(cell: CardName, o: CrownOpts, bound = true): THREE.BufferGeometry {
  const b = buf(), rot = o.rot ?? 0, planes = o.planes ?? 3, to = o.to ?? 1;
  for (let i = 0; i < planes; i++) upright(b, cell, rot + i * Math.PI / planes, o.from, to);
  if (o.fan) { const k = 0.68 + 0.32 * (to - o.from); for (const [dy, hf, ang] of o.skirts ? o.skirts.map((dy, i) => [dy, 1 - i * 0.2, 0.4 + i * 0.9] as [number, number, number]) : [[o.fanY ?? 0.12, 1, 0.4], [0.26, 0.68, 1.15]] as [number, number, number][]) skirt(b, o.fan, rot + ang, o.from + dy * (to - o.from), (o.fanHalf ?? 0.43) * hf * k); }
  if (o.moss) { strip(b, 'hanging', rot + 0.3, o.from - 0.16, o.from + 0.14, 0.3, 0.12, 0); strip(b, 'hanging', rot + 1.7, o.from - 0.14, o.from + 0.12, 0.26, -0.1, 0.08); }
  const g = finish(b); if (bound) g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, (o.from + to) * 0.5, 0), Math.max(0.55, (to - o.from) * 0.5 + 0.15)); return g;
}
/** Double trunk crown: two narrower crowns slanting apart with the stems. */
function doubleCrown(cell: CardName, rot: number): THREE.BufferGeometry {
  const b = buf();
  for (const side of [-1, 1]) {
    for (let i = 0; i < 2; i++) {
      const a = rot + side * 0.35 + i * Math.PI / 2, c = Math.cos(a), s = Math.sin(a), from = 0.26, to = 0.97, P = (x: number, y: number) => { const t = clamp((y - 0.2) / 0.8, 0, 1); return new THREE.Vector3(x * c + side * 1.5 * Math.pow(t, 1.05), y, -x * s); }, w = 0.34, n = new THREE.Vector3(s * 0.42, 0.9, c * 0.42).normalize();
      card(b, [P(-w, from), P(w, from), P(w, to), P(-w, to)], n, uvCell(cell), WHITE);
    }
    skirt(b, 'fanSparse', rot + side * 0.5, 0.5, 0.34, side * 1.5 * Math.pow(0.3 / 0.8, 1.05), 0);
    skirt(b, 'fan', rot + side * 0.5 + 0.6, 0.76, 0.25, side * 1.5 * Math.pow(0.56 / 0.8, 1.05), 0);
  }
  return finish(b);
}
/** A fern: arching fronds of two segments radiating from the root, each mapped to a pinna-painted cell. */
function fernShape(cell: CardName, rot: number, seed: number, fronds: number): THREE.BufferGeometry {
  const b = buf(), r = rng(seed), [u0, v0, u1, v1] = cellUv(cell), vm = v0 + (v1 - v0) * 0.52, tint = new THREE.Color();
  for (let i = 0; i < fronds; i++) {
    const a = rot + i / fronds * 6.283 + (r() - 0.5) * 0.5, dx = Math.cos(a), dz = Math.sin(a), sx = -dz, sz = dx, len = 0.86 + r() * 0.26, w = 0.23 + r() * 0.06, lift = 0.8 + r() * 0.28, reach = 0.95 + r() * 0.2;
    const P = (out: number, y: number, side: number) => new THREE.Vector3(dx * out + sx * side, y, dz * out + sz * side), y1 = 0.44 * len * lift, y2 = 0.6 * len * lift, o1 = 0.30 * len * reach, o2 = 0.66 * len * reach, n = new THREE.Vector3(dx * 0.25, 0.95, dz * 0.25).normalize();
    tint.setScalar(0.78 + r() * 0.3);
    card(b, [P(0, 0.02, -w), P(0, 0.02, w), P(o1, y1, w), P(o1, y1, -w)], n, [[u0, v0], [u1, v0], [u1, vm], [u0, vm]], tint);
    card(b, [P(o1, y1, -w), P(o1, y1, w), P(o2, y2, w), P(o2, y2, -w)], n, [[u0, vm], [u1, vm], [u1, v1], [u0, v1]], tint);
  }
  return finish(b);
}

/** Unit crowns, in the order Forest.ts draws them: 0-13 near tree crowns, 14-20 mid, 21-25 far silhouettes, 26-31 undergrowth. */
export function crowns(): THREE.BufferGeometry[] {
  const far = (cell: CardName, rot: number) => { const g = cardCrown(cell, { from: 0.0, rot, planes: 2 }, false); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), 0.5); return g; };
  const mid = (cell: CardName, from: number, rot = 0.5, planes = 2) => { const g = cardCrown(cell, { from, rot, planes }, false); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, (from + 1) * 0.5, 0), 0.6); return g; };
  return [
    // giants: four planes and three whorls, a roof overhead
    cardCrown('giantRoof', { from: 0.53, rot: 0.15, planes: 4, fan: 'fan', skirts: [0.04, 0.2, 0.38], fanHalf: 0.45 }),
    cardCrown('firRagged', { from: 0.56, rot: 0.9, planes: 4, fan: 'fanSparse', skirts: [0.04, 0.2, 0.38], fanHalf: 0.45 }),
    cardCrown('pineWide', { from: 0.5, rot: 1.5, planes: 4, fan: 'fan', skirts: [0.04, 0.18, 0.36], fanHalf: 0.46 }),
    // grown: dense fir down to the ground (four upright cards, no horizontal whorls low down: those read as planks at eye level)
    cardCrown('firDense', { from: 0.045, rot: 0.3, planes: 4 }),
    cardCrown('firRagged', { from: 0.06, rot: 1.2, planes: 4 }),
    // grown: high pine with hanging moss (whorls high up, where they give volume from below)
    cardCrown('pineFull', { from: 0.5, rot: 0.4, planes: 3, fan: 'fan', fanY: 0.1, moss: true }),
    cardCrown('pineSparse', { from: 0.56, rot: 1.3, planes: 3, fan: 'fanSparse', fanY: 0.1 }),
    // grown: half dead (live boughs on one side, bare arms on the other)
    cardCrown('halfDead', { from: 0.28, rot: 0.2, planes: 4 }),
    // grown: snag cards (bare limbs); 8 and 9, then young crowns 10-11, double crowns 12-13
    cardCrown('deadFull', { from: 0.2, rot: 0.4, planes: 2 }),
    cardCrown('deadSparse', { from: 0.3, rot: 1.5, planes: 2 }),
    cardCrown('youngTop', { from: 0.4, rot: 0.3, planes: 3 }),
    cardCrown('youngTop', { from: 0.46, rot: 1.2, planes: 3 }),
    doubleCrown('firDense', 0.3), doubleCrown('pineFull', 1.1),
    // mid detail crowns: 14-20
    mid('giantRoof', 0.56, 0.2, 3), mid('firRagged', 0.57, 0.9, 3),
    mid('firDense', 0.09, 0.3), mid('pineFull', 0.5, 0.4), mid('halfDead', 0.28, 0.2), mid('deadFull', 0.24, 0.4), mid('youngTop', 0.42, 0.3),
    // far silhouettes: 21-25
    far('silGiant', 0.2), far('silPine', 0.5), far('silFir', 0.8), far('silDead', 1.1), far('silYoung', 0.4),
    // undergrowth: 26-31
    fernShape('fernA', 0.0, 21, 7), fernShape('fernB', 0.7, 22, 8), fernShape('fernA', 1.3, 23, 6),
    cardCrown('sapling', { from: 0.03, rot: 0.6, planes: 3 }), cardCrown('sapling', { from: 0.05, rot: 1.7, planes: 3 }),
    cardCrown('twig', { from: 0.03, planes: 2, rot: 0.2 }, false),
  ];
}

/** The four far silhouette cards (giant, pine, fir, dead) for the horizon ring batch. */
export function silhouettes(): THREE.BufferGeometry[] { return crowns().slice(21, 25); }

/** The visible side of a gameplay rock, in the space of its collider: a ball loses at most 8% of its radius, a box only corners and edges, and its top stays level to stand on. */
export function stone(o: RockInit, i: number, seed: number): THREE.BufferGeometry {
  const r = rng(Math.imul(seed ^ 0x2f, 31) + i * 131 + 7), family = rockFamily(o)!, [hx, hy, hz] = o.half; let g: THREE.BufferGeometry;
  if (family === 'boulder') {
    g = new THREE.IcosahedronGeometry(hx, 2); const p = g.attributes.position, cuts = 9 + Math.floor(r() * 12);
    for (let k = 0; k < cuts; k++) { const y = r() * 1.7 - 0.7, a = r() * 6.283, s = Math.sqrt(Math.max(0, 1 - y * y)); shave(p, _s.set(Math.cos(a) * s, y, Math.sin(a) * s), hx * (0.92 + r() * 0.05)); }
  } else if (family === 'slab') {
    const beds = hy > 0.45 ? 4 : 3, parts: THREE.BufferGeometry[] = []; let y = -hy; for (let b = 0; b < beds; b++) {
      const last = b === beds - 1, h = last ? hy - y : hy * 2 / beds * (0.75 + r() * 0.5), kx = last ? 0.985 : 0.87 + 0.11 * ((b + i) % 2) + r() * 0.02, kz = last ? 0.985 : 0.87 + 0.11 * ((b + i) % 2) + r() * 0.02, c = new THREE.BoxGeometry(hx * 2 * kx, h, hz * 2 * kz, 3, 1, 3), p = c.attributes.position;
      for (let v = 0; v < p.count; v++) { const ex = Math.abs(p.getX(v)) > hx * kx * 0.98, ez = Math.abs(p.getZ(v)) > hz * kz * 0.98, j = 1 - 0.055 * Math.abs(Math.sin(p.getX(v) * 9.1 + p.getZ(v) * 7.3 + b * 2 + i)) - (ex && ez ? 0.09 : 0) - (p.getY(v) > 0 ? 0.02 : 0); if (ex || ez) p.setXYZ(v, p.getX(v) * j, p.getY(v), p.getZ(v) * j); }
      c.translate((1 - kx) * hx * (r() - 0.5), y + h / 2, (1 - kz) * hz * (r() - 0.5)); parts.push(c); y += h;
    } g = mergeGeometries(parts)!; for (const x of parts) x.dispose();
  } else {
    g = new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2, 5, 4, 5); const p = g.attributes.position; for (let k = 0; k < 14; k++) {
      const sx = k & 1 ? 1 : -1, sz = k & 2 ? 1 : -1, top = k & 4 ? 1 : k & 8 ? -0.2 : 0; _s.set(sx * (0.3 + r()), top * (0.4 + r()), sz * (0.3 + r())).normalize(); shave(p, _s, (Math.abs(_s.x) * hx + Math.abs(_s.y) * hy + Math.abs(_s.z) * hz) * (0.78 + r() * 0.13));
    }
    const f1 = r() * 6, f2 = r() * 6; for (let v = 0; v < p.count; v++) {
      const x = p.getX(v), y = p.getY(v), z = p.getZ(v), ux = x / hx, uz = z / hz, rim = smoothstep(Math.max(Math.abs(ux), Math.abs(uz)), 0.55, 0.95), cleft = Math.abs(Math.sin(ux * 5.3 + uz * 6.7 + f1 + y * 0.8)) ** 2, chip = 0.5 + 0.5 * Math.sin(ux * 3.1 - uz * 4.3 + f2 + y * 4);
      p.setXYZ(v, x * (1 - rim * 0.10 * cleft), y > hy * 0.6 ? y - rim * hy * 0.09 * chip : y, z * (1 - rim * 0.10 * cleft));
    }
  }
  const beds = family === 'slab' ? hy > 0.45 ? 4 : 3 : 0;
  const warm = r(), tone = 0.74 + r() * 0.36, moss = r() < 0.3 ? 0 : 0.35 + r() * 0.65, turn = r() * 6.283, f = g.index ? g.toNonIndexed() : g; if (f !== g) g.dispose(); f.deleteAttribute('uv'); f.computeVertexNormals(); const p = f.attributes.position, n = f.attributes.normal, a = new Float32Array(p.count * 3);
  for (let v = 0; v < p.count; v++) {
    const x = p.getX(v), y = p.getY(v), z = p.getZ(v), k = tone * (0.68 + 0.32 * clamp(y / hy + 0.8, 0, 1)) * (beds && Math.abs(n.getY(v)) < 0.5 && isFoot(p, v) ? 0.55 : 1), spots = 0.5 + 0.5 * Math.sin(x * 4.3 + i) * Math.sin(z * 3.9 + y * 2.7 + i * 2), m = moss * smoothstep(n.getY(v) * 0.8 + 0.25 * (n.getX(v) * Math.cos(turn) + n.getZ(v) * Math.sin(turn)) + spots * 0.55, 0.45, 0.95);
    _c.setRGB(lerp(0.96, 1.08, warm) * lerp(1, 0.62, m), lerp(1, 1.0, warm) * lerp(1, 0.60, m), lerp(1.06, 0.90, warm) * lerp(1, 0.50, m)).multiplyScalar(k); _c.toArray(a, v * 3);
  }
  f.setAttribute('color', new THREE.BufferAttribute(a, 3)); return f;
}
function isFoot(p: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, v: number) { const t = v - v % 3, y = p.getY(v); return y < Math.max(p.getY(t), p.getY(t + 1), p.getY(t + 2)) - 0.02; }
function shave(p: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, d: THREE.Vector3, at: number) { for (let v = 0; v < p.count; v++) { const e = _p.fromBufferAttribute(p, v).dot(d) - at; if (e > 0) { _p.addScaledVector(d, -e); p.setXYZ(v, _p.x, _p.y, _p.z); } } }

/** All pebbles as one geometry in world space, 20 triangles each. */
export function pebbleMesh(list: readonly Pebble[]): THREE.BufferGeometry | null {
  if (!list.length) return null; const unit = new THREE.OctahedronGeometry(1, 0), n = unit.attributes.position.count, src = unit.attributes.position, pos = new Float32Array(list.length * n * 3), col = new Float32Array(list.length * n * 3);
  list.forEach((o, i) => { _m.compose(_a.set(o.x, o.y, o.z), _q.setFromEuler(o.turn), o.size); for (let v = 0; v < n; v++) { const k = (i * n + v) * 3; _p.fromBufferAttribute(src, v).applyMatrix4(_m); pos[k] = _p.x; pos[k + 1] = _p.y; pos[k + 2] = _p.z; o.tone.toArray(col, k); } });
  unit.dispose(); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals(); return g;
}
