// Seeded variety for the woods: which kind of tree or stone stands where, how it is shaped, and the few shapes they are all made
// of. Runs once per world and allocates nothing afterwards. Two rules. Everything comes from the map's seed, so everybody
// sees the same forest. And nothing lies about collision: trunks and gameplay rocks fill the server's colliders, while whatever
// has none (undergrowth, pebbles) is thin or low enough that nobody expects to be stopped by it.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RockInit, TreeInit } from '../../../shared/protocol';
import { hillOf } from './Hill';
import { barren, heightAt, outside, rng, trunkNear, type WorldShape } from './terrain';

export type TreeFamily = 'pine' | 'birch' | 'snag' | 'sapling';
export type RockFamily = 'boulder' | 'slab' | 'outcrop' | 'pebbles';

/** One trunk with its crown. `bend` is how far the top leans, in trunk radii; below a fifth of its height every trunk is straight, because that is where people and shots meet its collider. */
export interface TreeLook { t: TreeInit; family: Exclude<TreeFamily, 'sapling'>; trunk: number; /** Index into crowns(), -1 = bare. */ crown: number; bend: number; yaw: number; turn: number; wide: number; tall: number; bark: THREE.Color; leaf: THREE.Color }
/** Undergrowth without a collider: a crown shape that stands on the ground. */
export interface Sprout { x: number; y: number; z: number; crown: number; yaw: number; wide: number; tall: number; leaf: THREE.Color }
export interface Pebble { x: number; y: number; z: number; size: THREE.Vector3; turn: THREE.Euler; tone: THREE.Color }
export interface Woods { trees: TreeLook[]; sprouts: Sprout[]; pebbles: Pebble[]; stats: WoodStats }
/** `spread` = standard deviation of the drawn tree heights over their mean. */
export interface WoodStats { trees: Record<TreeFamily, number>; rocks: Record<RockFamily, number>; height: { min: number; mean: number; max: number; spread: number } }

/** A trunk was modelled at this radius and height; instances stretch it to their own. */
const R0 = 0.25, H0 = 10, STRAIGHT = 0.22;
const _c = new THREE.Color(), _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
const { clamp, lerp, smoothstep } = THREE.MathUtils;

/** How far the middle of a trunk has moved at height y (0..1), as a share of `bend`. */
const curve = (y: number) => y <= STRAIGHT ? 0 : ((y - STRAIGHT) / (1 - STRAIGHT)) ** 1.4;
/** The straight line that fits `curve` where crowns hang: a crown is sheared along it. */
export const LEAN = { slope: 1.467, from: -0.467 };
/** Trunk geometries per family, in the order of trunks(), with their bends. */
const TRUNKS = { pine: [0, 1.1, 2.3], birch: [0.7, 1.9, 3.2], snag: [0, 1.0, 1.8, 2.6] } as const, FIRST = { pine: 0, birch: 3, snag: 6 } as const;
/** Crown indices, in the order of crowns(). `high` is for trees that something sits in: bare to 5.5 m even on the smallest of them (9 m). */
const CROWNS = { pine: [0, 1, 2, 3, 4, 5], high: [6, 7], birch: [8, 9, 10], sprout: [11, 12, 13, 14] } as const;

/** Smooth noise over the map, 0..1: groves instead of an even mix. */
function field(seed: number, size: number) {
  const at = (x: number, z: number) => { let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ seed; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  return (x: number, z: number) => { x /= size; z /= size; const i = Math.floor(x), k = Math.floor(z), u = smoothstep(x - i, 0, 1), v = smoothstep(z - k, 0, 1); return lerp(lerp(at(i, k), at(i + 1, k), u), lerp(at(i, k + 1), at(i + 1, k + 1), u), v); };
}

export function rockFamily(o: RockInit): Exclude<RockFamily, 'pebbles'> | null { return o.kind === 'ball' ? 'boulder' : o.kind !== 'box' ? null : o.half[1] < o.half[0] * 0.7 ? 'slab' : 'outcrop'; }

/** Decides what grows and lies where. Pure: the same world gives the same woods. `bare` says how trodden a spot is, 0 = path or floor, 1 = wild. */
export function planWoods(w: WorldShape, wild: (x: number, z: number) => number): Woods {
  const seed = Math.imul((w.seed ?? 77) ^ 0x5bd1e995, 0x9e3779b1) >>> 0, r = rng(seed), grove = field(seed ^ 0x51, 19), rot = field(seed ^ 0x9d, 15), hue = field(seed ^ 0xc3, 27), wet = field(seed ^ 0x17, 12);
  const high = new Set(w.perches.map(p => trunkNear(w.trees, p[0], p[2]))), gallows = hillOf(w).gallows, stats: WoodStats = { trees: { pine: 0, birch: 0, snag: 0, sapling: 0 }, rocks: { boulder: 0, slab: 0, outcrop: 0, pebbles: 0 }, height: { min: Infinity, mean: 0, max: 0, spread: 0 } };
  const pick = <T,>(l: readonly T[]) => l[Math.min(l.length - 1, Math.floor(r() * l.length))]; let sum = 0, square = 0;
  const trees = w.trees.map((t): TreeLook => {
    const [x, , z] = t.p, a = r(), b = r(), h = hue(x, z), perch = high.has(t);
    // Birches keep together and stay slender; dead trees stand in sour patches, and one or two anywhere.
    const hung = t === gallows?.a || t === gallows?.b, family = perch ? 'pine' : hung ? 'snag' : b < (rot(x, z) > 0.68 ? 0.5 : 0.05) ? 'snag' : t.r < 0.31 && a < (grove(x, z) > 0.58 ? 0.8 : 0.06) ? 'birch' : 'pine';
    const which = perch || hung ? 0 : Math.floor(r() * TRUNKS[family].length), old = clamp((t.r - 0.17) / 0.17, 0, 1), tone = 0.78 + r() * 0.44;
    const tall = family === 'snag' ? 1 : family === 'birch' ? 1.04 + r() * 0.12 : 1.05 + r() * 0.1, wide = family === 'birch' ? 0.72 + r() * 0.5 : (0.74 + r() * 0.5) * (0.92 + 0.2 * old), top = t.h * tall - 0.3;
    stats.trees[family]++; sum += top; square += top * top; stats.height.min = Math.min(stats.height.min, top); stats.height.max = Math.max(stats.height.max, top);
    const bark = new THREE.Color(), leaf = new THREE.Color();
    if (family === 'pine') { bark.setRGB(1.0 + 0.22 * h, 0.96 + 0.06 * h, 0.92).multiplyScalar(tone); leaf.setRGB(0.80 + 0.55 * h, 1.0, 1.10 - 0.45 * h).multiplyScalar(0.7 + r() * 0.55); }
    else if (family === 'birch') { bark.setRGB(1, 0.985, 0.95).multiplyScalar(0.8 + r() * 0.35); leaf.setRGB(0.8 + 0.7 * r(), 0.95, 0.7).multiplyScalar(0.75 + r() * 0.5); }
    else bark.setRGB(1, 1, 1.02).multiplyScalar(0.72 + r() * 0.5);
    return { t, family, trunk: FIRST[family] + which, crown: family === 'snag' ? -1 : pick(perch ? CROWNS.high : CROWNS[family]), bend: TRUNKS[family][which], yaw: r() * 6.283, turn: r() * 6.283, wide: wide * t.h, tall: t.h * tall, bark, leaf };
  });
  const n = Math.max(1, trees.length); stats.height.mean = sum / n; stats.height.spread = Math.sqrt(Math.max(0, square / n - stats.height.mean ** 2)) / (stats.height.mean || 1); if (!trees.length) stats.height.min = 0;

  // Undergrowth and pebbles: one try per cell of a jittered grid, so neither rows nor heaps form. Undergrowth wants two trees
  // close by: it never grows into the open, where it would be mistaken for cover.
  const sprouts: Sprout[] = [], pebbles: Pebble[] = [], reach = w.map_size / 2 - 5.5, CELL = 3.1, cells = Math.ceil(reach / CELL), free = (x: number, z: number, room: number) => !w.rocks.some(o => Math.hypot(o.p[0] - x, o.p[2] - z) < Math.max(o.half[0], o.half[2]) + room) && !w.indoors.some(o => outside(o, x, z) < 1) && !w.solids.some(s => Math.hypot(s.p[0] - x, s.p[2] - z) < Math.max(s.half[0], s.half[2]) + room);
  for (let iz = -cells; iz < cells; iz++) for (let ix = -cells; ix < cells; ix++) {
    const x = (ix + 0.1 + 0.8 * r()) * CELL, z = (iz + 0.1 + 0.8 * r()) * CELL, u = r(), v = r(), size = r(), shape = r(), wildness = wild(x, z); if (Math.max(Math.abs(x), Math.abs(z)) > reach || wildness < 0.7 || barren(w, x, z, 0.5)) continue;
    let close = 0, touch = false; for (const t of w.trees) { const d = Math.hypot(t.p[0] - x, t.p[2] - z); if (d < 4.4) close++; if (d < t.r + 0.55) { touch = true; break; } } if (touch) continue;
    if (close >= 2 && u < 0.12 + 0.5 * smoothstep(wet(x, z), 0.35, 0.75) && free(x, z, 0.4)) {
      const birch = grove(x, z) > 0.58, kind = shape < 0.38 ? 3 : birch && shape < 0.8 ? 2 : shape < 0.7 ? 0 : 1, tall = kind === 3 ? 0.42 + size * 0.42 : 0.75 + size * size * 1.75;
      sprouts.push({ x, y: heightAt(w, x, z) - 0.04, z, crown: CROWNS.sprout[kind], yaw: r() * 6.283, tall, wide: kind === 3 ? 0.8 + r() * 0.5 : tall * (0.8 + r() * 0.45), leaf: new THREE.Color(0.85 + 0.5 * hue(x, z), 1, 0.8).multiplyScalar(0.55 + r() * 0.4) }); stats.trees.sapling++;
    } else if (v < 0.075 && free(x, z, 0.15)) cluster(x, z, 4 + Math.floor(r() * 6), 0.5 + r() * 0.4);
  }
  // Every gameplay stone sits in its own rubble, so it looks sunk into the ground instead of put on it.
  for (const o of w.rocks) { const f = rockFamily(o); if (!f) continue; stats.rocks[f]++; const k = 3 + Math.floor(r() * 5); for (let i = 0; i < k; i++) { const a = r() * 6.283, d = Math.max(o.half[0], o.half[2]) * (f === 'boulder' ? 0.86 : 1.0) + 0.08 + r() * 0.3; pebble(o.p[0] + Math.cos(a) * d, o.p[2] + Math.sin(a) * d, 1.6); } }
  function cluster(x: number, z: number, count: number, spread: number) { stats.rocks.pebbles++; for (let i = 0; i < count; i++) { const a = r() * 6.283, d = Math.sqrt(r()) * spread; pebble(x + Math.cos(a) * d, z + Math.sin(a) * d); } }
  function pebble(x: number, z: number, big = 1) { const s = (0.045 + 0.10 * r() * r()) * big, g = 0.62 + r() * 0.4, moss = r() < 0.35 ? 0.5 + r() * 0.5 : 0; pebbles.push({ x, y: heightAt(w, x, z) + s * 0.12, z, size: new THREE.Vector3(s * (0.9 + r() * 0.7), s * (0.55 + r() * 0.35), s * (0.8 + r() * 0.5)), turn: new THREE.Euler((r() - 0.5) * 0.5, r() * 6.283, (r() - 0.5) * 0.5), tone: new THREE.Color(g * lerp(1, 0.62, moss), g * lerp(1, 0.86, moss), g * lerp(1, 0.42, moss)) }); }
  return { trees, sprouts, pebbles, stats };
}

/** Where a trunk and its crown go. The crown leans along the upper part of its trunk. */
export const trunkMatrix = (l: TreeLook, out: THREE.Matrix4) => out.compose(_p.set(l.t.p[0], l.t.p[1] - 0.3, l.t.p[2]), _q.setFromAxisAngle(UP, l.yaw), _s.set(l.t.r, l.t.h, l.t.r));
export function crownMatrix(l: TreeLook, out: THREE.Matrix4) {
  const off = l.bend * l.t.r, dx = Math.cos(l.yaw) * off, dz = -Math.sin(l.yaw) * off, k = LEAN.slope * l.tall / l.t.h; // local +x of the trunk
  out.compose(_p.set(l.t.p[0] + dx * LEAN.from, l.t.p[1] - 0.3, l.t.p[2] + dz * LEAN.from), _q.setFromAxisAngle(UP, l.turn), _s.set(l.wide, l.tall, l.wide)); out.elements[4] = dx * k; out.elements[6] = dz * k; return out;
}

// ---------- shapes ----------
type Paint = (x: number, y: number, z: number, out: THREE.Color) => void;
/** Unindexed, without uv, with a colour per vertex. `soft` keeps the normals it came with. */
function part(g: THREE.BufferGeometry, paint: Paint, soft = false): THREE.BufferGeometry {
  const o = g.index ? g.toNonIndexed() : g, p = o.attributes.position, a = new Float32Array(p.count * 3); if (o !== g) g.dispose(); o.deleteAttribute('uv'); if (!soft) o.computeVertexNormals();
  for (let i = 0; i < p.count; i++) { paint(p.getX(i), p.getY(i), p.getZ(i), _c); _c.toArray(a, i * 3); } o.setAttribute('color', new THREE.BufferAttribute(a, 3)); return o;
}
const fuse = (l: THREE.BufferGeometry[]) => { const g = mergeGeometries(l)!; for (const x of l) x.dispose(); return g; };
/** A thin tapering stick from a to b, in the space of whatever it belongs to, corrected for the stretch that follows. */
function stick(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, sides: number, paint: Paint) {
  const d = _s.subVectors(b, a), len = d.length(), g = new THREE.CylinderGeometry(r1, r0, len, sides, 1, true); g.translate(0, len / 2, 0); g.applyMatrix4(_m.compose(a, _q.setFromUnitVectors(UP, d.divideScalar(len)), _p.set(1, 1, 1))); return part(g, paint, true);
}

/** Unit trunks: radius 1 at the foot, 1 high, leaning towards +x. Birch bark is flagged by a colour of 4 (triplanar.ts, `paper`). */
export function trunks(): THREE.BufferGeometry[] {
  const make = (family: keyof typeof TRUNKS, bend: number, k: number) => {
    const r = rng(k * 97 + 5), sides = 9, broken = family === 'snag', rings = [0, 0.030, 0.062, STRAIGHT, 0.42, 0.62, 0.82, 1], pos: number[] = [], idx: number[] = [], lump = Array.from({ length: sides }, (_, i) => 1 + 0.035 * Math.sin(i * 2.1 + k) + 0.025 * (r() - 0.5));
    rings.forEach((y, i) => { for (let s = 0; s < sides; s++) { const a = s / sides * 6.283, root = i === 0 ? 1.28 + 0.14 * Math.sin(s * 2.8 + k) : i === 1 ? 1.1 + 0.05 * Math.sin(s * 2.8 + k) : 1, q = (1 - 0.55 * y) * root * lump[s] * (i < 7 ? 1 : broken ? 0.82 : 0.12), jag = broken && i === 7 ? -0.075 * r() * (s % 3 ? 1 : 0.1) : 0; pos.push(Math.cos(a) * q + bend * curve(y), y + jag, Math.sin(a) * q); } });
    for (let i = 0; i < rings.length - 1; i++) for (let s = 0; s < sides; s++) { const n = (s + 1) % sides, a = i * sides + s, b = i * sides + n, c = a + sides, d = b + sides; idx.push(a, c, b, b, c, d); }
    const last = (rings.length - 1) * sides, mid = pos.length / 3; pos.push(bend, broken ? 0.94 : 1.0, 0); for (let s = 0; s < sides; s++) idx.push(last + s, mid, last + (s + 1) % sides); // the end is closed: a snag shows it
    let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    g.computeVertexNormals();
    // Rot climbs from the ground; pines turn red towards the crown, dead wood has lost its bark and gone silver.
    const paint: Paint = family === 'birch' ? (_x, y, _z, c) => c.setScalar(4 * (0.72 + 0.28 * smoothstep(y, 0.02, 0.12))) : family === 'pine' ? (_x, y, _z, c) => c.setRGB(1 + 0.30 * smoothstep(y, 0.35, 0.8), 1 + 0.02 * y, 1 - 0.12 * smoothstep(y, 0.35, 0.8)).multiplyScalar(0.78 + 0.22 * smoothstep(y, 0.03, 0.12)) : (_x, y, _z, c) => c.setRGB(0.98, 1.24, 1.62).multiplyScalar(0.62 + 0.42 * smoothstep(y, 0.04, 0.3) + 0.12 * smoothstep(y, 0.9, 1));
    g = part(g, paint, true); if (!broken) return g;
    // Stumps of limbs, short and high up: the long bare branch at eye-catching height belongs to the perches alone.
    const stubs = [g], n = 3 + k % 3; for (let i = 0; i < n; i++) {
      const y = 0.56 + 0.36 * (i + r() * 0.8) / n, a = r() * 6.283, len = 0.30 + r() * 0.45, x = bend * curve(y) * R0; _a.set(x + Math.cos(a) * 0.05, y * H0, Math.sin(a) * 0.05); _b.set(x + Math.cos(a) * len, y * H0 + 0.10 + r() * 0.35, Math.sin(a) * len);
      const o = stick(_a, _b, 0.05, 0.016, 5, (_x, _y, _z, c) => c.setRGB(0.92, 1.16, 1.5)); o.scale(1 / R0, 1 / H0, 1 / R0); stubs.push(o);
    } return fuse(stubs);
  };
  return (['pine', 'birch', 'snag'] as const).flatMap(f => TRUNKS[f].map((b, i) => make(f, b, FIRST[f] + i)));
}

/** Tiers of a conifer. `from` is where the lowest skirt hangs: above everybody's eyes on the smallest tree, or nothing could look round a trunk. */
function conifer(o: { seed: number; from: number; tiers: number; r: number; /** 0 = even, 1 = torn */ torn: number; /** Curve of the outline: below 1 is full, above 1 a spire. */ spire: number; sides?: number; cut?: number }): THREE.BufferGeometry {
  const r = rng(o.seed * 131), out: THREE.BufferGeometry[] = [], n = o.sides ?? 14, step = (0.965 - o.from) / o.tiers;
  for (let i = 0; i < o.tiers; i++) {
    const k = i / o.tiers; if (i > 0 && i < o.tiers - 1 && r() < o.torn * 0.34) continue;
    const rad = o.r * (0.16 + 0.84 * (1 - k) ** o.spire) * (1 + (r() - 0.5) * 0.5 * o.torn), h = step * (i === o.tiers - 1 ? 1.5 : 1.95), up = o.from + k * (0.965 - o.from), g = new THREE.ConeGeometry(rad, h, n, 1, true), pos = g.attributes.position, side = r() * 6.283, cut = o.cut ?? 0.72;
    for (let v = 0; v < pos.count; v++) if (pos.getY(v) < 0) {
      const a = v % (n + 1) % n, out = (a % 2 ? cut : 1) * (1 - o.torn * 0.38 * Math.max(0, Math.cos(a / n * 6.283 - side))) * (0.93 + 0.14 * ((a * 7 + o.seed * 3 + i * 5) % 5) / 4); // the seam column repeats the first one
      pos.setXYZ(v, pos.getX(v) * out, pos.getY(v) + (a % 2 ? h * 0.12 : -h * (0.03 + 0.035 * ((a * 7 + o.seed * 3 + i) % 5))), pos.getZ(v) * out);
    }
    g.rotateY(r() * 6.283); g.rotateZ((r() - 0.5) * (0.10 + 0.22 * o.torn)); g.translate((r() - 0.5) * 0.02 * o.torn, up + h * 0.28, 0); const lo = up - h * 0.22;
    out.push(part(g, (x, y, z, c) => c.setHSL(0.35 - k * 0.03, 0.34, 0.082 + k * 0.032 + 0.030 * smoothstep(Math.hypot(x, z) / rad, 0.45, 1) + (y - lo < h * 0.3 ? 0.012 : 0))));
  }
  return fuse(out);
}
/** A handful of loose leaves. They are lit as if they were a ball, or every second one would be black. */
function leaves(out: THREE.BufferGeometry[], r: () => number, at: THREE.Vector3, spread: number, size: number, count: number, squash: number, paint: Paint) {
  const pos: number[] = [], nor: number[] = []; for (let i = 0; i < count; i++) {
    const a = r() * 6.283, y = r() * 2 - 1, d = spread * Math.cbrt(r()), s = Math.sqrt(1 - y * y), cx = at.x + Math.cos(a) * s * d, cy = at.y + y * d * squash - spread * squash * 0.25, cz = at.z + Math.sin(a) * s * d; _a.set(Math.cos(a) * s, y + 0.7, Math.sin(a) * s).normalize();
    for (let k = 0; k < 3; k++) { const t = k * 2.094 + a, u = r() * 0.5 + 0.75; pos.push(cx + Math.cos(t) * size * u, cy + Math.sin(t * 1.7 + a) * size * squash * 0.9, cz + Math.sin(t) * size * u); nor.push(_a.x, _a.y, _a.z); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); out.push(part(g, paint, true));
}
/** An old pine that lost its lower half: flat, ragged plates of needles on a few crooked arms. */
function umbrella(seed: number): THREE.BufferGeometry {
  const r = rng(seed * 53), out: THREE.BufferGeometry[] = [], n = 9, sides = 12; for (let i = 0; i < n; i++) {
    const k = i / (n - 1), a = i * 2.4 + r(), d = (1 - k) * (0.075 + 0.07 * r()), y = 0.58 + k * 0.37, s = (0.105 + 0.055 * r()) * (1 - 0.45 * k), at = new THREE.Vector3(Math.cos(a) * d, y, Math.sin(a) * d), g = new THREE.ConeGeometry(s, 0.034 + 0.012 * r(), sides, 2, true), p = g.attributes.position;
    for (let v = 0; v < p.count; v++) { const c = v % (sides + 1) % sides, rim = Math.hypot(p.getX(v), p.getZ(v)) / s, j = 1 - (c % 2 ? 0.42 : 0.16 * ((c * 7 + i * 3) % 4) / 3) * rim; p.setXYZ(v, p.getX(v) * j, p.getY(v) - rim * rim * 0.010 * (c % 3), p.getZ(v) * j); }
    g.rotateY(r() * 6.283); g.rotateZ((r() - 0.5) * 0.4); g.translate(at.x, at.y, at.z);
    out.push(part(g, (x, py, z, c) => c.setHSL(0.34, 0.33, 0.075 + 0.05 * smoothstep(Math.hypot(x - at.x, z - at.z) / s, 0.3, 1) + 0.03 * smoothstep(py - y, 0, 0.02)))); if (d > 0.03) out.push(stick(new THREE.Vector3(0, y - 0.07, 0), at, 0.007, 0.004, 4, (_x, _y, _z, c) => c.setRGB(0.10, 0.055, 0.035)));
  } return fuse(out);
}
function birchCrown(seed: number, from: number, slim: number): THREE.BufferGeometry {
  const r = rng(seed * 71), out: THREE.BufferGeometry[] = [], n = 12; for (let i = 0; i < n; i++) {
    const k = i / (n - 1), a = i * 2.4 + r() * 0.8, y = from + k * (0.90 - from), d = slim * (0.55 + 0.45 * Math.sin(Math.PI * (0.25 + 0.75 * k))) * (0.75 + 0.5 * r()) * (1 - 0.55 * k), tip = new THREE.Vector3(Math.cos(a) * d, y + 0.05 + 0.03 * r(), Math.sin(a) * d);
    out.push(stick(new THREE.Vector3(0, y - 0.05, 0), tip, 0.0032, 0.0012, 3, (_x, _y, _z, c) => c.setRGB(0.060, 0.052, 0.048)));
    // Twigs hang: the outer handful sits lower than the arm that carries it.
    for (const [f, drop, count] of [[0.55, 0.0, 6], [0.95, -0.012, 8], [1.12, -0.045, 6]]) leaves(out, r, _b.set(tip.x * f, lerp(y - 0.05, tip.y, Math.min(1, f)) + drop, tip.z * f), 0.036, 0.0135, count, 1.15, (_x, py, _z, c) => c.setHSL(0.155 - 0.03 * r(), 0.42, 0.10 + 0.07 * smoothstep(py, from, 0.95)));
  }
  leaves(out, r, _b.set(0, 0.955, 0), 0.03, 0.013, 10, 1.2, (_x, _y, _z, c) => c.setHSL(0.15, 0.42, 0.17)); return fuse(out);
}
const stem = (tall: number, r0: number, hex: number) => stick(new THREE.Vector3(), new THREE.Vector3(0.01, tall, 0), r0, r0 * 0.3, 4, (_x, _y, _z, c) => c.setHex(hex));
/** A few arching fronds. */
function bracken(seed: number): THREE.BufferGeometry {
  const r = rng(seed), pos: number[] = [], n = 8; for (let i = 0; i < n; i++) {
    const a = i / n * 6.283 + r() * 0.5, c = Math.cos(a), s = Math.sin(a), len = 0.36 + r() * 0.2, top = 0.7 + r() * 0.3, w = 0.045 + r() * 0.025, row = [[0, 0, 0.01], [0.35, top * 0.82, w], [0.75, top, w * 0.9], [1.15, top * 0.72, 0.004]].map(([d, y, q]) => [[c * d * len - s * q, y, s * d * len + c * q], [c * d * len + s * q, y, s * d * len - c * q]]);
    for (let k = 0; k < 3; k++) pos.push(...row[k][0], ...row[k + 1][0], ...row[k][1], ...row[k][1], ...row[k + 1][0], ...row[k + 1][1]); // the lit side looks up
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => i % 3 === 1 ? 1 : 0), 3)); return part(g, (_x, y, _z, c) => c.setHSL(0.20, 0.36, 0.07 + 0.09 * y), true);
}

/** Unit crowns, 1 high from the root up and as wide as the tree is high. All of them share one draw call. */
export function crowns(): THREE.BufferGeometry[] {
  return [
    conifer({ seed: 1, from: 0.42, tiers: 6, r: 0.175, torn: 0.15, spire: 1 }), conifer({ seed: 2, from: 0.44, tiers: 8, r: 0.115, torn: 0.2, spire: 0.75 }), conifer({ seed: 3, from: 0.45, tiers: 6, r: 0.19, torn: 0.9, spire: 0.9 }),
    conifer({ seed: 4, from: 0.42, tiers: 5, r: 0.205, torn: 0.35, spire: 1.35 }), umbrella(5), conifer({ seed: 6, from: 0.50, tiers: 7, r: 0.135, torn: 0.75, spire: 0.6 }),
    conifer({ seed: 7, from: 0.67, tiers: 5, r: 0.17, torn: 0.2, spire: 0.9 }), conifer({ seed: 8, from: 0.69, tiers: 4, r: 0.15, torn: 0.7, spire: 0.7 }),
    birchCrown(9, 0.46, 0.145), birchCrown(10, 0.52, 0.105), birchCrown(11, 0.42, 0.175),
    // Undergrowth: open enough to see somebody through it.
    fuse([conifer({ seed: 12, from: 0.16, tiers: 5, r: 0.21, torn: 0.35, spire: 0.9, sides: 10, cut: 0.42 }), stem(0.9, 0.012, 0x2a1c14)]), fuse([conifer({ seed: 13, from: 0.30, tiers: 4, r: 0.17, torn: 0.9, spire: 0.8, sides: 8, cut: 0.38 }), stem(0.95, 0.012, 0x2a1c14)]),
    whip(14), bracken(15),
  ];
}
function whip(seed: number): THREE.BufferGeometry {
  const r = rng(seed), out = [stem(1, 0.010, 0x5a5148)]; for (let i = 0; i < 6; i++) { const y = 0.38 + i * 0.105, a = i * 2.4; _b.set(Math.cos(a) * 0.12 * (1.2 - y), y + 0.05, Math.sin(a) * 0.12 * (1.2 - y)); const at = _b.clone(); out.push(stick(new THREE.Vector3(0, y, 0), at, 0.005, 0.002, 3, (_x, _y, _z, c) => c.setHex(0x3a3028))); leaves(out, r, at, 0.07, 0.026, 5, 1, (_x, _y, _z, c) => c.setHSL(0.16, 0.42, 0.12)); } return fuse(out);
}

/** The visible side of a gameplay rock, in the space of its collider: a ball loses at most 8% of its radius, a box only corners and edges, and its top stays level to stand on. */
export function stone(o: RockInit, i: number, seed: number): THREE.BufferGeometry {
  const r = rng(Math.imul(seed ^ 0x2f, 31) + i * 131 + 7), family = rockFamily(o)!, [hx, hy, hz] = o.half; let g: THREE.BufferGeometry;
  if (family === 'boulder') {
    g = new THREE.IcosahedronGeometry(hx, 3); const p = g.attributes.position, cuts = 9 + Math.floor(r() * 12);
    for (let k = 0; k < cuts; k++) { const y = r() * 1.7 - 0.7, a = r() * 6.283, s = Math.sqrt(Math.max(0, 1 - y * y)); shave(p, _s.set(Math.cos(a) * s, y, Math.sin(a) * s), hx * (0.92 + r() * 0.05)); }
  } else if (family === 'slab') {
    // Beds of different width on top of each other, each a little turned.
    const beds = hy > 0.45 ? 4 : 3, parts: THREE.BufferGeometry[] = []; let y = -hy; for (let b = 0; b < beds; b++) {
      const last = b === beds - 1, h = last ? hy - y : hy * 2 / beds * (0.75 + r() * 0.5), kx = last ? 0.985 : 0.87 + 0.11 * ((b + i) % 2) + r() * 0.02, kz = last ? 0.985 : 0.87 + 0.11 * ((b + i) % 2) + r() * 0.02, c = new THREE.BoxGeometry(hx * 2 * kx, h, hz * 2 * kz, 3, 1, 3), p = c.attributes.position;
      for (let v = 0; v < p.count; v++) { const ex = Math.abs(p.getX(v)) > hx * kx * 0.98, ez = Math.abs(p.getZ(v)) > hz * kz * 0.98, j = 1 - 0.055 * Math.abs(Math.sin(p.getX(v) * 9.1 + p.getZ(v) * 7.3 + b * 2 + i)) - (ex && ez ? 0.09 : 0) - (p.getY(v) > 0 ? 0.02 : 0); if (ex || ez) p.setXYZ(v, p.getX(v) * j, p.getY(v), p.getZ(v) * j); }
      c.translate((1 - kx) * hx * (r() - 0.5), y + h / 2, (1 - kz) * hz * (r() - 0.5)); parts.push(c); y += h;
    } g = mergeGeometries(parts)!; for (const x of parts) x.dispose();
  } else {
    // Broken off a bigger one: planes through its corners and edges, never deep into a face.
    g = new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2, 5, 4, 5); const p = g.attributes.position; for (let k = 0; k < 14; k++) {
      const sx = k & 1 ? 1 : -1, sz = k & 2 ? 1 : -1, top = k & 4 ? 1 : k & 8 ? -0.2 : 0; _s.set(sx * (0.3 + r()), top * (0.4 + r()), sz * (0.3 + r())).normalize(); shave(p, _s, (Math.abs(_s.x) * hx + Math.abs(_s.y) * hy + Math.abs(_s.z) * hz) * (0.78 + r() * 0.13));
    }
    // Cleft faces: columns of the grid step in and out, the rim of the top breaks away. The middle of the top stays where feet land.
    const f1 = r() * 6, f2 = r() * 6; for (let v = 0; v < p.count; v++) {
      const x = p.getX(v), y = p.getY(v), z = p.getZ(v), ux = x / hx, uz = z / hz, rim = smoothstep(Math.max(Math.abs(ux), Math.abs(uz)), 0.55, 0.95), cleft = Math.abs(Math.sin(ux * 5.3 + uz * 6.7 + f1 + y * 0.8)) ** 2, chip = 0.5 + 0.5 * Math.sin(ux * 3.1 - uz * 4.3 + f2 + y * 4);
      p.setXYZ(v, x * (1 - rim * 0.10 * cleft), y > hy * 0.6 ? y - rim * hy * 0.09 * chip : y, z * (1 - rim * 0.10 * cleft));
    }
  }
  const beds = family === 'slab' ? hy > 0.45 ? 4 : 3 : 0;
  // Moss grows on what looks up, thicker on some stones than on others; the foot is dark with wet soil.
  const warm = r(), tone = 0.74 + r() * 0.36, moss = r() < 0.3 ? 0 : 0.35 + r() * 0.65, turn = r() * 6.283, f = g.index ? g.toNonIndexed() : g; if (f !== g) g.dispose(); f.deleteAttribute('uv'); f.computeVertexNormals(); const p = f.attributes.position, n = f.attributes.normal, a = new Float32Array(p.count * 3);
  for (let v = 0; v < p.count; v++) {
    const x = p.getX(v), y = p.getY(v), z = p.getZ(v), k = tone * (0.68 + 0.32 * clamp(y / hy + 0.8, 0, 1)) * (beds && Math.abs(n.getY(v)) < 0.5 && isFoot(p, v) ? 0.55 : 1), spots = 0.5 + 0.5 * Math.sin(x * 4.3 + i) * Math.sin(z * 3.9 + y * 2.7 + i * 2), m = moss * smoothstep(n.getY(v) * 0.8 + 0.25 * (n.getX(v) * Math.cos(turn) + n.getZ(v) * Math.sin(turn)) + spots * 0.55, 0.45, 0.95);
    _c.setRGB(lerp(0.96, 1.08, warm) * lerp(1, 0.56, m), lerp(1, 1.0, warm) * lerp(1, 0.80, m), lerp(1.06, 0.90, warm) * lerp(1, 0.34, m)).multiplyScalar(k); _c.toArray(a, v * 3);
  }
  f.setAttribute('color', new THREE.BufferAttribute(a, 3)); return f;
}
/** The lower corners of an upright triangle: shaded, they draw the joint between two beds. */
function isFoot(p: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, v: number) { const t = v - v % 3, y = p.getY(v); return y < Math.max(p.getY(t), p.getY(t + 1), p.getY(t + 2)) - 0.02; }
/** Flattens whatever sticks out beyond a plane. */
function shave(p: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, d: THREE.Vector3, at: number) { for (let v = 0; v < p.count; v++) { const e = _p.fromBufferAttribute(p, v).dot(d) - at; if (e > 0) { _p.addScaledVector(d, -e); p.setXYZ(v, _p.x, _p.y, _p.z); } } }

/** All pebbles as one geometry in world space, 20 triangles each. */
export function pebbleMesh(list: readonly Pebble[]): THREE.BufferGeometry | null {
  if (!list.length) return null; const unit = new THREE.IcosahedronGeometry(1, 0), n = unit.attributes.position.count, src = unit.attributes.position, pos = new Float32Array(list.length * n * 3), col = new Float32Array(list.length * n * 3);
  list.forEach((o, i) => { _m.compose(_a.set(o.x, o.y, o.z), _q.setFromEuler(o.turn), o.size); for (let v = 0; v < n; v++) { const k = (i * n + v) * 3; _p.fromBufferAttribute(src, v).applyMatrix4(_m); pos[k] = _p.x; pos[k + 1] = _p.y; pos[k + 2] = _p.z; o.tone.toArray(col, k); } });
  unit.dispose(); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals(); return g;
}
