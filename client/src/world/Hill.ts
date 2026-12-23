// Gallows Hill: what stands where, worked out once per map from the server's boxes and trees, and the walls that no other map
// has: bell tower, farmhouse kitchens, crypts, the beam between two dead trees. Kit.ts builds them into its one draw call,
// Endless.ts puts the things in and lets the nights go by, Forest.ts leaves the graves open.
// Nobody walks through anything here: what looks solid fills a collider or stands within a hand's breadth of one.
import * as THREE from 'three';
import { SQUAD_ORDER, CHARACTERS } from '../../../shared/characters';
import design from '../../../shared/game_design.json';
import type { SolidInit, TreeInit } from '../../../shared/protocol';
import { bumps, type Look, type Mold, type RGB } from './Mold';
import { inner, inRoom, yawOf, zoneOf, type HouseAt, type Places } from './Places';
import { heightAt, HILL, isHill, outside, rng, type WorldShape } from './terrain';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), _q = new THREE.Quaternion(), _e = new THREE.Euler(), ONE = V(1, 1, 1);
const at = (x: number, y: number, z: number, yaw = 0, pitch = 0, roll = 0) => new THREE.Matrix4().compose(V(x, y, z), _q.setFromEuler(_e.set(pitch, yaw, roll, 'YXZ')), ONE), { lerp, clamp } = THREE.MathUtils;
const same = (s: SolidInit, h: readonly number[]) => s.shape === 'box' && h.every((v, i) => Math.abs(v - s.half[i]) < 2e-3);
export const isStone = (s: SolidInit) => same(s, [0.34, 0.5, 0.1]), isTower = (s: SolidInit) => same(s, [1.1, 3.2, 1.1]);
/** Floor of the crypts, where their covered part begins and ends, the gate in it (metres from the axis of the map, outward from the mouth), and x of both. */
export const CRYPT = { floor: HILL.foot - 3, front: -2, gate: 1.5, back: 16.7, x: 76.5, half: 1.7, roof: HILL.foot - 0.4 } as const;
/** Where the bell hangs. */
export const BELL_UP = 8.42;

/** A hole in the ground, square to the grid. `late` = it opens by itself, some night. `cells` = squares of the terrain it cuts into. */
export interface Pit { x0: number; x1: number; z0: number; z1: number; late: boolean; cells: [ix0: number, ix1: number, iz0: number, iz1: number] }
export interface Grave { x: number; y: number; z: number; yaw: number; look: 0 | 1 | 2 | 3; /** Slot of the character whose name is on it, or -1. */ slot: number; pit: Pit | null; mound: boolean }
/** An opening in the wall of a crypt: 0 = open for years, 1 = its plate falls once nothing keeps the dead in, 2 = shut for good. */
export interface Niche { a: number; row: 0 | 1; state: 0 | 1 | 2; p: THREE.Vector3; yaw: number }
export interface Post { x: number; y: number; z: number; yaw: number; kind: 0 | 1 | 2; /** Nights it stands there. */ on: (night: number) => boolean }
export interface Plan { graves: Grave[]; pits: Pit[]; niches: Map<SolidInit, Niche[]>; gallows: { a: TreeInit; b: TreeInit; from: THREE.Vector3; to: THREE.Vector3 } | null; posts: Post[]; /** Boot prints, and later bare ones: both stop. */ trails: [from: THREE.Vector3, to: THREE.Vector3][] }
const NOTHING: Plan = { graves: [], pits: [], niches: new Map(), gallows: null, posts: [], trails: [] };
let last: { w: WorldShape; p: Plan } | null = null;

export function hillOf(w: WorldShape): Plan {
  if (!isHill(w)) return NOTHING; if (last?.w === w) return last.p; const r = rng((w.seed ?? 7) ^ 0x6a11), p: Plan = { graves: [], pits: [], niches: new Map(), gallows: null, posts: [], trails: [] }; last = { w, p };
  // Graves. Those that lie open keep one square of the terrain between them, so every hole has its own patch of ground.
  const n = w.grid_res - 1, cell = (v: number) => Math.floor((v / w.map_size + 0.5) * n), order = w.solids.filter(isStone).map(s => ({ s, k: r() })).sort((a, b) => a.k - b.k), scrap = [[-36, -27], [-26, -16]]; let slot = 0;
  for (const { s } of order) {
    const [x, , z] = s.p, g: Grave = { x, y: s.p[1] - s.half[1], z, yaw: yawOf(s), look: (1 + Math.floor(r() * 3)) as 1 | 2 | 3, slot: -1, pit: null, mound: r() < 0.72 }; p.graves.push(g); if (p.pits.length >= 9) continue;
    const o: Pit = { x0: x - 0.40, x1: x + 0.40, z0: z + 0.44, z1: z + 2.24, late: p.pits.length >= 4, cells: [0, 0, 0, 0] }; o.cells = [cell(o.x0), cell(o.x1), cell(o.z0), cell(o.z1)]; const [a, b, c, d] = o.cells;
    if (p.pits.some(({ cells: q }) => a <= q[1] && b >= q[0] && c <= q[3] && d >= q[2]) || scrap.some(([sx, sz]) => sx > o.x0 - 0.7 && sx < o.x1 + 0.7 && sz > o.z0 - 0.7 && sz < o.z1 + 0.7) || w.solids.some(q => q !== s && isStone(q) && q.p[0] > o.x0 - 0.5 && q.p[0] < o.x1 + 0.5 && q.p[2] > o.z0 && q.p[2] < o.z1 + 0.25)) continue;
    g.pit = o; g.mound = o.late; p.pits.push(o); if (slot < SQUAD_ORDER.length && p.pits.length !== 4) { g.slot = slot++; g.look = 0; }
  }
  // The dead trees that gave the hill its name: two trunks a beam apart, just before the land falls, behind the graves.
  const [gx, gz] = design.maps.endless.zones.graveyard, gl = Math.hypot(gx, gz), tx = gx / gl * 46, tz = gz / gl * 46, near = w.trees.filter(t => { const d = Math.hypot(t.p[0], t.p[2]); return d > 40 && d < 50.5 && t.h > 6.6 && !w.perches.some(o => Math.hypot(o[0] - t.p[0], o[2] - t.p[2]) < 2); }); let best = Infinity;
  near.forEach((a, i) => { for (const b of near.slice(i + 1)) {
    const dx = b.p[0] - a.p[0], dz = b.p[2] - a.p[2], d = Math.hypot(dx, dz); if (d < 2.8 || d > 5.6 || Math.abs(a.p[1] - b.p[1]) > 0.8) continue; const mx = (a.p[0] + b.p[0]) / 2, mz = (a.p[2] + b.p[2]) / 2, score = Math.hypot(mx - tx, mz - tz) + Math.abs(d - 4.4) * 3; if (score >= best) continue;
    const off = (o: { p: readonly number[] }) => { const t = clamp(((o.p[0] - a.p[0]) * dx + (o.p[2] - a.p[2]) * dz) / (d * d), 0, 1); return Math.hypot(o.p[0] - a.p[0] - dx * t, o.p[2] - a.p[2] - dz * t); }; if (w.trees.some(t => t !== a && t !== b && off(t) < 1.5) || w.rocks.some(o => off(o) < o.half[0] + 0.3)) continue;
    const y = Math.max(a.p[1], b.p[1], heightAt(w, mx, mz)) + 4.72; best = score; p.gallows = { a, b, from: V(a.p[0] - dx / d * 0.55, y + 0.05, a.p[2] - dz / d * 0.55), to: V(b.p[0] + dx / d * 0.75, y - 0.04, b.p[2] + dz / d * 0.75) };
  } });
  // Fence posts at the edge of the light, each close beside a trunk, where nobody can walk through it. Not all of them stand there every night.
  const ring = w.trees.map(t => ({ t, d: Math.hypot(t.p[0], t.p[2]), k: r() })).filter(o => o.d > 19 && o.d < 37 && !w.perches.some(q => Math.hypot(q[0] - o.t.p[0], q[2] - o.t.p[2]) < 2)).sort((a, b) => a.k - b.k);
  for (const { t, d } of ring) {
    if (p.posts.length >= 20) break; const e = (t.r + 0.13) * (r() < 0.5 ? -1 : 1), x = t.p[0] - (t.p[0] * 0.08 - t.p[2] * e) / d, z = t.p[2] - (t.p[2] * 0.08 + t.p[0] * e) / d; if (p.posts.some(o => Math.hypot(o.x - x, o.z - z) < 5)) continue;
    const i = p.posts.length, kind = ([0, 1, 0, 2] as const)[i % 4]; p.posts.push({ x, y: heightAt(w, x, z), z, yaw: Math.atan2(-x, -z) + (r() - 0.5) * 0.3, kind, on: q => i < 4 + q && (i * 7 + q * 5) % 9 < 5 });
  }
  if (p.gallows) { const to = p.gallows.from.clone().lerp(p.gallows.to, 0.5), d = Math.hypot(to.x, to.z); p.trails.push([V(-9.5, 0, -8.5), V(to.x * (1 - 5.5 / d), 0, to.z * (1 - 5.5 / d))]); }
  const riser = p.graves.find(g => g.pit?.late); if (riser) p.trails.push([V(riser.x + 0.1, 0, riser.z + 2.5), V(-7.6, 0, -4.4)]);
  // Openings in the long walls of the crypts, two rows of them.
  for (const s of w.solids) {
    if (s.half[0] !== 0.15 || s.p[1] + s.half[1] > HILL.foot - 0.1 || zoneOf(w, s.p[0], s.p[2])?.kind !== 'crypt') continue;
    const yaw = yawOf(s), side = inner(w, s), nx = Math.cos(yaw) * side, nz = -Math.sin(yaw) * side, list: Niche[] = [], out = Math.sign(s.p[0]);
    for (let a = -s.half[2] + 0.55; a < s.half[2] - 0.5; a += 1.08) { // `a` runs along the wall as Kit.ts counts it, to the right of whoever faces it
      const x = s.p[0] + nx * 0.15 + nz * a, z = s.p[2] + nz * 0.15 - nx * a, u = z * out; if (u < CRYPT.gate + 1.1 || u > CRYPT.back - 0.75) continue; const candle = Math.abs(u - 10.72) < 0.6;
      for (const row of [0, 1] as const) { const k = r(); list.push({ a, row, state: candle ? 0 : k < 0.36 ? 0 : k < 0.78 ? 1 : 2, p: V(x, CRYPT.floor + (row ? 1.22 : 0.36), z), yaw: Math.atan2(nx, nz) }); }
    }
    if (list.length) p.niches.set(s, list);
  }
  return p;
}
export const pitAt = (w: WorldShape, x: number, z: number, room = 0) => hillOf(w).pits.some(o => x > o.x0 - room && x < o.x1 + room && z > o.z0 - room && z < o.z1 + room);

// ---------- letters ----------
/** Strokes on a grid of 4 by 6: pairs of x and y, a space lifts the chisel. */
const FONT: Record<string, string> = { A: '002640 1232', B: '00063645443303 3342413000', C: '4536160501103041', D: '00062645412000', E: '46060040 0333', F: '460600 0333', G: '45361605011030414323', H: '0006 4046 0343', I: '2026', K: '0006 4602 1340', L: '060040', M: '0006234640', N: '00064046', O: '103041453616050110', P: '00063645443303', R: '00063645443303 2340', S: '453616050413334241301001', T: '0646 2620', U: '060110304146', V: '062046', W: '0610243046', Y: '062346 2320', '0': '103041453616050110', '1': '152620', '5': '4606033342413000', '7': '064610', '8': '130405163645443313020110304142 4233', '9': '43130405163645413010', '-': '1333' };
/** Cut or painted: `width` metres wide around the middle of place(0, 0), as high as the letters ask for up to `tall`. */
export function letters(m: Mold, text: string, width: number, tall: number, place: (x: number, y: number) => THREE.Vector3, n: THREE.Vector3, k: Look, bold = 0.11): void {
  const step = 5.4, all = text.length * step - 1.4, u = Math.min(width / all, tall / 6), t = u * 6 * bold;
  [...text.toUpperCase()].forEach((c, i) => { for (const line of (FONT[c] ?? '').split(' ')) for (let j = 0; j + 3 < line.length; j += 2) { const g = (o: number) => place((i * step + +line[j + o] - all / 2) * u, (+line[j + o + 1] - 3) * u); m.beam(g(0), g(2), t, 0.004, n, k); } });
}
export const nameOf = (slot: number) => CHARACTERS[SQUAD_ORDER[slot]].displayName;

// ---------- walls ----------
const times = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k], wood = (r: number, g: number, b: number, lie = false): Look => ({ layer: 'timber', tint: [r, g, b], lie });
const STONE: Look = { layer: 'masonry', tint: [0.72, 0.72, 0.66] }, TRIM: Look = { layer: 'concrete', tint: [0.72, 0.72, 0.64] }, OLD: Look = { layer: 'masonry', tint: [0.52, 0.50, 0.45], gloss: 0.25 }, PIT: Look = { layer: 'ground', tint: [0.34, 0.26, 0.20], gloss: 0.2 }, BLACK: Look = { layer: 'metal', tint: [0.010, 0.010, 0.011] }, IRON: Look = { layer: 'metal', tint: [0.15, 0.11, 0.09] }, OAK = wood(0.30, 0.25, 0.21), DEAD: Look = { layer: 'bark', tint: [0.62, 0.62, 0.64] };
type Keep = (m: Mold, room?: number, sealed?: boolean) => void;

/** Everything of the hill that is a wall and no house. */
export function hill(w: WorldShape, P: Places, r: () => number, fresh: () => Mold, keep: Keep): void {
  const plan = hillOf(w); for (const s of w.solids) if (isTower(s)) { const m = fresh(); tower(m, s); keep(m); }
  for (const o of P.ways) if (o.kind === 'crypt') { const m = fresh(); mouth(m, Math.sign(o.room.p[0]) as 1 | -1); keep(m); const g = fresh(); gateway(g, Math.sign(o.room.p[0]) as 1 | -1); keep(g, w.indoors.indexOf(o.room)); }
  if (plan.gallows) { const m = fresh(); beamOf(m, w, plan.gallows, r); keep(m); }
  if (plan.pits.length) { const m = fresh(); for (const o of plan.pits) pit(m, w, o, r); keep(m); }
}

/** Four walls of blocks that fill the collider, and above it, higher than anybody climbs, an open chamber for the bell under a roof that has begun to lean. */
function tower(m: Mold, s: SolidInit) {
  const [x, , z] = s.p, y0 = s.p[1] - s.half[1], top = y0 + s.half[1] * 2, H = s.half[0], box = (px: number, y: number, pz: number, hx: number, hy: number, hz: number, k: Look, skip = '', cut = 9) => m.box(at(x + px, y, z + pz), hx, hy, hz, k, { skip, cut });
  box(0, (y0 + top) / 2, 0, H, (top - y0) / 2, H, STONE, 'yY', 0.5); box(0, y0 + 0.22, 0, H + 0.06, 0.26, H + 0.06, STONE, 'y', 0.6); for (const a of [-1, 1]) for (const b of [-1, 1]) for (let k = 0; k < 12; k++) { const q = k % 2 ? 0.17 : 0.25; box(a * (H - q + 0.03), y0 + 0.74 + k * 0.48, b * (H - 0.42 + q + 0.03), q, 0.235, 0.42 - q, { ...TRIM, tint: times(TRIM.tint, 0.8 + 0.15 * (k * 7 % 3)) }); }
  box(0, y0 + 3.35, 0, H + 0.05, 0.07, H + 0.05, TRIM, '', 0.6); box(0, top + 0.02, 0, H + 0.16, 0.13, H + 0.16, TRIM, '', 0.6);
  // A door nailed shut on the side of the fire, and slits nobody looks out of.
  const f = (a: number, y: number, d: number) => V(x + a, y0 + y, z + H + d), e = (a: number, y: number, d: number) => V(x + H + d, y0 + y, z - a); for (let i = 0; i < 5; i++) m.beam(f(-0.40 + i * 0.2, 0.12, 0.03), f(-0.40 + i * 0.2, 2.02 - 0.02 * (i % 2), 0.03), 0.19, 0.05, V(0, 0, 1), OAK, i * 1.7);
  for (const a of [-0.62, 0.62]) m.beam(f(a, 0, 0.03), f(a, 2.2, 0.03), 0.22, 0.10, V(0, 0, 1), TRIM); m.beam(f(-0.78, 2.28, 0.03), f(0.78, 2.28, 0.03), 0.28, 0.12, V(0, 0, 1), TRIM); m.beam(f(-0.72, 0.62, 0.09), f(0.70, 1.02, 0.09), 0.17, 0.035, V(0, 0, 1), wood(0.5, 0.42, 0.34), 3); m.beam(f(-0.70, 1.62, 0.10), f(0.72, 1.34, 0.10), 0.17, 0.035, V(0, 0, 1), wood(0.46, 0.38, 0.31), 7);
  for (const g of [f, e]) { const n = g === f ? V(0, 0, 1) : V(1, 0, 0); for (const y of [4.1, 5.3]) { m.quad(g(-0.10, y, 0.012), g(0.10, y, 0.012), g(0.10, y + 0.8, 0.012), g(-0.10, y + 0.8, 0.012), BLACK); for (const a of [-0.16, 0.16]) m.beam(g(a, y - 0.06, 0.02), g(a, y + 0.86, 0.02), 0.12, 0.06, n, TRIM); m.beam(g(-0.24, y - 0.1, 0.03), g(0.24, y - 0.1, 0.03), 0.09, 0.10, n, TRIM); } }
  const lo = top + 0.14, hi = lo + 2.25, R = H - 0.17; for (const a of [-1, 1]) for (const b of [-1, 1]) m.beam(V(x + a * R, lo, z + b * R), V(x + a * R, hi, z + b * R), 0.36, 0.36, V(1, 0, 0), STONE);
  for (let i = 0; i < 4; i++) { const g = (a: number, y: number, d: number) => { const q = R + 0.16 - d; return i === 0 ? V(x + a, y, z + q) : i === 1 ? V(x + q, y, z - a) : i === 2 ? V(x - a, y, z - q) : V(x - q, y, z + a); }, n = g(0, 0, 0).sub(g(0, 0, 1)); m.beam(g(-R, lo + 0.42, 0.14), g(R, lo + 0.42, 0.14), 0.12, 0.10, n, OAK, i); for (const d of [-1, 1]) for (const back of [0.01, 0.30]) m.tri(g(d * (R - 0.17), hi - 0.75, back), g(0, hi, back), g(d * (R - 0.17), hi, back), TRIM); }
  box(0, hi + 0.05, 0, H + 0.10, 0.07, H + 0.10, OAK); const c = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([a, b]) => V(x + a * (H + 0.34), hi - 0.02, z + b * (H + 0.34))), tip = V(x + 0.22, hi + 3.1, z - 0.14);
  for (let i = 0; i < 4; i++) { const a = c[i], b = c[(i + 1) % 4], g = (u: number, v: number) => { const q = a.clone().lerp(b, u); q.lerp(tip, v * 0.985); q.y -= 0.42 * Math.sin(Math.PI * v) * (0.75 + 0.25 * bumps(u * 3 + i * 5, v * 4, 2)); return q; }; m.sheet(5, 7, (u, v, p) => p.copy(g(u, v)), (u, v) => ({ layer: 'slate', tint: times([0.62, 0.66, 0.72], bumps(u * 9 + i * 7, v * 9, 4) > 0.42 ? 0.18 : 0.8 + 0.3 * bumps(u * 5, v * 5, i)) }), [2.9, 3.4]); }
  m.beam(tip.clone().setY(tip.y - 0.25), V(tip.x + 0.14, tip.y + 1.15, tip.z), 0.06, 0.06, V(1, 0, 0), IRON); m.beam(V(tip.x - 0.24, tip.y + 0.72, tip.z), V(tip.x + 0.42, tip.y + 0.80, tip.z), 0.06, 0.06, UP, IRON);
}

/** The front of a crypt: a low arch between the walls of the ramp and a gable of dressed stone against the mound. */
function mouth(m: Mold, s: 1 | -1) {
  const { half, front, roof, floor, x } = CRYPT, n = V(0, 0, -s), A = (a: number, y: number, d: number) => V(x * s - a * s, y, (front - d) * s), step = floor + 0.70, arch = (a: number) => roof - 0.33 + 0.36 * Math.sqrt(Math.max(0, 1 - (a / 1.76) ** 2)), W = 2.34, top = (a: number) => -3.92 + 0.92 * (1 - Math.abs(a) / W), N = 16, D = 0.27;
  for (const e of [-1, 1]) { m.beam(A(e * (half - 0.11), step - 0.4, 0.13), A(e * (half - 0.11), arch(half - 0.11) + 0.05, 0.13), 0.24, 0.30, n, TRIM, e); m.beam(A(e * (half - 0.13), arch(half) - 0.02, 0.14), A(e * (half - 0.13), arch(half) + 0.12, 0.14), 0.32, 0.36, n, TRIM); }
  m.sheet(N, 4, (u, v, p) => { const a = (u * 2 - 1) * W; p.copy(A(a, lerp(Math.abs(a) < half ? arch(a) : HILL.foot - 0.1, top(a), v), D)); }, STONE);
  for (let i = 0; i < 13; i++) { const a = ((i + 0.5) / 13 * 2 - 1) * (half - 0.02), dy = -0.36 * a / 1.76 ** 2 / Math.sqrt(Math.max(0.05, 1 - (a / 1.76) ** 2)) * 0.36, tall = i === 6 ? 0.44 : 0.30; m.beam(A(a, arch(a) - 0.02, 0.19), A(a - dy * tall, arch(a) + tall, 0.19), 0.245, 0.28, n, { ...TRIM, tint: times(TRIM.tint, 0.78 + 0.2 * (i * 5 % 3) / 2) }, i); }
  for (const e of [-1, 1]) { m.beam(A(e * (W + 0.10), top(W) - 0.06, 0.16), A(0, top(0) + 0.02, 0.16), 0.17, 0.42, n, TRIM, e); m.beam(A(e * (W - 0.07), HILL.foot - 0.1, 0.16), A(e * (W - 0.07), top(W), 0.16), 0.22, 0.36, n, TRIM); }
  const up = top(0); m.beam(A(0, up, 0.16), A(0.03, up + 1.02, 0.16), 0.15, 0.13, n, TRIM); m.beam(A(-0.30, up + 0.66, 0.16), A(0.34, up + 0.70, 0.16), 0.15, 0.125, n, TRIM);
  m.beam(A(-1.5, -4.46, D), A(1.5, -4.46, D), 0.34, 0.05, n, TRIM); letters(m, 'SHUT BEFORE DUSK', 2.7, 0.19, (a, y) => A(a, -4.46 + y, D + 0.027), n, BLACK, 0.13);
}
/** Rebates the portcullis runs in. */
function gateway(m: Mold, s: 1 | -1) {
  const { half, gate, roof, floor, x } = CRYPT, A = (a: number, y: number, z: number) => V(x * s + a, y, (gate + z) * s); for (const z of [-0.21, 0.21]) { for (const e of [-1, 1]) m.beam(A(e * (half - 0.10), floor - 0.1, z), A(e * (half - 0.10), roof, z), 0.24, 0.20, V(0, 0, 1), TRIM, z * 9); m.beam(A(-half, roof - 0.07, z), A(half, roof - 0.07, z), 0.20, 0.20, UP, TRIM); }
}
/** One wall of a crypt with the openings of `list` cut out of it. `into` takes what lies behind the face. P(along, y, off the face). */
export function vault(m: Mold, into: Mold, s: SolidInit, list: readonly Niche[], P: (a: number, y: number, d: number) => THREE.Vector3, n: THREE.Vector3, r: () => number): void {
  const y0 = s.p[1] - s.half[1], y1 = s.p[1] + s.half[1], f = CRYPT.floor, len = s.half[2], W = 0.37, rows = [[f + 0.36, f + 0.92], [f + 1.22, f + 1.78]], bays = [...new Set(list.map(o => o.a))].sort((a, b) => a - b), D = 0.58;
  const face = (a0: number, a1: number, b0: number, b1: number) => { if (a1 - a0 > 0.01 && b1 - b0 > 0.01) m.sheet(Math.ceil((a1 - a0) / 0.55), Math.ceil((b1 - b0) / 0.55), (u, v, p) => p.copy(P(lerp(a0, a1, u), lerp(b0, b1, v), 0)), OLD); };
  let from = -len; for (const a of bays) { face(from, a - W, y0, y1); face(a - W, a + W, y0, rows[0][0]); face(a - W, a + W, rows[0][1], rows[1][0]); face(a - W, a + W, rows[1][1], y1); from = a + W; } face(from, len, y0, y1);
  for (const o of list) {
    const [lo, hi] = rows[o.row], q = (a: number, y: number, d: number) => P(o.a + a, y, d), k: Look = { ...OLD, tint: times(OLD.tint, 0.55) };
    into.quad(q(-W, lo, -D), q(W, lo, -D), q(W, hi, -D), q(-W, hi, -D), k); into.quad(q(-W, lo, 0), q(W, lo, 0), q(W, lo, -D), q(-W, lo, -D), k); into.quad(q(-W, hi, -D), q(W, hi, -D), q(W, hi, 0), q(-W, hi, 0), k); into.quad(q(-W, lo, 0), q(-W, lo, -D), q(-W, hi, -D), q(-W, hi, 0), k); into.quad(q(W, lo, -D), q(W, lo, 0), q(W, hi, 0), q(W, hi, -D), k);
    if (o.state === 2 || (o.state === 0 && r() < 0.42)) continue; // shut for good, or empty
    const back = o.state === 1 ? -0.20 : -0.07, e = 0.27, h = 0.36, t = wood(0.34, 0.25, 0.19), skew = (r() - 0.5) * 0.07, box = (a: number, y: number, d0: number, d1: number, wide: number, tall: number, l: Look) => into.beam(q(a + skew, y, d0), q(a + skew * 0.4, y, d1), wide, tall, UP, l, r() * 5);
    box(-e, lo + h / 2, -D, back, 0.03, h, t); box(e, lo + h / 2, -D, back, 0.03, h, t); box(0, lo + 0.02, -D, back, e * 2, 0.03, t); into.quad(q(-e, lo, -0.42), q(e, lo, -0.42), q(e, lo + h, -0.42), q(-e, lo + h, -0.42), BLACK);
    if (o.state === 0) { into.beam(q(skew, lo + 0.01, back), q(skew, lo + h, back), e * 2, 0.026, n, t, r() * 9); box(0, lo + h + 0.02, -D, back + 0.025, e * 2 + 0.07, 0.035, OAK); into.beam(q(skew, lo + 0.07, back + 0.02), q(skew, lo + 0.30, back + 0.02), 0.028, 0.012, n, IRON); into.beam(q(skew - 0.07, lo + 0.22, back + 0.02), q(skew + 0.07, lo + 0.22, back + 0.02), 0.028, 0.012, n, IRON); }
    else into.beam(q(0.12, lo + 0.04, back + 0.05), q(-0.05, lo + h + 0.05, back - 0.05), 0.15, 0.02, n, t, 4); // one board is still where the end was
  }
  for (const y of [f + 0.325, f + 1.185]) m.beam(P(-len, y, 0.025), P(len, y, 0.025), 0.07, 0.06, n, TRIM); for (let i = 0; i <= bays.length; i += 3) { const a = i < bays.length ? bays[i] - 0.54 : bays[bays.length - 1] + 0.54; m.beam(P(a, y0, 0.05), P(a, y1, 0.05), 0.22, 0.10, n, TRIM, i); }
}
/** The walls of the ramp, and the far end of the chamber with a niche somebody stands in. */
export function dead(m: Mold, s: SolidInit, end: boolean, P: (a: number, y: number, d: number) => THREE.Vector3, pose: THREE.Matrix4, n: THREE.Vector3, r: () => number): void {
  const y1 = s.p[1] + s.half[1], len = end ? s.half[0] : s.half[2], f = CRYPT.floor; m.box(pose, ...(s.half as [number, number, number]), OLD, { cut: 0.6 });
  if (!end) { m.beam(P(-len, y1 + 0.02, -0.15), P(len, y1 + 0.02, -0.15), 0.42, 0.11, UP, TRIM); for (let a = -len + 0.4; a < len; a += 0.5 + r() * 0.9) { const l = 0.3 + r() * 0.9, q = P(a, y1 - 0.02, 0.03); m.beam(q, P(a + (r() - 0.5) * 0.3, y1 - l, 0.02 + r() * 0.05), 0.018, 0.014, n, { layer: 'bark', tint: [0.30, 0.24, 0.19] }); } return; } // roots
  let p: THREE.Vector3 | null = null; m.quad(P(-0.52, f, 0.008), P(0.52, f, 0.008), P(0.52, f + 1.95, 0.008), P(-0.52, f + 1.95, 0.008), BLACK); for (let i = 0; i <= 8; i++) { const a = Math.PI * (1 - i / 8), q = P(Math.cos(a) * 0.60, f + 1.75 + Math.sin(a) * 0.52, 0.10); if (p) m.beam(p, q, 0.20, 0.22, n, { ...TRIM, tint: times(TRIM.tint, i % 2 ? 1 : 0.8) }, i); p = q; }
  for (const e of [-1, 1]) m.beam(P(e * 0.60, f, 0.10), P(e * 0.60, f + 1.78, 0.10), 0.20, 0.22, n, TRIM, e);
}

/** A squared oak from trunk to trunk, braced, higher than anybody jumps, and the board that says where you are. */
function beamOf(m: Mold, w: WorldShape, g: NonNullable<Plan['gallows']>, r: () => number) {
  const d = g.to.clone().sub(g.from).setY(0).normalize(), n = V(d.z, 0, -d.x); m.beam(g.from, g.to, 0.24, 0.27, UP, DEAD, 2); m.beam(g.from.clone().addScaledVector(d, 0.2).setY(g.from.y + 0.17), g.to.clone().addScaledVector(d, -0.3).setY(g.to.y + 0.16), 0.17, 0.07, UP, OAK, 5);
  for (const [t, e] of [[g.a, 1], [g.b, -1]] as const) { const o = V(t.p[0], g.from.y - 1.05, t.p[2]); m.beam(o, o.clone().addScaledVector(d, e * 1.05).setY(g.from.y - 0.08), 0.14, 0.16, n, DEAD, e); for (let k = 0; k < 3; k++) { const y = g.from.y - 0.10 + k * 0.09, R = t.r + 0.03; for (let i = 0; i < 6; i++) { const q = (a: number) => V(t.p[0] + Math.cos(a) * R, y, t.p[2] + Math.sin(a) * R); m.beam(q(i / 6 * 6.283), q((i + 1) / 6 * 6.283), 0.05, 0.05, UP, { layer: 'canvas', tint: [0.42, 0.33, 0.20] }); } } }
  for (const f of [0.30, 0.52, 0.76]) { const q = g.from.clone().lerp(g.to, f); for (const e of [-0.03, 0.03]) { const o = q.clone().addScaledVector(d, e); for (const [a, b] of [[-1, 1], [1, -1]]) m.beam(o.clone().addScaledVector(n, a * 0.13).setY(q.y - 0.15 * (a > 0 ? 1 : 1)), o.clone().addScaledVector(n, a * 0.13).setY(q.y + 0.16), 0.03, 0.02, n.clone().multiplyScalar(b), { layer: 'canvas', tint: [0.46, 0.37, 0.23] }); } }
  const t = g.a, l = Math.hypot(t.p[0], t.p[2]), f = V(-t.p[0] / l, 0, -t.p[2] / l), side = V(f.z, 0, -f.x), y = heightAt(w, t.p[0], t.p[2]) + 2.52, B = (a: number, u: number, o: number) => V(t.p[0], y, t.p[2]).addScaledVector(f, t.r * 0.86 + 0.03 + o).addScaledVector(side, a * 0.997 - u * 0.075).setY(y + u + a * 0.075);
  for (const [u, a0, a1] of [[0.13, -0.82, 0.78], [-0.13, -0.76, 0.86]]) m.beam(B(a0, u, 0), B(a1, u, 0), 0.235, 0.03, f, wood(0.62, 0.54, 0.44), r() * 9); letters(m, 'GALLOWS HILL', 1.36, 0.17, (a, u) => B(a, u + 0.13, 0.019), f, BLACK, 0.15); letters(m, 'DUG 5', 0.60, 0.15, (a, u) => B(a, u - 0.13, 0.019), f, { layer: 'canvas', tint: [0.24, 0.02, 0.018] }, 0.17);
}

/** Four walls of earth below the turf. The terrain covers the ones that are still shut. */
function pit(m: Mold, w: WorldShape, o: Pit, r: () => number) {
  const Y = (x: number, z: number) => heightAt(w, x, z), D = 1.25, c = [[o.x0, o.z1], [o.x1, o.z1], [o.x1, o.z0], [o.x0, o.z0]], low = Math.min(...c.map(([x, z]) => Y(x, z))) - D;
  c.forEach(([ax, az], i) => { const [bx, bz] = c[(i + 1) % 4]; m.sheet(Math.round(Math.hypot(bx - ax, bz - az) / 0.3), 4, (u, v, p) => { const x = lerp(ax, bx, u), z = lerp(az, bz, u), q = 0.07 * (1 - v) * (1 + bumps(x * 4, v * 5, z * 4)); p.set(lerp(x, (o.x0 + o.x1) / 2, q), lerp(low, Y(x, z), v), lerp(z, (o.z0 + o.z1) / 2, q * 0.5)); }, (_u, v) => ({ ...PIT, tint: times(PIT.tint, 0.25 + 1.1 * v * v) })); });
  m.sheet(2, 4, (u, v, p) => p.set(lerp(o.x0, o.x1, u), low + 0.02, lerp(o.z1, o.z0, v)), { ...PIT, tint: times(PIT.tint, 0.25), gloss: 0.9 });
  if (!o.late) for (const [z, a] of [[0.55, 0.10], [1.05, -0.07]]) { const L = 0.68, x = (o.x0 + o.x1) / 2, q = (e: number) => { const px = x + e * L, pz = o.z0 + z + e * a; return V(px, Y(px, pz) + 0.022, pz); }; m.beam(q(-1), q(1), 0.21, 0.032, UP, wood(0.50, 0.42, 0.34), r() * 9); } // something to step on
}

// ---------- farmhouses ----------
/** The raised floor of a farmhouse and the steps up to it: solids of the server, dressed in boards. */
export function raised(m: Mold, s: SolidInit, pose: THREE.Matrix4): void {
  const [x, y, z] = s.half, step = z < 0.3, top: Look = wood(0.60, 0.50, 0.40, true), front: Look = wood(0.36, 0.29, 0.24, step);
  m.box(pose, x, y, z, f => f === 'Y' ? top : front, { cut: 0.6 }); const L = (px: number, py: number, pz: number) => V(px, py, pz).applyMatrix4(pose); m.beam(L(-x, y - 0.02, z + 0.012), L(x, y - 0.02, z + 0.012), 0.05, 0.05, UP, wood(0.70, 0.60, 0.48), y * 9);
  if (!step) for (let a = -x + 0.55; a < x; a += 1.1) m.beam(L(a, -y, z + 0.01), L(a, y - 0.05, z + 0.01), 0.11, 0.04, V(0, 0, 1).transformDirection(pose), OAK, a);
}
/** Boards, mattresses, rags at the windows. One of the two has a kitchen along the raised floor. */
export function farmRoom(m: Mold, w: WorldShape, h: HouseAt, r: () => number): void {
  const [hx, , hz] = h.room.half, g = h.ground, R = (x: number, y: number, z: number) => inRoom(h.room, x, z, g + y), n = (x: number, z: number) => R(x, 0, z).sub(R(0, 0, 0)).normalize(), deck = -1.3;
  m.sheet(7, 6, (u, v, p) => p.copy(R(-hx + u * hx * 2, 0.02, hz + v * (deck - hz))), { ...wood(0.46, 0.38, 0.31, true), gloss: 0.1 });
  for (const [x, z, a] of [[-2.4, -2.9, 0.06], [-0.9, -3.0, -0.10], [0.7, -2.85, 0.03]]) { const p = R(x, 1.36 + 0.075, z), q = at(p.x, p.y, p.z, h.room.yaw + a); m.box(q, 0.42, 0.075, 0.92, { layer: 'canvas', tint: [0.56, 0.53, 0.44] }, { cut: 0.5 }); m.box(q.clone().multiply(at(0.02, 0.10, -0.66)), 0.28, 0.05, 0.17, { layer: 'canvas', tint: [0.64, 0.62, 0.54] }); const k = r(); m.sheet(5, 5, (u, v, o) => o.set((u - 0.5) * (0.55 + 0.15 * Math.sin(v * 9)), 0.078, (0.5 - v) * (0.7 + 0.5 * k) + 0.05).applyMatrix4(q), { layer: 'canvas', tint: [0.12, 0.022, 0.018], gloss: 0.3 }); }
  for (const b of w.breakables) if (b.kind === 'window' && outside(h.room, b.p[0], b.p[2]) < 0.4) {
    const c = R(0, 0, 0), side = V(Math.cos(b.yaw), 0, -Math.sin(b.yaw)), into = V(Math.sin(b.yaw), 0, Math.cos(b.yaw)); if (into.dot(V(c.x - b.p[0], 0, c.z - b.p[2])) < 0) into.negate(); const Q = (a: number, y: number, d: number) => V(b.p[0], b.p[1] + y, b.p[2]).addScaledVector(side, a).addScaledVector(into, 0.13 + d), H = b.half[1] * 2, X = b.half[0];
    m.beam(Q(-X - 0.25, H + 0.14, 0.05), Q(X + 0.25, H + 0.14, 0.05), 0.025, 0.025, UP, IRON); for (const e of [-1, 1]) { const long = 0.9 + r() * 0.5, torn = r() * 9; m.sheet(6, 6, (u, v, p) => { const down = H * long * (1 - v) * (0.86 + 0.14 * Math.sin(u * 13 + torn)); p.copy(Q(e * (X + 0.20 - u * (0.30 + 0.10 * v)), H + 0.13 - down, 0.05 + 0.025 * Math.sin(u * 17 + torn))); }, { layer: 'canvas', tint: [0.40, 0.36, 0.29] }); }
  }
  if (h.room.p[2] < 0) return; // the other house has only beds
  const top = 0.80, a0 = -3.35, a1 = 0.55, mid = (a0 + a1) / 2, L = (a1 - a0) / 2, p = R(mid, top / 2, deck + 0.13); m.box(at(p.x, p.y, p.z, h.room.yaw), L, top / 2, 0.13, wood(0.42, 0.47, 0.42), { cut: 0.6 }); m.beam(R(a0 - 0.03, top + 0.012, deck + 0.145), R(a1 + 0.03, top + 0.012, deck + 0.145), 0.30, 0.035, UP, wood(0.66, 0.56, 0.45), 3);
  for (let i = 0; i < 6; i++) { const a = a0 + 0.33 + i * 0.65, open = i === 3; m.beam(R(a, 0.08, deck + 0.268), R(a, top - 0.06, deck + 0.268), 0.56, 0.018, n(0, 1), open ? BLACK : wood(0.50, 0.56, 0.50), i * 2.3); if (!open) m.box(at(...R(a + 0.2, 0.48, deck + 0.285).toArray(), h.room.yaw), 0.012, 0.05, 0.012, IRON); }
  m.sheet(6, 6, (u, v, q) => q.copy(R(-0.6 + (u - 0.5) * (0.9 + 0.3 * Math.sin(v * 7)), 0.028, deck + 1.0 - (v - 0.5) * (1.3 + 0.2 * Math.sin(u * 9)))), { layer: 'canvas', tint: [0.10, 0.016, 0.013], gloss: 0.55 }); // what ran out under the cupboard
}

/** A line of prints that ends in the open. They follow the ground, left and right in turn; bare feet drag. */
export function prints(m: Mold, w: WorldShape, [a, b]: readonly [THREE.Vector3, THREE.Vector3], bare: boolean): void {
  const d = b.clone().sub(a), len = d.length(); d.divideScalar(len); const s = V(d.z, 0, -d.x), k: Look = { layer: 'ground', tint: bare ? [0.20, 0.055, 0.04] : [0.17, 0.135, 0.105], gloss: 0.75 }, step = bare ? 0.52 : 0.70;
  for (let i = 0, t = 0; t < len; i++, t += step) {
    const wander = 0.9 * Math.sin(t * 0.16) * Math.min(1, (len - t) / 6), e = i % 2 ? 1 : -1, turn = (bare ? 0.22 : 0.12) * e + 0.14 * Math.cos(t * 0.16), c = a.clone().addScaledVector(d, t).addScaledVector(s, wander + e * (bare ? 0.09 : 0.12)), f = d.clone().multiplyScalar(Math.cos(turn)).addScaledVector(s, Math.sin(turn)), g = V(f.z, 0, -f.x), q = (u: number, v: number) => { const o = c.clone().addScaledVector(g, u).addScaledVector(f, v); o.y = heightAt(w, o.x, o.z) + 0.014; return o; };
    if (pitAt(w, c.x, c.z, 0.2)) continue; const strip = (rows: readonly (readonly [number, number])[]) => { for (let j = 0; j + 1 < rows.length; j++) { const [v0, w0] = rows[j], [v1, w1] = rows[j + 1]; m.quad(q(w0, v0), q(-w0, v0), q(-w1, v1), q(w1, v1), k); } };
    if (bare) { strip([[-0.12, 0.02], [-0.09, 0.034], [0.0, 0.022], [0.07, 0.044], [0.10, 0.036]]); for (let j = 0; j < 4; j++) strip([[0.112 - 0.010 * j, 0], [0.128 - 0.010 * j, 0.008], [0.140 - 0.010 * j, 0]]); } else { strip([[-0.15, 0.028], [-0.13, 0.038], [-0.075, 0.038]]); strip([[-0.045, 0.034], [0.05, 0.052], [0.11, 0.046], [0.15, 0.022]]); }
  }
}
