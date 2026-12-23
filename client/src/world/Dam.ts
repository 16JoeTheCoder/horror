// What stands still at Blackwater Dam and is no house: the crest with its kerbs and grates, the gatehouse, timber sets and
// rails in the mine, the cage of the lift. Kit.ts calls it and puts every piece into its own batch. The same rule as there:
// each face lies on the face of its collider or at most a hand's breadth off it, unless it hangs above every head.
import * as THREE from 'three';
import type { SolidInit } from '../../../shared/protocol';
import { bumps, Mold, type Look, type RGB } from './Mold';
import { inRoom, type HouseAt, type Places } from './Places';
import { CAGE, flush, heightAt, outside, type WorldShape } from './terrain';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), X = V(1, 0, 0), at = (x: number, y: number, z: number, yaw = 0) => new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
const poseOf = (s: SolidInit) => new THREE.Matrix4().compose(V(...s.p), new THREE.Quaternion().fromArray(s.q).normalize(), V(1, 1, 1)), times = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
export const CREST_Z = 60, GATE_X = -15.5, FROM = -17, TO = 45;
const CONC: Look = { layer: 'concrete', tint: [0.80, 0.86, 0.85] }, WETC: Look = { layer: 'concrete', tint: [0.52, 0.58, 0.57], gloss: 0.42 }, IRON: Look = { layer: 'metal', tint: [0.34, 0.33, 0.32] }, GRATE: Look = { layer: 'metal', tint: [0.50, 0.49, 0.46], gloss: 0.5 }, HAZARD: Look = { layer: 'caution', tint: [0.85, 0.85, 0.85] }, PROP: Look = { layer: 'timber', tint: [0.40, 0.33, 0.27] }, TIE: Look = { layer: 'timber', tint: [0.34, 0.28, 0.23] }, RAIL: Look = { layer: 'metal', tint: [0.52, 0.42, 0.36], gloss: 0.55 }, PLATE: Look = { layer: 'metal', tint: [0.42, 0.45, 0.44], gloss: 0.35 }, CABLE: Look = { layer: 'metal', tint: [0.05, 0.05, 0.05] };
/** The rock of the hill: darker than Oakhaven's, with green in it. */
export const COAL: Look = { layer: 'rock', tint: [0.46, 0.50, 0.49], gloss: 0.22 };

type Keep = (m: Mold, room?: number) => void;
/** On the crest or in its gatehouse: none of the walls of Kit.ts. */
export const onCrest = (s: SolidInit) => s.p[1] > -1 && Math.abs(s.p[2] - CREST_Z) < 7 && s.p[0] > FROM - 3 && s.p[0] < TO + 3;

export function dam(w: WorldShape, p: Places, r: () => number, keep: Keep): void {
  crest(w, keep); for (const s of w.solids) if (onCrest(s)) { if (flush(s)) grate(w, s, keep); else edge(w, s, keep); }
  for (const b of w.breakables) if (b.kind === 'shutter') { const m = new Mold(); frame(m, b.p, b.half, b.yaw); keep(m); }
  mine(w, p, r, keep); rails(w, keep); cage(p, w, keep); portals(keep);
}

/** Half width of the road on top: where the ground really begins to fall. */
function brink(w: WorldShape, side: number) { let d = 2; while (d < 5 && heightAt(w, 14, CREST_Z + side * (d + 0.02)) > -0.04) d += 0.02; return d; }
/** Concrete over the very ground that carries you: the road, and both faces down to the water. */
function crest(w: WorldShape, keep: Keep) {
  const wide = [brink(w, -1), brink(w, 1)], n = 16; for (let k = 0; k < n; k++) {
    const a = FROM + (TO - FROM) * k / n, b = FROM + (TO - FROM) * (k + 1) / n, m = new Mold(), Y = (x: number, z: number, o: THREE.Vector3, up: number) => o.set(x, heightAt(w, x, z) + up, z);
    // Slabs of a road that has been patched, with a joint between each two and a worn middle.
    m.sheet(4, 9, (u, v, o) => Y(a + (b - a) * u, CREST_Z + wide[1] - v * (wide[0] + wide[1]), o, 0.014), (u, v) => { const x = a + (b - a) * u, c = 0.70 + 0.16 * bumps(x * 0.5, 3, v * 6) + 0.10 * Math.exp(-(((v - 0.5) / 0.2) ** 2)); return { ...CONC, tint: times(CONC.tint, c), gloss: bumps(x * 0.35, 9, v * 3) > 0.25 ? 0.5 : 0.12 }; });
    m.beam(V(a, 0.016, CREST_Z - wide[0]), V(a, 0.016, CREST_Z + wide[1]), 0.05, 0.012, UP, { layer: 'metal', tint: [0.05, 0.05, 0.05] });
    for (const e of [-1, 1]) { const d0 = wide[e > 0 ? 1 : 0], o2 = V(); m.sheet(3, 13, (u, v, o) => { const x = e > 0 ? a + (b - a) * u : b - (b - a) * u, d = d0 + 0.02 + (1 - v) * 2.75, z = CREST_Z + e * d; Y(x, z, o, 0.02); Y(x, z + e * 0.1, o2, 0); o.z += e * 0.05 * Math.min(1, (o.y - o2.y) * 3); }, (u, v) => { const x = a + (b - a) * u, run = bumps(x * 2.1 * e, v * 0.6, e * 7); return { ...WETC, tint: times(run > 0.12 ? [0.34, 0.44, 0.40] : WETC.tint, 0.75 + 0.35 * v + 0.12 * (Math.floor(v * 7) % 2)) }; }); }
    keep(m);
  }
}
/** Kerbs in worn paint, and the walls of the gatehouse. */
function edge(w: WorldShape, s: SolidInit, keep: Keep) {
  const m = new Mold(), pose = poseOf(s), [x, y, z] = s.half;
  if (y < 0.3) {
    m.box(pose, x, y, z, f => f === 'Y' ? HAZARD : CONC, { cut: 0.8 }); const side = Math.sign(s.p[2] - CREST_Z), d = brink(w, side); // brackets under a kerb that stands over nothing
    if (d < 3.1) for (let a = -x + 0.3; a <= x; a += 1.35) { const px = s.p[0] + a; if (heightAt(w, px, s.p[2]) > -0.4) continue; m.beam(V(px, -0.05, CREST_Z + side * (d - 0.3)), V(px, -0.05, s.p[2] + side * 0.1), 0.12, 0.08, UP, IRON); m.beam(V(px, -1.0, CREST_Z + side * (d + 0.22)), V(px, -0.09, s.p[2]), 0.08, 0.08, X, IRON); }
  } else {
    m.box(pose, x, y, z, CONC, { cut: 0.6 }); const lintel = z > x && s.p[1] > 2.5, top = s.p[1] + y;
    if (!lintel) { m.box(at(s.p[0], 0.14, s.p[2]), x + 0.05, 0.14, z + 0.05, WETC); for (const e of [-1, 1]) { m.box(at(s.p[0] + e * (x + 0.02), 1.6, s.p[2] - z + 0.18), 0.03, y, 0.16, WETC, { cut: 0.8 }); m.box(at(s.p[0] + e * (x + 0.02), 1.6, s.p[2] + z - 0.18), 0.03, y, 0.16, WETC, { cut: 0.8 }); } }
    m.box(at(s.p[0], top + 0.08, s.p[2]), x + 0.14, 0.08, z + 0.02, { ...CONC, tint: [0.6, 0.65, 0.64] }); if (lintel) for (const e of [-1, 1]) m.beam(V(s.p[0] + e * 0.225, 2.67, s.p[2] - z), V(s.p[0] + e * 0.225, 2.67, s.p[2] + z), 0.10, 0.04, V(e, 0, 0), HAZARD);
  }
  keep(m);
}
/** Bars with nothing under them but two beams. */
function grate(w: WorldShape, s: SolidInit, keep: Keep) {
  const m = new Mold(), [hx, hy, hz] = s.half, [x, , z] = s.p, top = s.p[1] + hy, y = top - 0.03, side = Math.sign(z - CREST_Z);
  for (let a = -hx + 0.05; a < hx; a += 0.105) m.box(at(x + a, y, z), 0.011, 0.028, hz, GRATE, { skip: 'yzZ' });
  for (let a = -hz + 0.22; a < hz; a += 0.44) m.box(at(x, y - 0.004, z + a), hx, 0.022, 0.010, GRATE, { skip: 'yxX' });
  for (const e of [-1, 1]) { m.box(at(x + e * hx, y - 0.02, z), 0.03, 0.05, hz + 0.03, IRON); m.box(at(x, y - 0.02, z + e * hz), hx, 0.05, 0.03, IRON); }
  for (const e of [-0.72, 0, 0.72]) { const px = x + e * hx, foot = z - side * hz * 0.7; m.beam(V(px, y - 0.12, CREST_Z + side * 2.4), V(px, y - 0.12, z + side * hz), 0.10, 0.14, UP, IRON); m.beam(V(px, Math.max(-4.2, heightAt(w, px, foot)) - 0.1, foot), V(px, y - 0.18, z + side * hz * 0.72), 0.10, 0.10, X, IRON); }
  keep(m);
}
/** Guides on both sides of a shutter and the box it rolls up into. */
function frame(m: Mold, p: readonly number[], h: readonly number[], yaw: number) {
  const pose = at(p[0], p[1], p[2], yaw), P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(pose), n = V(0, 0, 1).transformDirection(pose), blast = h[1] > 1.5, top = h[1] * 2, low = p[1] < -1, box = low ? Math.min(0.09, (CAGE.roof - p[1] - top) / 2) : 0.15;
  for (const e of [-1, 1]) for (const f of [-1, 1]) m.beam(P(e * (h[0] - (low ? 0.02 : -0.06)), 0, f * (h[2] + 0.075)), P(e * (h[0] - (low ? 0.02 : -0.06)), top, f * (h[2] + 0.075)), blast ? 0.20 : 0.12, 0.09, n, blast ? HAZARD : IRON);
  m.box(pose.clone().multiply(at(0, top + box, 0)), h[0] + 0.05, box, h[2] + (blast ? 0.10 : 0.16), blast ? HAZARD : IRON);
}

/** A set of three timbers every two metres, except where two passages meet and where other timbers do the work. */
function mine(w: WorldShape, p: Places, r: () => number, keep: Keep) {
  const falls = w.breakables.filter(b => b.kind === 'rockfall'), gates = w.breakables.filter(b => b.kind === 'shutter');
  for (const o of p.ways) {
    const [hx, , hz] = o.room.half, m = new Mold(), R = (x: number, z: number, y: number) => inRoom(o.room, x, z, y), run = R(0, 1, 0).sub(R(0, 0, 0)).normalize(), side = R(1, 0, 0).sub(R(0, 0, 0)).normalize(), meets = (q: THREE.Vector3, room = 0.25) => p.ways.some(a => a !== o && outside(a.room, q.x, q.z) < room), caged = (q: THREE.Vector3) => Math.abs(q.x - CAGE.x) < 3 && Math.abs(q.z - CAGE.z) < CAGE.long + 0.4, away = (q: THREE.Vector3) => falls.every(b => Math.hypot(b.p[0] - q.x, b.p[2] - q.z) > 2.6) && gates.every(b => Math.hypot(b.p[0] - q.x, b.p[2] - q.z) > 0.6);
    for (let z = -hz + 0.5; z < hz; z += 1.95 + r() * 0.5) {
      const mid = R(0, z, 0), a = R(-hx + 0.07, z, 0), b = R(hx - 0.07, z, 0), t = 0.8 + r() * 0.4, k: Look = { ...PROP, tint: times(PROP.tint, t) }; if (caged(mid) || !away(mid) || meets(a) || meets(b)) continue; const slip = (r() - 0.5) * 0.10;
      for (const [q, e] of [[a, -1], [b, 1]] as const) m.beam(q.clone().setY(heightAt(w, q.x, q.z) - 0.05), q.clone().addScaledVector(run, slip * e).setY(o.floor + 2.42), 0.19, 0.16, side, k, r() * 9);
      m.beam(R(-hx, z, o.floor + 2.52), R(hx, z + slip, o.floor + 2.52 - r() * 0.04), 0.21, 0.21, UP, { ...k, lie: false }, r() * 9); // the cap, above every head
      for (const e of [-1, 1]) if (r() < 0.6) m.beam(R(e * (hx - 0.16), z + 0.1, o.floor + 2.02), R(e * (hx - 0.62), z + 0.1, o.floor + 2.44), 0.10, 0.09, run, k, r() * 9);
    }
    // Lagging: a few boards behind the props, where somebody did not trust the wall.
    for (let z = -hz + 1; z < hz - 1; z += 1.2) for (const e of [-1, 1]) { const q = R(e * hx, z, 0); if (r() > 0.34 || caged(q) || meets(q, 1.4) || !away(q)) continue; const y = o.floor + 0.5 + r() * 1.3, l = 0.7 + r() * 0.4; m.beam(R(e * (hx - 0.045), z - l, y), R(e * (hx - 0.045), z + l, y + (r() - 0.5) * 0.12), 0.20, 0.03, side, { ...PROP, tint: times(PROP.tint, 0.65 + r() * 0.5) }, r() * 9); }
    let last: THREE.Vector3 | null = null; for (let z = -hz + 0.6; z < hz; z += 1.1) { const q = R(hx - 0.06, z, o.floor + 2.20 - 0.05 * Math.abs(Math.sin(z * 2.9))), stop = meets(q, 0.1) || caged(q); if (last && !stop) m.beam(last, q, 0.028, 0.028, UP, CABLE); last = stop ? null : q; }
    keep(m, w.indoors.indexOf(o.room));
  }
}
/** Sleepers and two rails, low enough to step over. The trolley's wheels stand 0.31 m to each side (trolley.sculta). */
function rails(w: WorldShape, keep: Keep) {
  for (const line of (w as { rails?: number[][][] }).rails ?? []) for (let i = 0; i + 1 < line.length; i++) {
    const a = V(...(line[i] as [number, number, number])), b = V(...(line[i + 1] as [number, number, number])), d = b.clone().sub(a), len = d.length(); d.normalize(); const n = V(d.z, 0, -d.x), m = new Mold(), on = (s: number, e: number, up: number) => { const q = a.clone().addScaledVector(d, s).addScaledVector(n, e); q.y += up; return q; };
    for (let s = 0.3; s < len; s += 0.66) { const k = 0.7 + 0.5 * Math.abs(Math.sin(s * 7.7)), t = 0.03 * Math.sin(s * 5.1); m.beam(on(s + t, -0.56, 0.018), on(s - t, 0.56, 0.018), 0.19, 0.06, UP, { ...TIE, tint: times(TIE.tint, k) }, s); }
    for (const e of [-1, 1]) for (let s = 0; s < len; s += 5) { const to = Math.min(len + 0.06, s + 5); m.beam(on(s, e * 0.315, 0.052), on(to, e * 0.315, 0.052), 0.10, 0.012, UP, IRON); m.beam(on(s, e * 0.315, 0.078), on(to, e * 0.315, 0.078), 0.048, 0.044, UP, RAIL); }
    keep(m);
  }
}

/** The cage never moves. Its walls are bars where the passage has walls, so rock can run past behind them (Lift.ts); so is its roof. */
function cage(p: Places, w: WorldShape, keep: Keep) {
  const way = p.ways.find(o => outside(o.room, CAGE.x, CAGE.z) < -1); if (!way) return; const m = new Mold(), { x, z, half: H, long: L, floor: y0, roof: y1, bars: B } = CAGE, h = (y1 - y0) / 2, mid = (y0 + y1) / 2, room = w.indoors.indexOf(way.room), BAR: Look = { layer: 'metal', tint: [0.40, 0.44, 0.43], gloss: 0.3 };
  m.sheet(8, 16, (u, v, o) => o.set(x + (u - 0.5) * H * 2, y0 + 0.02, z + (0.5 - v) * L * 2), (u, v) => ({ ...PLATE, tint: times(PLATE.tint, 0.75 + 0.3 * bumps(u * 5, 2, v * 9)) })); for (let k = -3; k <= 3; k++) m.beam(V(x - H, y0 + 0.024, z + k * 1.0), V(x + H, y0 + 0.024, z + k * 1.0), 0.03, 0.012, UP, IRON);
  for (const e of [-1, 1]) {
    const sx = x + e * (H + 0.012), S = V(e, 0, 0); for (const f of [-1, 1]) m.box(at(sx + e * 0.03, mid, z + f * (B + L + 0.02) / 2), 0.04, h, (L - B + 0.02) / 2, PLATE, { cut: 0.7 });
    for (let a = -B + 0.09; a < B; a += 0.135) m.beam(V(sx, y0, z + a), V(sx, y1, z + a), 0.018, 0.018, S, BAR); for (const y of [0.03, 0.62, 1.24, 1.86, 2.48, 2.77]) m.beam(V(sx, y0 + y, z - B), V(sx, y0 + y, z + B), y === 1.24 ? 0.13 : 0.05, 0.035, S, y === 1.24 ? HAZARD : IRON);
    for (const a of [-B, -B / 3, B / 3, B]) m.beam(V(sx - e * 0.01, y0, z + a), V(sx - e * 0.01, y1, z + a), 0.09, 0.07, S, IRON);
    for (const f of [-1, 1]) m.box(at(x + e * (H * 0.98), y1 - 0.05, z), 0.05, 0.06, L, IRON, { skip: f > 0 ? '' : 'xXyYzZ' });
  }
  for (const f of [-1, 1]) m.sheet(8, 4, (u, v, o) => o.set(x + f * (u - 0.5) * -(H + CAGE.deep) * 2, y1 - 0.02 + v * 1.7, z + f * (L - 0.06)), COAL); m.sheet(6, 10, (u, v, o) => o.set(x + (u - 0.5) * (H + CAGE.deep) * 2, y1 + 1.66, z + (v - 0.5) * L * 2), { layer: 'metal', tint: [0.02, 0.02, 0.02] });
  for (let a = -L + 0.2; a < L; a += 0.2) m.beam(V(x - H, y1 + 0.02, z + a), V(x + H, y1 + 0.02, z + a), 0.02, 0.03, UP, BAR); for (const a of [-L + 0.06, -B, 0, B, L - 0.06]) m.beam(V(x - H, y1 - 0.02, z + a), V(x + H, y1 - 0.02, z + a), 0.12, 0.10, UP, IRON); m.beam(V(x, y1 - 0.02, z - L), V(x, y1 - 0.02, z + L), 0.12, 0.08, UP, IRON);
  keep(m, room);
}
/** Concrete round both ends of the mine, on the face of the mounds. */
function portals(keep: Keep) {
  for (const [x, z, f, half] of [[92, -5.72, 1, 1.9], [78, -94.42, -1, 2.0]] as const) { const m = new Mold(), k: Look = { ...CONC, tint: [0.34, 0.42, 0.41] }; m.box(at(x, 0.08, z), half + 0.55, 1.26, 0.16, k, { cut: 0.6 }); m.box(at(x, 1.40, z + f * 0.03), half + 0.65, 0.10, 0.22, WETC); m.beam(V(x - half - 0.2, -1.10, z + f * 0.17), V(x + half + 0.2, -1.10, z + f * 0.17), 0.14, 0.03, V(0, 0, f), HAZARD); keep(m); }
}

// ---------- houses ----------
/** What belongs to one house of the company and hangs on its walls or above every head. */
export function rooms(m: Mold, h: HouseAt): void {
  const [hx, hy, hz] = h.room.half, g = h.ground, top = hy * 2, R = (x: number, y: number, z: number) => inRoom(h.room, x, z, g + y), dir = (x: number, z: number) => inRoom(h.room, x, z).sub(inRoom(h.room, 0, 0)).setY(0).normalize(), floor = (k: Look, cut = 2) => m.sheet(Math.round(hx * cut), Math.round(hz * cut), (u, v, p) => p.copy(R(-hx + u * hx * 2, 0.018, hz - v * hz * 2)), k), pipe = (a: THREE.Vector3, b: THREE.Vector3, t: number, k: Look, up = UP) => { m.beam(a, b, t, t, up, k); const n = Math.floor(a.distanceTo(b) / 2.4); for (let i = 1; i <= n; i++) { const c = a.clone().lerp(b, i / (n + 1)), d = b.clone().sub(a).normalize(); m.beam(c.clone().addScaledVector(d, -0.03), c.clone().addScaledVector(d, 0.03), t * 1.5, t * 1.5, up, k); } };
  const TEAL: Look = { layer: 'metal', tint: [0.20, 0.44, 0.42] }, PALE: Look = { layer: 'concrete', tint: [1.02, 1.14, 1.10] };
  /** Paint up to the shoulder, with a line on top. Skips the openings: [side, from, to] along the wall. */
  const dado = (up: number, k: Look, gaps: readonly (readonly [number, number, number])[]) => { for (let s = 0; s < 4; s++) { const half = s % 2 ? hz : hx, w = (a: number, y: number, d: number) => s === 0 ? R(a, y, hz - d) : s === 1 ? R(hx - d, y, a) : s === 2 ? R(a, y, -hz + d) : R(-hx + d, y, a), n = s === 0 ? dir(0, -1) : s === 1 ? dir(-1, 0) : s === 2 ? dir(0, 1) : dir(1, 0); let from = -half; for (const [, a, b] of [...gaps.filter(o => o[0] === s).sort((p, q) => p[1] - q[1]), [s, half, half] as const]) { if (a - from > 0.05) { m.beam(w((from + a) / 2, 0.02, 0.006), w((from + a) / 2, up, 0.006), a - from, 0.012, n, k); m.beam(w(from, up, 0.012), w(a, up, 0.012), 0.035, 0.022, n, { ...IRON, tint: [0.10, 0.12, 0.12] }); } from = b; } } };
  if (h.kind === 'company' || h.kind === 'foreman') { floor({ layer: 'timber', tint: [0.62, 0.55, 0.46], lie: true }); m.beam(R(-hx * 0.5, top + 0.2, 0), R(-hx * 0.5, top + 0.2, 0.01), 0.1, 0.1, UP, IRON); }
  else if (h.kind === 'morgue') {
    floor({ layer: 'concrete', tint: [0.70, 0.86, 0.82], gloss: 0.42 }); dado(1.45, { layer: 'concrete', tint: [0.42, 0.78, 0.74], gloss: 0.45 }, [[2, -0.5, 1.5], [1, -3.6, -2.4], [3, -3.6, -2.4], [1, 2.4, 3.6]]);
    m.beam(R(0, 0.022, -hz + 0.4), R(0, 0.022, hz - 0.4), 0.16, 0.01, UP, { layer: 'metal', tint: [0.05, 0.05, 0.05] }); // the drain
    m.beam(R(-2.0, 2.42, -hz + 0.62), R(3.0, 2.42, -hz + 0.62), 0.05, 0.05, UP, IRON); m.beam(R(-hx, 2.42, -1.2), R(hx, 2.42, -1.2), 0.05, 0.05, UP, IRON); // curtain rails
    const wood: Look = { layer: 'timber', tint: [0.24, 0.19, 0.16] }; m.beam(R(0, 2.05, hz - 0.05), R(0, 3.75, hz - 0.05), 0.16, 0.10, dir(0, -1), wood); m.beam(R(-0.55, 3.22, hz - 0.055), R(0.55, 3.22, hz - 0.055), 0.16, 0.10, dir(0, -1), wood); // it was a chapel first
    m.beam(R(0, top + 3.2, -hz - 0.1), R(0, top + 4.5, -hz - 0.1), 0.12, 0.12, X, IRON); m.beam(R(-0.42, top + 4.05, -hz - 0.1), R(0.42, top + 4.05, -hz - 0.1), 0.12, 0.12, UP, IRON);
  } else if (h.kind === 'security') {
    floor({ layer: 'concrete', tint: [0.46, 0.56, 0.55], gloss: 0.3 }); dado(1.2, { layer: 'concrete', tint: [0.36, 0.66, 0.64], gloss: 0.3 }, [[2, -0.05, 1.05], [2, -3.0, -1.8], [1, -1.05, 0.05]]);
    pipe(R(-hx + 0.09, 2.55, -hz), R(-hx + 0.09, 2.55, hz), 0.09, IRON); for (const x of [-0.6, 1.0]) m.beam(R(x, 2.06, hz - 0.03), R(x, 2.95, hz - 0.03), 0.05, 0.04, dir(0, -1), CABLE);
  } else if (h.kind === 'hall') {
    floor({ layer: 'concrete', tint: [0.60, 0.68, 0.66], gloss: 0.38 }, 1.6); dado(1.9, { layer: 'concrete', tint: [0.30, 0.62, 0.60], gloss: 0.35 }, [[0, -1.1, 2.1], [2, -1.1, 2.1], [3, 3.95, 5.05], [1, -0.6, 0.6], [1, 5.4, 6.6]]);
    // Walkways marked on the floor, piers, a crane that will not lift anything again, pipes.
    for (const e of [-1, 1]) for (const x of [2.55, 2.70]) m.beam(R(e * x, 0.022, -hz + 0.5), R(e * x, 0.022, hz - 0.5), 0.07, 0.008, UP, { layer: 'canvas', tint: [0.75, 0.52, 0.07] });
    for (const z of [-7.4, -2.6, 2.2, 7.6]) for (const e of [-1, 1]) m.box(at(0, 0, 0, h.room.yaw).setPosition(R(e * (hx - 0.05), hy, z)), 0.05, hy, 0.24, PALE, { cut: 0.9 });
    for (const e of [-1, 1]) { m.beam(R(e * (hx - 0.28), 5.55, -hz), R(e * (hx - 0.28), 5.55, hz), 0.24, 0.34, UP, IRON); m.beam(R(e * (hx - 0.28), 5.76, -hz), R(e * (hx - 0.28), 5.76, hz), 0.06, 0.07, UP, RAIL); }
    for (const z of [-3.9, -3.1]) m.beam(R(-hx + 0.3, 5.98, z), R(hx - 0.3, 5.98, z), 0.20, 0.42, UP, { layer: 'caution', tint: [0.72, 0.72, 0.72] }); m.box(at(0, 0, 0, h.room.yaw).setPosition(R(3.3, 6.05, -3.5)), 0.55, 0.30, 0.52, TEAL); m.beam(R(3.3, 3.55, -3.5), R(3.3, 5.8, -3.5), 0.03, 0.03, X, CABLE); m.box(at(0, 0, 0, h.room.yaw).setPosition(R(3.3, 3.42, -3.5)), 0.10, 0.16, 0.05, { layer: 'caution', tint: [0.8, 0.8, 0.8] });
    for (const [y, t] of [[2.75, 0.22], [3.08, 0.14]]) { pipe(R(-hx + 0.22, y, -hz), R(-hx + 0.22, y, hz), t, TEAL); } pipe(R(hx - 0.20, 4.4, -hz), R(hx - 0.20, 4.4, hz), 0.16, IRON);
    for (const z of [-6.4, 0, 6.4]) { pipe(R(0, 2.64, z + 0.6), R(0, top - 0.2, z + 0.6), 0.26, TEAL, X); m.beam(R(hx - 0.07, 1.75, z), R(hx - 0.07, 5.3, z), 0.05, 0.05, dir(-1, 0), CABLE); }
    for (const s of [-1, 1]) for (const f of [0.04, -0.28]) for (const x of [-1.1, 2.1]) m.beam(R(x, 0, s * (hz - f)), R(x, 2.84, s * (hz - f)), 0.16, 0.06, dir(0, 1), { layer: 'caution', tint: [0.85, 0.85, 0.85] }); for (const s of [-1, 1]) for (const f of [0.04, -0.28]) m.beam(R(-1.2, 2.88, s * (hz - f)), R(2.2, 2.88, s * (hz - f)), 0.16, 0.06, dir(0, 1), { layer: 'caution', tint: [0.85, 0.85, 0.85] });
  } else if (h.kind === 'post') { floor({ layer: 'concrete', tint: [0.58, 0.60, 0.58], gloss: 0.3 }); pipe(R(-hx + 0.08, 0.1, -1.9), R(-hx + 0.08, 2.5, -1.9), 0.10, IRON, X); }
  else if (h.kind === 'bunker') {
    floor({ layer: 'concrete', tint: [0.52, 0.55, 0.54], gloss: 0.2 }); for (const x of [-1.5, 1.5]) m.beam(R(x, 0.022, -hz), R(x, 0.022, hz), 0.10, 0.008, UP, { layer: 'canvas', tint: [0.75, 0.52, 0.07] });
    // The far wall is a gate as well, one size larger, and it has not been opened in years.
    m.box(at(0, 0, 0, h.room.yaw).setPosition(R(0, 1.75, hz - 0.03)), 2.6, 1.75, 0.03, { layer: 'metal', tint: [0.20, 0.25, 0.25] }, { cut: 0.9 }); for (const x of [-2.6, -1.3, 0, 1.3, 2.6]) m.beam(R(x, 0, hz - 0.08), R(x, 3.5, hz - 0.08), 0.18, 0.06, dir(0, -1), IRON); for (const y of [0.1, 1.2, 2.3, 3.45]) m.beam(R(-2.65, y, hz - 0.09), R(2.65, y, hz - 0.09), 0.16, 0.05, dir(0, -1), y === 1.2 ? HAZARD : IRON);
    for (const z of [-4, 0, 4]) for (const e of [-1, 1]) m.box(at(0, 0, 0, h.room.yaw).setPosition(R(e * (hx - 0.05), hy, z)), 0.05, hy, 0.22, PALE, { cut: 0.9 });
  }
}
/** Rock along a passage. Between the gates of the lift it is missing. */
export function strata(p: THREE.Vector3) { const v = Math.abs(bumps(p.x * 0.5, p.y * 1.9 + p.x * 0.35, p.z * 0.5)); return 0.70 + 0.42 * bumps(p.x * 1.1, p.y * 1.3, p.z * 1.1) + (v < 0.07 ? 0.5 : 0); }
