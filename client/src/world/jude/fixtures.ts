// What stands and hangs in St. Jude and never moves: frames, desk, drawers, furnace, boilers, generator, altar, catwalk, pipes,
// cameras, red lamps, and what was spilled. A thing with a collider fills it; without one it lies flat, clings to a wall within a
// hand's breadth or hangs over every head.
import * as THREE from 'three';
import type { Look, Mold } from '../Mold';
import { rng } from '../terrain';
import { CORE, DARK, DEEP, FLOOD0, RUST, STEEL, TRIM, WALK, type Plan } from './plan';
import { at, BLACK, BLOOD, blot, BONE, CHROME, COPPER, hand, IRON, L, lathe, lit, OLD, pipe, runs, strokes, times, UP, V, WHITE } from './make';
import type { Site, Slab } from './Site';

const CAUTION = L('caution', 0.95, 0.85, 0.5), FLOOR = 0.03, HALF = Math.PI / 2;
const mul = (a: THREE.Matrix4, x: number, y: number, z: number, yaw = 0, pitch = 0, roll = 0) => a.clone().multiply(at(x, y, z, yaw, pitch, roll));
/** The plane of a screen, turned a little towards whoever stands between the two. */
export function screenPose(plan: Plan, i: 0 | 1): THREE.Matrix4 { const l = plan.one(i ? 'screen_b' : 'screen_a'), e = Math.sign(l?.p[0] ?? (i ? -1 : 1)); return at(l?.p[0] ?? e * 0.95, l?.p[1] ?? CORE + 1.3, (l?.p[2] ?? 4.35) + 0.06, Math.PI + e * 0.2); }

export function fixtures(site: Site) {
  const r = rng(site.w.seed ^ 0x51de);
  frames(site); booth(site); morgue(site, r); crematorium(site, r); isolation(site, r); ward(site, r); baths(site, r); boilers(site); vault(site); basement(site, r); eyes(site); roofs(site);
}

// ---------- openings ----------
function frames(site: Site) {
  const { w } = site, holes: [number, number, number, number, number, number, number][] = w.breakables.flatMap(b => b.kind === 'drum' ? [] : [[b.p[0], b.p[1], b.p[2], b.yaw, b.half[0], b.half[1] * 2, b.kind === 'shutter' ? b.half[1] > 1.5 ? 2 : 1 : 0]]);
  holes.push([0, 0, 45.75, 0, 1.5, 2.6, 0], [8.25, 0, 38.5, HALF, 1.5, 2.6, 0], [61.75, 0, 0, HALF, 1.5, 2.6, 0], [0, 0, -45.75, 0, 1.5, 2.55, 0], [-50.5, 0, 4.12, 0, 1, 2.4, 1]);
  for (const [x, y, z, yaw, half, top, kind] of holes) for (const e of [0, Math.PI]) {
    const base = at(x, y, z, yaw + e), side = V(half + 0.12, top / 2, 0).applyMatrix4(base), n = V(0, 0, 1).transformDirection(base); let d = 0, seen = false; const p = V();
    for (let k = 0.02; k < 0.62; k += 0.02) { if (site.solid(p.copy(side).addScaledVector(n, k))) { d = k; seen = true; } else if (seen && k - d > 0.05) break; } if (!seen) continue; d += 0.02;
    const m = site.mold(site.wingAt(x + n.x * (d + 0.2), y + 0.5, z + n.z * (d + 0.2))), W = kind === 2 ? 0.17 : 0.07, T = kind === 2 ? 0.05 : 0.018, k = kind === 2 ? CAUTION : kind ? RUST : L('metal', 0.34, 0.38, 0.34), low = y > 0.3;
    for (const s of [-1, 1]) m.box(mul(base, s * (half + W), top / 2, d + T - 0.01), W, top / 2, T, k, { skip: 'z', cut: 0.8 }); m.box(mul(base, 0, top + W, d + T - 0.01), half + W * 2, W, T, k, { skip: 'z', cut: 0.8 }); if (low) m.box(mul(base, 0, -0.04, d + 0.03), half + 0.12, 0.03, 0.045, TRIM);
    if (kind === 2) { for (const s of [-1, 1]) for (let i = 0; i < 5; i++) lathe(m, mul(base, s * (half + 0.27), 0.35 + i * 0.65, d + 0.085, 0, HALF), [[0.028, 0], [0.024, 0.02], [0, 0.026]], 6, IRON); m.box(mul(base, 0, top + 0.5, d + 0.06), half + 0.3, 0.13, 0.08, DARK); }
  }
  // The letter of a wing, a metre high, over its door: what the voice on the radio calls it by.
  for (let k = 0; k < 4; k++) { const b = site.plan.one(`blast_${k}`); if (!b) continue; const base = at(b.p[0], 5.1, b.p[2], b.yaw + Math.PI).multiply(at(0, 0, 0.375)); stencil(site.mold('hub'), base, 'ABCD'[k], 1.1, WHITE); }
}
/** Painted on the plane of `base`, seen from its +z. */
function stencil(m: Mold, base: THREE.Matrix4, text: string, size: number, k: Look) { for (const [x, y, w, h] of strokes(text)) { const P = (a: number, b: number) => V((x + a * w / 2) * size, (y + b * h / 2) * size, 0).applyMatrix4(base); m.quad(P(-1, -1), P(1, -1), P(1, 1), P(-1, 1), k); } }

// ---------- the booth ----------
function booth(site: Site) {
  const m = site.mold('hub'), glow = site.mold('hub', 0), P = site.plan, paint = L('metal', 0.27, 0.34, 0.29, 0.2), half = 2.9;
  for (let k = 0; k < 8; k++) { const l = P.one(`pane_${k}`); if (!l) continue; const b = at(l.p[0], l.p[1], l.p[2], l.yaw); for (const x of [-half, -half / 3, half / 3, half]) m.box(mul(b, x, 0, 0), 0.035, 1.15, 0.075, DARK, { skip: 'yY', cut: 0.8 }); for (const y of [-1.12, 1.12]) m.box(mul(b, 0, y, 0), half, 0.035, 0.075, DARK, { cut: 1 }); m.box(mul(b, 0, -1.17, -0.17), half, 0.02, 0.06, paint, { cut: 1 }); }
  // The desk: steel, scratched, with the two sets on it.
  for (const s of site.of('desk')) {
    const [x, y, z] = s.s.p, [hx, hy, hz] = s.s.half, top = y + hy; m.box(at(x, top - 0.025, z), hx, 0.025, hz, L('timber', 0.40, 0.30, 0.22, 0.3), { cut: 0.5 }); m.box(at(x, y - 0.02, z + 0.02), hx - 0.03, hy - 0.03, hz - 0.03, paint, { cut: 0.5 });
    for (const e of [-1.45, -0.72, 0.72, 1.45]) for (let i = 0; i < 3; i++) { m.box(at(x + e, y - 0.27 + i * 0.27, z - hz + 0.012), 0.33, 0.12, 0.012, times(paint, 1.25)); m.box(at(x + e, y - 0.23 + i * 0.27, z - hz - 0.006), 0.07, 0.008, 0.012, CHROME); }
    // Sixteen keys for sixteen cameras, and their little lamps.
    for (const e of [-1, 1]) { const b = at(x + e * 0.95, top + 0.03, z - 0.27, Math.PI, -0.3); m.box(b, 0.42, 0.018, 0.09, BLACK); for (let i = 0; i < 8; i++) { m.box(mul(b, -0.35 + i * 0.1, 0.026, 0.02), 0.034, 0.012, 0.03, L('plaster', 0.62, 0.58, 0.46)); glow.box(mul(b, -0.35 + i * 0.1, 0.021, -0.05), 0.01, 0.006, 0.01, i % 5 === 1 ? lit(0, 1.3, 1, 0.12, 0.05) : lit(0, 1.0, 0.35, 1, 0.35)); } }
    m.quad(...flat(at(x + 1.62, top + 0.004, z - 0.12, 0.3), 0.15, 0.21), WHITE); m.quad(...flat(at(x + 1.5, top + 0.007, z - 0.16, -0.2), 0.15, 0.21), times(WHITE, 0.85)); lathe(m, at(x - 1.83, top, z - 0.2), [[0.036, 0], [0.042, 0.09], [0.036, 0.09], [0.032, 0.02], [0, 0.02]], 10, L('plaster', 0.72, 0.70, 0.62, 0.5), { smooth: false });
    hand(m, at(x + 0.36, top + 0.004, z - 0.28, 0.3), BLOOD, 0.13, 4); runs(m, mul(at(x + 0.38, top, z - hz - 0.004), 0, 0, 0, 0, HALF), 0.12, 0.4, 4, BLOOD, rng(9));
    // Voltmeter between them.
    m.box(at(x, top + 0.42, z + 0.28), 0.15, 0.13, 0.07, BLACK); for (const e of [-0.1, 0.1]) m.box(at(x + e, top + 0.14, z + 0.28), 0.015, 0.15, 0.02, IRON); glow.quad(...face(at(x, top + 0.42, z + 0.208, Math.PI), 0.125, 0.105), lit(0, 0.05, 1, 0.80, 0.50)); m.beam(V(x, top + 0.36, z + 0.204), V(x + 0.06, top + 0.49, z + 0.204), 0.008, 0.003, V(0, 0, -1), BLACK);
  }
  for (const e of [0, 1] as const) { // The housings: a mask round the picture, a case that narrows to the neck of the tube.
    const b = screenPose(P, e), w = 0.56, h = 0.315, k = L('metal', 0.62, 0.57, 0.44, 0.15), O = [w + 0.08, h + 0.08];
    const q = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(b); for (const [i, [ax, ay, bx, by]] of ([[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]] as const).entries()) {
      m.quad(q(ax * O[0], ay * O[1], 0.035), q(bx * O[0], by * O[1], 0.035), q(bx * w, by * h, 0.028), q(ax * w, ay * h, 0.028), times(k, i === 2 ? 1.1 : 0.9)); m.quad(q(ax * w, ay * h, 0.028), q(bx * w, by * h, 0.028), q(bx * w, by * h, -0.01), q(ax * w, ay * h, -0.01), BLACK);
      m.quad(q(bx * O[0], by * O[1], 0.035), q(ax * O[0], ay * O[1], 0.035), q(ax * O[0], ay * O[1], -0.16), q(bx * O[0], by * O[1], -0.16), k); m.quad(q(bx * O[0], by * O[1], -0.16), q(ax * O[0], ay * O[1], -0.16), q(ax * 0.3, ay * 0.22 - 0.04, -0.34), q(bx * 0.3, by * 0.22 - 0.04, -0.34), times(k, 0.8)); }
    m.quad(q(0.3, -0.26, -0.34), q(-0.3, -0.26, -0.34), q(-0.3, 0.18, -0.34), q(0.3, 0.18, -0.34), BLACK); for (let i = 0; i < 3; i++) lathe(m, b.clone().multiply(at(0.3 + i * 0.09, -h - 0.042, 0.033, 0, HALF)), [[0.018, 0], [0.016, 0.02], [0, 0.021]], 8, BLACK);
  }
  const tel = P.one('phone'); if (tel) { // Bakelite, older than the desk. Its handset lies in Props.ts, for it does not always lie still.
    const b = at(tel.p[0], tel.p[1], tel.p[2], tel.yaw), bak = L('concrete', 0.035, 0.035, 0.038, 0.85), P0 = [0.095, 0.085, 0.045], q = (e: number, h: number, d: number) => V(e, h, d).applyMatrix4(b); const line = [[P0[1], 0], [P0[1], 0.022], [0.012, 0.095], [-0.05, 0.095], [-P0[1], 0.02], [-P0[1], 0]] as const, wide = [0.095, 0.095, 0.06, 0.06, 0.095, 0.095];
    for (let i = 1; i < line.length; i++) m.quad(q(-wide[i - 1], line[i - 1][1], line[i - 1][0]), q(wide[i - 1], line[i - 1][1], line[i - 1][0]), q(wide[i], line[i][1], line[i][0]), q(-wide[i], line[i][1], line[i][0]), bak); for (const e of [-1, 1]) { for (let i = 2; i < line.length; i++) { const A = q(e * wide[0], 0, 0), B = q(e * wide[i - 1], line[i - 1][1], line[i - 1][0]), C = q(e * wide[i], line[i][1], line[i][0]); if (e > 0) m.tri(A, B, C, bak); else m.tri(A, C, B, bak); } for (const d of [-0.045, 0.008]) m.box(mul(b, e * 0.05, 0.11, d), 0.010, 0.018, 0.007, bak); }
    const dial = mul(b, 0, 0.0615, 0.0515, 0, 0.785); lathe(m, dial, [[0.05, 0], [0.05, 0.006], [0.016, 0.009], [0, 0.009]], 18, v => v > 0.7 ? WHITE : CHROME, { smooth: false }); for (let i = 0; i < 10; i++) { const a = -0.6 + i * 0.5; blot(m, dial.clone().multiply(at(Math.cos(a) * 0.036, 0.0088, Math.sin(a) * 0.036)), 0.0072, 0.0072, BLACK, 1, 0); }
    pipe(m, [q(0.09, 0.012, -0.05), q(0.16, 0.008, -0.12), q(0.13, 0.008, -0.3)], 0.004, BLACK, { sides: 5, collar: false }); }
  // Cables from the sets and conduits up to the roof, a rack of dead relays on the back wall's parapet.
  for (const e of [-1, 1]) pipe(m, [V(e * 2.4, CORE + 0.93, 6.82), V(e * 2.4, CORE + 3.68, 6.82), V(e * 2.4, CORE + 3.68, 1)], 0.025, IRON, { sides: 6 }); pipe(m, [V(-4.6, 6.12, 0.98), V(-4.6, 6.12, 4.2), V(-4.1, 6.12, 4.1)], 0.14, times(STEEL, 0.6), { sides: 8 });
  const d = P.one('dumbwaiter'); if (d) { const b = at(d.p[0], d.p[1] + 0.47, d.p[2], d.yaw), back = site.wallBehind([d.p[0], d.p[1] + 0.47, d.p[2]], d.yaw); for (const x of [-0.42, 0.42]) m.box(mul(b, x, 0, 0.03 - back), 0.045, 0.45, 0.035, RUST); for (const y of [-0.41, 0.41]) m.box(mul(b, 0, y, 0.03 - back), 0.42, 0.04, 0.035, RUST); m.box(mul(b, 0, 0, 0.006 - back), 0.4, 0.4, 0.004, BLACK); runs(m, mul(b, 0, -0.33, 0.052 - back, 0, HALF), 0.5, 0.16, 7, OLD, rng(3)); }
  const v = P.one('vent'); if (v) m.quad(...face(at(v.p[0], 6.192, v.p[2]).multiply(at(0, 0, 0, 0, HALF)), 0.4, 0.4), BLACK);
  // Rods that hold the tubes of the hall: its ceiling is far above them.
  for (const l of P.lamps) if (l.wing < 0 && l.kind === 'tube' && l.circuit) for (const e of [-0.5, 0.5]) { const a = Math.atan2(l.p.x, l.p.z) + HALF, x = l.p.x + Math.sin(a) * e, z = l.p.z + Math.cos(a) * e; m.beam(V(x, l.p.y + 0.06, z), V(x, 8.4, z), 0.012, 0.012, V(1, 0, 0), IRON); }
  for (const e of [-1, 1]) { pipe(m, [V(e * 16.7, 7.4, -16.8), V(e * 16.7, 7.4, 16.8)], 0.16, times(STEEL, 0.55)); pipe(m, [V(e * 16.75, 6.9, -16.8), V(e * 16.75, 6.9, 16.8)], 0.07, COPPER); }
  // Somebody was dragged to the ramp and did not go quietly.
  const y = FLOOR, R = rng(77); blot(m, at(9.8, y, -13.2), 0.7, 0.5, BLOOD, 3); for (let i = 0; i < 9; i++) blot(m, at(9.4 - i * 0.55 + R() * 0.2, y + i * 0.0004, -13 + i * 0.12), 0.34, 0.12 + R() * 0.08, i % 3 ? OLD : BLOOD, i * 3.7, 0.5); hand(m, at(-3.3, 1.35, 17, 0, -HALF).multiply(at(0, 0, 0)), OLD, 0.4, 8);
  for (const [x, z, s] of [[-11, -9, 0.6], [12, 9, 0.5], [2.6, 14.6, 0.45], [-14.2, 1.1, 0.7]] as const) blot(m, at(x, y, z), s, s * 0.7, OLD, x);
}
const flat = (b: THREE.Matrix4, hx: number, hz: number) => [V(-hx, 0, hz), V(hx, 0, hz), V(hx, 0, -hz), V(-hx, 0, -hz)].map(p => p.applyMatrix4(b)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
const face = (b: THREE.Matrix4, hx: number, hy: number) => [V(-hx, -hy, 0), V(hx, -hy, 0), V(hx, hy, 0), V(-hx, hy, 0)].map(p => p.applyMatrix4(b)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];

// ---------- wing A ----------
function morgue(site: Site, r: () => number) {
  const m = site.mold('a'), y = FLOOR, tags = site.w.interacts.find(t => t.kind === 'note' && t.key === 'jude_tags'); if (tags) { // The register: a board on a nail, more sheets than it was made for, a pencil on a string. The loose page on the shelf under it is Landmarks.ts'.
    const b = at(tags.p[0], tags.p[1] + 0.36, tags.p[2], tags.yaw).multiply(at(0, 0, -site.wallBehind(tags.p, tags.yaw))), wood = L('timber', 0.44, 0.30, 0.19, 0.25), brass = L('metal', 0.60, 0.50, 0.28, 0.5); m.box(mul(b, 0, 0, 0.0015), 0.155, 0.215, 0.0015, wood); for (const e of [-1, 1]) { m.box(mul(b, e * 0.158, 0, 0.007), 0.006, 0.221, 0.007, wood); m.box(mul(b, 0, e * 0.218, 0.007), 0.164, 0.006, 0.007, wood); }
    for (let i = 0; i < 4; i++) m.box(mul(b, 0.002 * i - 0.003, -0.018, 0.005 + i * 0.002, 0, 0, 0.012 * (i - 1.5)), 0.125, 0.178, 0.0008, times(WHITE, 0.8 + i * 0.06)); for (let i = 0; i < 20; i++) { const h = 0.145 - i * 0.0162, w = 0.05 + r() * 0.045, gone = i === 2 || i === 6 || i === 13; m.box(mul(b, -0.104, h, 0.0128), 0.008, 0.0042, 0.0003, BLACK); if (!gone) m.box(mul(b, -0.085 + w, h, 0.0128), w, 0.0026, 0.0003, times(BLACK, 3)); else m.box(mul(b, -0.01, h, 0.0132, 0, 0, 0.03), 0.09, 0.003, 0.0003, BLOOD); }
    m.box(mul(b, 0, 0.196, 0.016), 0.062, 0.016, 0.009, brass); m.box(mul(b, 0, 0.176, 0.021, 0, 0.35), 0.056, 0.012, 0.0025, brass); m.beam(V(-0.08, 0.22, 0.008).applyMatrix4(b), V(0, 0.30, 0.008).applyMatrix4(b), 0.004, 0.004, UP, BLACK); m.beam(V(0.08, 0.22, 0.008).applyMatrix4(b), V(0, 0.30, 0.008).applyMatrix4(b), 0.004, 0.004, UP, BLACK); lathe(m, mul(b, 0, 0.30, 0, 0, HALF), [[0.007, 0], [0.007, 0.02], [0.011, 0.02], [0, 0.024]], 6, IRON);
    m.beam(V(0.15, -0.2, 0.012).applyMatrix4(b), V(0.17, -0.40, 0.012).applyMatrix4(b), 0.003, 0.003, UP, BLACK); m.beam(V(0.17, -0.40, 0.012).applyMatrix4(b), V(0.176, -0.52, 0.012).applyMatrix4(b), 0.008, 0.008, UP, L('timber', 0.75, 0.52, 0.12)); hand(m, mul(b, 0.31, -0.02, 0.002, 0, HALF), OLD, 0.3, 11); }
  const bank = site.plan.one('drawers');
  if (bank) { // Four rows of sixteen. Two did not shut, and what keeps one of them open has nails.
    const b = at(bank.p[0], 0, 58, Math.PI), door = L('metal', 0.60, 0.63, 0.62, 0.45); m.box(mul(b, 0, 1.62, 0.012), 7.1, 1.55, 0.012, times(DARK, 0.8), { skip: 'z', cut: 1.2 });
    for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) {
      const ajar = (i === 5 && j === 1) || (i === 11 && j === 2) ? 0.075 : 0, c = mul(b, -6.56 + i * 0.875, 0.5 + j * 0.75, 0.03 + ajar, 0, 0, 0), k = times(door, 0.72 + r() * 0.4); m.box(c, 0.405, 0.345, 0.024, k, { skip: ajar ? '' : 'z' });
      m.box(mul(c, 0, 0, 0.026), 0.36, 0.30, 0.004, times(k, 0.86), { skip: 'z' }); m.box(mul(c, 0.24, -0.02, 0.06), 0.014, 0.10, 0.012, CHROME); for (const e of [-0.09, 0.07]) m.box(mul(c, 0.24, e, 0.04), 0.012, 0.012, 0.016, CHROME); m.box(mul(c, -0.12, 0.14, 0.032), 0.07, 0.04, 0.002, r() < 0.8 ? WHITE : OLD); for (const e of [-0.2, 0.2]) m.box(mul(c, -0.395, e, 0.032), 0.012, 0.04, 0.014, IRON);
      if (ajar) { for (const x of [-1, 1]) m.box(mul(c, x * 0.39, 0, -0.05), 0.008, 0.33, 0.04, BLACK); if (i === 5) { for (let f = 0; f < 4; f++) { lathe(m, mul(c, -0.10 + f * 0.024, 0.352, 0.018 + (f % 2) * 0.004, 0, HALF * 1.12), [[0, -0.05], [0.0095, -0.045], [0.010, 0.02], [0.0075, 0.045], [0, 0.05]], 6, L('plaster', 0.60, 0.58, 0.48, 0.3)); } runs(m, mul(c, -0.06, 0.32, 0.034, 0, HALF), 0.1, 0.5, 5, BLOOD, r); } }
      else if (r() < 0.10) runs(m, mul(c, -0.1 + r() * 0.2, -0.33, 0.027, 0, HALF), 0.3, 0.5 * (j ? 1 : 0.3), 4, r() < 0.5 ? OLD : BLOOD, r);
    }
    blot(m, at(1.9, y, 57.2), 0.5, 0.42, BLOOD, 12); blot(m, at(-2.9, y, 57.4), 0.35, 0.22, OLD, 5);
  }
  for (const s of site.of('cabinet')) { // Open at the front behind the glass: shelves the jars stand on.
    const [x, , z] = s.s.p, b = at(x, 0, z, x < 0 ? HALF : -HALF), k = L('concrete', 0.62, 0.72, 0.62, 0.3); m.box(mul(b, 0, 1, -0.285), 1.1, 1, 0.015, k, { cut: 0.8 }); for (const e of [-1, 1]) m.box(mul(b, e * 1.085, 1, 0), 0.015, 1, 0.3, k, { cut: 0.8 }); for (const h of [0.05, 0.58, 1.06, 1.54, 1.98]) m.box(mul(b, 0, h, -0.005), 1.07, h < 0.1 ? 0.05 : 0.012, 0.285, k, { cut: 0.8 }); for (const e of [-1.05, 0, 1.05]) m.box(mul(b, e, 1.02, 0.288), 0.028, 0.95, 0.012, k); m.box(mul(b, 0.07, 1.0, 0.31), 0.01, 0.09, 0.01, CHROME);
  }
  // Drains with what did not go down them.
  for (const [x, z] of [[0, 24], [0, 29.5], [0, 34.8], [-2, 52.5], [4, 52]] as const) { m.quad(...flat(at(x, y - 0.002, z), 0.24, 0.24), BLACK); for (let i = -3; i <= 3; i++) m.box(at(x + i * 0.065, y + 0.002, z), 0.012, 0.005, 0.24, STEEL); m.box(at(x, y + 0.001, z + 0.25), 0.27, 0.006, 0.018, STEEL); m.box(at(x, y + 0.001, z - 0.25), 0.27, 0.006, 0.018, STEEL); blot(m, at(x + 0.34, y - 0.0035, z - 0.1), 0.5, 0.3, r() < 0.6 ? OLD : BLOOD, x + z, 0.6); }
  const marks = [...site.plan.marks.entries()].filter(([k]) => k.startsWith('body_')).map(([, l]) => l[0]);
  for (const [i, l] of marks.entries()) { if (r() < 0.75) blot(m, at(l.p[0] + (r() - 0.5) * 0.7, y + 0.0006 * (i % 5), l.p[2] + (r() - 0.5) * 1.4, r() * 3), 0.22 + r() * 0.42, 0.16 + r() * 0.3, r() < 0.45 ? BLOOD : OLD, i * 1.7, 0.45); if (r() < 0.5) for (let e = 0; e < 5; e++) blot(m, at(l.p[0] + (r() - 0.5) * 2.2, y + 0.003, l.p[2] + (r() - 0.5) * 2.4), 0.02 + r() * 0.05, 0.02 + r() * 0.04, BLOOD, e + i, 0.3); }
  for (const e of [-1, 1]) { pipe(m, [V(e * 7.8, 3.9, 17.6), V(e * 7.8, 3.9, 45.4)], 0.09, times(STEEL, 0.75)); pipe(m, [V(e * 7.85, 3.65, 17.6), V(e * 7.85, 3.65, 45.4)], 0.045, COPPER); }
  m.box(at(0, 4.16, 31.5), 0.42, 0.2, 13.9, L('metal', 0.46, 0.48, 0.47), { cut: 1.2 }); for (let z = 19; z < 45; z += 2.6) m.box(at(0, 4.16, z), 0.45, 0.225, 0.025, STEEL);
  // The rail the hooks of the cold room run on, and prints on the way out.
  for (const x of [-5, -1.6, 1.8, 5.2]) m.box(at(x, 3.7, 52), 0.03, 0.05, 5.95, RUST, { cut: 1.5 });
  hand(m, mul(at(-1.62, 1.3, 45.49, Math.PI), 0, 0, 0, 0, HALF), BLOOD, 0.45, 1); hand(m, mul(at(-1.8, 1.05, 45.49, Math.PI), 0, 0, 0, 0, HALF), BLOOD, 0.3, 2); hand(m, mul(at(7.988, 1.2, 36.4, -HALF), 0, 0, 0, 0, HALF), OLD, 0.5, 3); runs(m, mul(at(-7.985, 2.2, 29.6, HALF), 0, 0, 0, 0, HALF), 1.6, 1.5, 14, OLD, r);
}
function crematorium(site: Site, r: () => number) {
  const m = site.mold('a'), y = FLOOR; for (const s of site.of('furnace')) {
    const [x, , z] = s.s.p, [hx, , hz] = s.s.half, f = x - hx, b = at(f, 0, z, -HALF), brick = L('brick', 0.46, 0.34, 0.30), soot = L('brick', 0.16, 0.13, 0.12); m.box(at(...s.s.p), hx, 1.4, hz, q => q === 'x' ? null : brick, { cut: 0.6 });
    // The face, built round two mouths.
    const wall = (x0: number, x1: number, y0: number, y1: number, k: Look) => m.box(mul(b, (x0 + x1) / 2, (y0 + y1) / 2, -0.02), (x1 - x0) / 2, (y1 - y0) / 2, 0.02, k, { cut: 0.4 }); for (const e of [-1, 1]) wall(...(e < 0 ? [-2.2, -1.65] : [1.65, 2.2]) as [number, number], 0, 2.8, brick); wall(-0.35, 0.35, 0, 2.8, brick); for (const e of [-1, 1]) { const c = e; wall(c - 0.65, c + 0.65, 0, 0.62, brick); wall(c - 0.65, c + 0.65, 1.62, 2.8, soot); }
    for (const c of [-1, 1]) {
      const open = c < 0, W = 0.65, q = (a: number, h: number, d: number) => V(c + a, h, d).applyMatrix4(b), hot = lit(2, 0.75, 1, 0.30, 0.045), warm = lit(2, 0.35, 1, 0.20, 0.03);
      m.box(mul(b, c, 1.68, 0.03), W + 0.1, 0.06, 0.05, IRON); m.box(mul(b, c, 0.58, 0.03), W + 0.1, 0.045, 0.06, IRON); for (const e of [-1, 1]) m.box(mul(b, c + e * (W + 0.05), 1.12, 0.03), 0.05, 0.55, 0.05, IRON);
      m.quad(q(-W, 0.62, -0.7), q(W, 0.62, -0.7), q(W, 1.62, -0.7), q(-W, 1.62, -0.7), hot); m.quad(q(-W, 0.62, 0), q(W, 0.62, 0), q(W, 0.62, -0.7), q(-W, 0.62, -0.7), lit(2, 0.6, 1, 0.24, 0.035)); m.quad(q(-W, 1.62, -0.7), q(W, 1.62, -0.7), q(W, 1.62, 0), q(-W, 1.62, 0), warm); for (const e of [-1, 1]) m.quad(q(e * W, 0.62, e < 0 ? 0 : -0.7), q(e * W, 0.62, e < 0 ? -0.7 : 0), q(e * W, 1.62, e < 0 ? -0.7 : 0), q(e * W, 1.62, e < 0 ? 0 : -0.7), warm);
      if (open) { for (let i = 0; i < 6; i++) m.box(mul(b, c - 0.5 + i * 0.2, 0.68, -0.3), 0.018, 0.018, 0.3, BLACK); for (let i = 0; i < 6; i++) { const a = 0.18 + 0.03 * Math.sin(i * 1.3); for (const e of [-1, 1]) m.beam(V(c + e * 0.03, 0.74, -0.18 - i * 0.055).applyMatrix4(b), V(c + e * a, 0.95, -0.16 - i * 0.055).applyMatrix4(b), 0.022, 0.018, UP, times(BONE, 0.25)); } lathe(m, mul(b, c + 0.05, 0.72, -0.10), [[0, 0], [0.085, 0.03], [0.10, 0.10], [0.075, 0.18], [0, 0.205]], 9, times(BONE, 0.22)); }
      else { const bars = 7; for (let i = 0; i < bars; i++) m.box(mul(b, c - W + 0.08 + i * (W * 2 - 0.16) / (bars - 1), 1.12, 0.0), 0.05, 0.5, 0.02, times(IRON, 0.6)); m.box(mul(b, c, 1.12, 0.045), W, 0.05, 0.02, IRON); m.box(mul(b, c + 0.4, 1.12, 0.085), 0.03, 0.12, 0.025, CHROME); }
      runs(m, mul(b, c, 0.55, 0.003, 0, HALF), 1.1, 0.5, 9, L('concrete', 0.05, 0.04, 0.035), r);
    }
    m.box(mul(b, 0, 2.72, 0.02), 2.2, 0.06, 0.05, IRON); for (const c of [-1, 1]) { lathe(m, mul(b, c, 2.2, 0, 0, HALF), [[0.12, 0], [0.12, 0.04], [0.09, 0.045], [0, 0.045]], 12, IRON, { smooth: false }); }
    // The flue, and ash as far as they carried it.
    m.box(at(x + 0.2, 3.6, z), 0.55, 0.82, 0.8, soot, { cut: 0.6 }); for (const h of [3.05, 3.9]) m.box(at(x + 0.2, h, z), 0.58, 0.04, 0.83, IRON); blot(m, at(f - 0.5, y, z - 1), 0.5, 0.8, L('ground', 0.42, 0.40, 0.38), 4, 0.5); blot(m, at(f - 0.35, y + 0.001, z + 0.9), 0.3, 0.5, L('ground', 0.30, 0.28, 0.27), 9, 0.5);
    for (const e of [-0.42, 0.42]) m.box(at(f - 2.7, y, z - 1 + e), 2.6, 0.008, 0.025, IRON, { cut: 1 }); blot(m, at(f - 4.4, y + 0.002, z - 0.8), 0.7, 0.3, OLD, 21, 0.5);
  }
}

// ---------- wing B ----------
function isolation(site: Site, r: () => number) {
  const m = site.mold('b'), y = FLOOR; for (const [z, h, rad, k] of [[1.82, 2.95, 0.08, times(STEEL, 0.8)], [1.88, 2.74, 0.04, COPPER], [-1.84, 2.98, 0.06, times(RUST, 1.2)]] as const) pipe(m, [V(17.6, h, z), V(61.4, h, z)], rad, k, { step: 2.4 });
  for (let x = 21; x < 60; x += 4.5) for (const z of [-1.9, 1.9]) m.box(at(x, 2.86, z), 0.02, 0.2, 0.09, IRON);
  // Along both walls the paint is worn where hands went, always the same way.
  for (let x = 20; x < 60; x += 2.7 + r() * 3) { const e = r() < 0.5 ? -1 : 1, d = Math.abs(((x - 24.5) % 9 + 9) % 9) < 1 ? 1.1 : 0; hand(m, mul(at(x + d, 1.0 + r() * 0.45, e * 1.985, e > 0 ? Math.PI : 0), 0, 0, 0, 0, HALF).multiply(at(0, 0, 0, (r() - 0.5) * 1.6)), r() < 0.5 ? BLOOD : OLD, 0.2 + r() * 0.5, x); }
  for (let i = 0; i < 26; i++) blot(m, at(29 + i * 0.36, y + (i % 3) * 0.0008, 0.5 + Math.sin(i * 0.5) * 0.25), 0.32, 0.13 + r() * 0.1, i % 4 ? OLD : BLOOD, i * 2.3, 0.5); blot(m, at(28.6, y + 0.003, 0.5), 0.55, 0.42, BLOOD, 31);
  for (const l of site.plan.all('padded')) { // Quilts with their buttons, and a corner torn out.
    const [cx, , cz] = l.p, out = Math.sign(cz), pad = L('canvas', 0.78, 0.75, 0.64), line = times(pad, 0.38), btn = times(pad, 0.55); for (const [px, pz, yaw, half] of [[cx - 2.2, cz, HALF, 2], [cx + 2.2, cz, -HALF, 2], [cx, cz + out * 2, out > 0 ? Math.PI : 0, 2.2]] as const) {
      const b = at(px, 0, pz, yaw); for (let a = -half; a <= half + 0.01; a += half / 3) m.box(mul(b, a, 1.25, 0.004), 0.012, 1.15, 0.006, line, { skip: 'zyY', cut: 1.2 }); for (const h of [0.1, 0.68, 1.25, 1.82, 2.4]) m.box(mul(b, 0, h, 0.004), half, 0.012, 0.006, line, { skip: 'z', cut: 1.2 });
      for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) { const c = mul(b, -half + (i + 0.5) * half / 3, 0.39 + j * 0.575, 0, 0, HALF); lathe(m, c, [[half / 6.6, 0], [half / 9, 0.034], [0.02, 0.032], [0, 0.032]], 7, k => k > 0.66 ? btn : pad, { sz: 0.255 / (half / 6.6) }); } if (yaw === HALF) { hand(m, mul(b, 0.3, 1.2, 0.05, 0, HALF), BLOOD, 0.6, cx); runs(m, mul(b, -0.8, 1.7, 0.048, 0, HALF), 0.5, 0.8, 7, OLD, r); }
    } blot(m, at(cx + 0.6, y, cz + out * 0.9), 0.5, 0.35, OLD, cx + cz, 0.5);
  }
  for (const l of site.plan.all('linen')) { const [cx, , cz] = l.p, out = Math.sign(cz), k = L('timber', 0.55, 0.45, 0.34); for (const h of [1.95, 2.3]) { m.box(at(cx + 0.3, h, cz + out * 1.8), 1.3, 0.018, 0.2, k, { cut: 1 }); for (let i = 0; i < 6; i++) m.box(at(cx - 0.75 + i * 0.42, h + 0.075 + r() * 0.02, cz + out * 1.82), 0.17, 0.055 + r() * 0.03, 0.14, L('canvas', 0.80, 0.78 - r() * 0.2, 0.66 - r() * 0.3)); } blot(m, at(cx - 0.4, y, cz), 0.4, 0.3, OLD, cx, 0.5); }
  // The junction: a sign that lies, and the way out in stripes.
  blot(m, at(64.4, y, -5.2), 0.8, 0.55, BLOOD, 17); for (let i = 0; i < 8; i++) blot(m, at(64.6 + i * 0.08, y + 0.001, -4.6 + i * 0.5), 0.1, 0.3, OLD, i, 0.5); for (let i = 0; i < 3; i++) stencil(m, at(64 + i, 1.72, 8.985, Math.PI), String(i + 1), 0.16, WHITE);
}

// ---------- wing C ----------
function ward(site: Site, r: () => number) {
  const m = site.mold('c'), y = FLOOR; for (const e of [-1, 1]) pipe(m, [V(e * 8.8, 3.4, -17.6), V(e * 8.8, 3.4, -45.4)], 0.07, COPPER);
  // Where the ceiling came down. Laths, and black behind them.
  for (const [x, z, s] of [[-4.6, -27, 1.1], [3.2, -36.6, 1.5], [6, -21.4, 0.8]] as const) { blot(m, at(x, 3.785, z, 0, Math.PI), s, s * 0.7, BLACK, x, 0.5); for (let i = -2; i <= 2; i++) m.box(at(x, 3.77, z + i * 0.2 * s, r() * 0.1), s * (0.9 - Math.abs(i) * 0.2), 0.008, 0.018, L('timber', 0.36, 0.28, 0.2)); blot(m, at(x + 0.2, y, z), s * 0.8, s * 0.6, L('plaster', 0.60, 0.60, 0.54), x + 4, 0.6); }
  for (let i = 0; i < 9; i++) { const e = i % 2 ? 1 : -1, z = -20 - i * 2.6; runs(m, mul(at(e * 8.985, 2.9 + r() * 0.5, z, e > 0 ? -HALF : HALF), 0, 0, 0, 0, HALF), 1.2, 1.6, 8, L('concrete', 0.22, 0.17, 0.10, 0.3), r); }
  for (const [x, z, s, k] of [[-5.9, -26.2, 0.5, BLOOD], [0.4, -31, 0.9, OLD], [6, -39, 0.6, BLOOD], [-1, -20.4, 0.4, OLD], [0.2, -43.4, 0.7, BLOOD]] as const) blot(m, at(x, y, z), s, s * 0.7, k, z, 0.5); for (let i = 0; i < 18; i++) blot(m, at(0.2 + Math.sin(i * 0.8) * 0.3, y + 0.001 + (i % 3) * 0.0006, -43 + i * 0.62), 0.12, 0.36, i % 5 ? OLD : BLOOD, i * 1.3, 0.45);
  // Rails for curtains nobody draws any more, over every bed.
  for (const l of site.plan.all('bed')) { const e = Math.sign(l.p[0]), z = l.p[2]; pipe(m, [V(e * 8.95, 2.35, z - 0.95), V(e * 6.1, 2.35, z - 0.95), V(e * 6.1, 2.35, z + 0.95), V(e * 8.95, 2.35, z + 0.95)], 0.014, CHROME, { sides: 5, collar: false }); m.beam(V(e * 6.1, 2.35, z), V(e * 6.1, 3.8, z), 0.012, 0.012, V(1, 0, 0), IRON); m.box(at(e * 8.985, 1.5, z), 0.006, 0.14, 0.1, WHITE); }
}
function baths(site: Site, r: () => number) {
  const m = site.mold('c'); for (const l of site.plan.all('tub')) { // Iron tanks with a lid of canvas on one of them. The water in them is older than the water round them.
    const b = at(l.p[0], l.p[1], l.p[2], l.yaw), k = L('plaster', 0.78, 0.80, 0.74, 0.55); lathe(m, b, [[0.36, 0], [0.42, 0.06], [0.48, 0.6], [0.49, 1.14], [0.52, 1.18], [0.50, 1.2], [0.44, 1.19], [0.42, 0.95], [0.41, 0.93]], 22, v => v < 0.35 ? times(RUST, 0.9) : k, { sz: 1.96 }); m.sheet(6, 6, (u, v, p) => { const a = u * Math.PI * 2; p.set(Math.cos(a) * 0.42 * (1 - v), 0.98, -Math.sin(a) * 0.42 * 1.96 * (1 - v)).applyMatrix4(b); }, L('concrete', 0.09, 0.012, 0.010, 1));
    pipe(m, [V(0.05, 1.18, -0.86).applyMatrix4(b), V(0.05, 1.5, -0.86).applyMatrix4(b), V(0.05, 1.5, -0.6).applyMatrix4(b)], 0.022, COPPER, { sides: 6 }); runs(m, mul(b, 0.492, 1.12, 0.2, HALF, HALF), 0.6, 0.7, 8, OLD, r); }
  for (const e of [-1, 1]) { pipe(m, [V(e * 8.85, 3.5, -46.2), V(e * 8.85, 3.5, -63.8)], 0.08, COPPER); for (const z of [-49, -52, -58, -61]) if (e < 0 || z < -56) { pipe(m, [V(e * 8.9, 3.5, z), V(e * 8.9, 2.15, z), V(e * 8.65, 2.15, z)], 0.025, COPPER, { sides: 6 }); lathe(m, at(e * 8.65, 2.07, z), [[0.07, 0], [0.02, 0.07], [0.02, 0.1]], 8, CHROME); runs(m, mul(at(e * 8.985, 2.1, z, e > 0 ? -HALF : HALF), 0, 0, 0, 0, HALF), 0.3, 1.5, 6, L('concrete', 0.16, 0.24, 0.16, 0.5), r); } }
  // Tiled ribs between the stalls, a hand deep.
  for (const e of [-1, 1]) for (const z of [-47.5, -50.5, -57, -59.6, -62.5]) m.box(at(e * 8.93, 1.0, z), 0.075, 1.5, 0.09, L('tile', 0.50, 0.64, 0.62, 0.6), { cut: 0.7 });
  hand(m, mul(at(2.2, 1.2, -46.01, Math.PI), 0, 0, 0, 0, HALF), BLOOD, 0.8, 6); hand(m, mul(at(2.5, 1.0, -46.01, Math.PI), 0, 0, 0, 0, HALF), BLOOD, 0.9, 7); blot(m, at(13.2, FLOOR, -55.6), 0.5, 0.4, OLD, 2, 0.5);
}

// ---------- wing D ----------
function boilers(site: Site) {
  const m = site.mold('d'), iron = L('metal', 0.15, 0.15, 0.145, 0.3), rust = L('metal', 0.24, 0.14, 0.09), y = FLOOR; let n = 0;
  for (const s of site.of('boiler')) {
    const [x, , z] = s.s.p, [hx, , hz] = s.s.half, line: [number, number][] = [[hz, 0], [hz, 0.35], [hz, 1.2], [hz, 2.25], [hz * 0.86, 2.66], [hz * 0.5, 2.94], [0, 3], [-hz * 0.5, 2.94], [-hz * 0.86, 2.66], [-hz, 2.25], [-hz, 1.2], [-hz, 0]];
    m.sheet(5, line.length - 1, (u, v, p) => { const [d, h] = line[Math.round(v * (line.length - 1))]; p.set(x - hx + u * hx * 2, h, z + d); }, (_u, v) => v < 0.1 ? L('brick', 0.42, 0.33, 0.29) : (n + Math.floor(v * 11)) % 4 ? iron : rust, undefined, false);
    for (const e of [-1, 1]) { const ring = line.map(([d, h]) => V(x + e * hx, h, z + d)), c = V(x + e * hx, 1.3, z); for (let i = 1; i < ring.length; i++) if (e > 0) m.tri(c, ring[i], ring[i - 1], times(iron, 0.8)); else m.tri(c, ring[i - 1], ring[i], times(iron, 0.8)); m.tri(c, e > 0 ? ring[0] : ring[ring.length - 1], e > 0 ? ring[ring.length - 1] : ring[0], times(iron, 0.8)); }
    for (const a of [-1.5, -0.75, 0, 0.75, 1.5]) for (let i = 2; i < line.length; i++) m.beam(V(x + a, line[i - 1][1], z + line[i - 1][0]), V(x + a, line[i][1], z + line[i][0]), 0.07, 0.03, V(0, line[i][1] > 2.3 ? 1 : 0, line[i][1] > 2.3 ? 0 : 1), times(iron, 0.6));
    // The ends: a riveted ring, two straps, the lid of a manhole on its bolts.
    for (const e of [-1, 1]) { const b = at(x + e * hx, 1.55, z, e * HALF), band = times(iron, 1.7); for (const h of [-1.2, 1.12]) m.box(mul(b, 0, h, 0.02), 1.22, 0.06, 0.02, band, { cut: 0.8 }); for (const d of [-1.18, 1.18]) m.box(mul(b, d, -0.04, 0.02), 0.06, 1.12, 0.02, band, { cut: 0.8 }); lathe(m, mul(b, 0, 0, 0, 0, HALF), [[0.62, 0], [0.62, 0.03], [0.5, 0.035], [0.46, 0.07], [0, 0.10]], 20, v => v < 0.4 ? band : rust); for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; lathe(m, mul(b, Math.cos(a) * 0.56, Math.sin(a) * 0.56, 0.032, 0, HALF), [[0.026, 0], [0.026, 0.022], [0, 0.026]], 6, IRON, { smooth: false }); } for (let i = 0; i < 7; i++) for (const h of [-1.2, 1.12]) lathe(m, mul(b, -1.08 + i * 0.36, h, 0.038, 0, HALF), [[0.022, 0], [0, 0.016]], 5, IRON); runs(m, mul(b, 0.1, -0.6, 0.004, 0, HALF), 0.7, 0.8, 9, OLD, rng(n + 31)); }
    // Fire door, sight glass that still glows, gauge. The valve wheel in front of it belongs to Landmarks.ts.
    const f = z + hz; m.box(at(x - 0.95, 0.75, f + 0.03), 0.34, 0.3, 0.04, IRON); m.box(at(x - 0.95, 0.75, f + 0.07), 0.29, 0.25, 0.012, times(rust, 0.8)); m.box(at(x - 0.72, 0.75, f + 0.095), 0.014, 0.09, 0.016, CHROME); for (let i = 0; i < 4; i++) m.box(at(x - 1.12 + i * 0.1, 0.55, f + 0.085), 0.035, 0.012, 0.004, lit(2, n === 1 ? 0.2 : 1.2, 1, 0.32, 0.05));
    lathe(m, at(x + 0.95, 1.75, f, 0, HALF), [[0.15, 0], [0.15, 0.06], [0.125, 0.065], [0.12, 0.05], [0, 0.05]], 14, v => v > 0.7 ? WHITE : COPPER, { smooth: false }); m.beam(V(x + 0.95, 1.75, f + 0.056), V(x + 1.03, 1.84, f + 0.056), 0.01, 0.003, V(0, 0, 1), BLACK);
    pipe(m, [V(x + 0.7, 2.7, z), V(x + 0.7, 5.6 + n * 0.25, z), V(x + 0.7, 5.6 + n * 0.25, z + 2.5)], 0.2, rust, { sides: 9 }); pipe(m, [V(x - 0.8, 2.8, z - 0.3), V(x - 0.8, 7.2, z - 0.3)], 0.34, times(iron, 0.8), { sides: 10 }); runs(m, mul(at(x + 0.4, 1.9, f + 0.003), 0, 0, 0, 0, HALF), 1.4, 1.5, 9, OLD, rng(n + 5)); n++;
  }
  pipe(m, [V(-17.6, 6.1, -1), V(-45.4, 6.1, -1)], 0.26, times(STEEL, 0.55), { sides: 10, step: 3 }); pipe(m, [V(-17.6, 5.5, -0.4), V(-45.4, 5.5, -0.4)], 0.11, COPPER, { step: 3 }); for (let x = -20; x > -45; x -= 5) m.box(at(x, 6.7, -1), 0.02, 0.5, 0.03, IRON);
  for (const s of site.of('step')) { const [x, h, z] = s.s.p, [hx, hy, hz] = s.s.half; m.box(at(x, h, z), hx, hy, hz, q => q === 'Y' ? L('metal', 0.42, 0.42, 0.40, 0.2) : q === 'x' ? L('concrete', 0.42, 0.42, 0.40) : L('concrete', 0.36, 0.36, 0.35), { cut: 0.8 }); m.box(at(x - hx + 0.02, h + hy - 0.012, z), 0.024, 0.014, hz, CAUTION); }
  for (const s of site.of('catwalk')) { // Bars across, beams along, hung from the roof and bracketed to the wall.
    const [x, h, z] = s.s.p, [hx, hy, hz] = s.s.half; for (let i = 0, k = Math.floor(hx * 2 / 0.2); i <= k; i++) m.box(at(x - hx + 0.03 + i * (hx * 2 - 0.06) / k, h + 0.02, z), 0.026, 0.055, hz - 0.02, times(STEEL, 0.62), { skip: i % 3 ? 'zZ' : '' }); for (const e of [-1, 0, 1]) m.box(at(x, h - 0.01, z + e * (hz - 0.03)), hx, hy - 0.01, 0.03, times(RUST, 0.9), { cut: 1.6 });
    for (let a = -hx + 0.6; a < hx; a += 2.9) { m.beam(V(x + a, h - 0.05, z - hz + 0.05), V(x + a, 7.2, z - hz + 0.05), 0.03, 0.03, V(1, 0, 0), IRON); m.beam(V(x + a, h - 0.1, z - 0.2), V(x + a, h - 1.0, 7.98), 0.06, 0.06, V(1, 0, 0), RUST); }
  }
  for (const s of site.of('rail')) { const [x, h, z] = s.s.p, hx = s.s.half[0]; pipe(m, [V(x - hx, h, z), V(x + hx, h, z)], 0.035, CAUTION, { collar: false }); pipe(m, [V(x - hx, h - 0.45, z), V(x + hx, h - 0.45, z)], 0.022, CAUTION, { collar: false, sides: 6 }); for (let a = -hx; a <= hx + 0.01; a += hx / 5) m.box(at(x + a, WALK + 0.46, z), 0.022, 0.5, 0.022, CAUTION); }
  // What the fuse goes into.
  const f = site.plan.one('fuse_socket'); if (f) { const b = at(f.p[0], f.p[1], -8, 0); m.box(mul(b, 0, 0.1, 0.05), 0.32, 0.45, 0.05, times(DARK, 1.6)); m.box(mul(b, 0, 0.1, 0.104), 0.27, 0.40, 0.004, BLACK); for (const e of [-0.16, 0.18]) for (const x of [-0.035, 0.035]) m.box(mul(b, x, e + 0.1, 0.125), 0.012, 0.03, 0.02, COPPER); m.box(mul(b, 0, 0.62, 0.02), 0.2, 0.05, 0.01, CAUTION); pipe(m, [V(f.p[0], 1.75, -7.93), V(f.p[0], 7.1, -7.93)], 0.03, IRON, { sides: 6 }); }
  for (const [x, z, s, k] of [[-22, 1.5, 1.1, BLACK], [-35.5, 0.6, 0.9, L('concrete', 0.08, 0.07, 0.06, 0.9)], [-41, 3.2, 0.7, OLD], [-30.4, 3.4, 0.6, BLOOD]] as const) blot(m, at(x, y, z), s, s * 0.6, { ...k, gloss: 0.9 }, x, 0.5);
}
function vault(site: Site) {
  const m = site.mold('d'), k = L('metal', 0.30, 0.36, 0.33); for (const s of site.of('transformer')) {
    const [x, , z] = s.s.p, [hx, , hz] = s.s.half; m.box(at(x, 0.92, z), hx - 0.1, 0.92, hz - 0.08, k, { cut: 0.7 }); m.box(at(x, 0.06, z), hx, 0.06, hz, IRON); m.box(at(x, 1.86, z), hx - 0.04, 0.03, hz - 0.03, times(k, 0.7)); for (const e of [-1, 1]) for (let i = 0; i < 11; i++) m.box(at(x - hx + 0.16 + i * (hx * 2 - 0.32) / 10, 0.92, z + e * (hz - 0.045)), 0.014, 0.75, 0.045, times(k, 0.8)); for (const e of [-1, 1]) for (let i = 0; i < 6; i++) m.box(at(x + e * (hx - 0.05), 0.92, z - 0.3 + i * 0.12), 0.05, 0.75, 0.012, times(k, 0.8));
    for (const a of [-0.35, 0, 0.35]) { lathe(m, at(x + a, 1.88, z), [[0.05, 0], [0.09, 0.05], [0.05, 0.08], [0.085, 0.13], [0.045, 0.16], [0.075, 0.21], [0.03, 0.25], [0.02, 0.32]], 9, L('plaster', 0.38, 0.20, 0.14, 0.7)); pipe(m, [V(x + a, 2.2, z), V(x + a, 3.02, z), V(x + a, 3.02, z + (z < 0 ? -0.8 : 0.9))], 0.018, BLACK, { sides: 5, collar: false }); } m.box(at(x, 1.35, z + (z < 0 ? 1 : -1) * (hz + 0.002)), 0.13, 0.11, 0.004, CAUTION);
  }
  const f = site.plan.one('fuse'); if (f) { // The cage: three sides of mesh against the wall, its door hanging open.
    const b = at(-56, 0, f.p[2], HALF), c = times(CAUTION, 0.8); for (const x of [-0.55, 0.55]) m.box(mul(b, x, 1.1, 0.025), 0.025, 0.75, 0.025, c); for (const h of [0.35, 1.85]) m.box(mul(b, 0, h, 0.025), 0.57, 0.025, 0.025, c); for (let i = 1; i < 11; i++) m.box(mul(b, -0.55 + i * 0.11, 1.1, 0.03), 0.004, 0.75, 0.004, STEEL); for (let i = 1; i < 14; i++) m.box(mul(b, 0, 0.35 + i * 0.107, 0.034), 0.55, 0.004, 0.004, STEEL); m.box(mul(b, 0, 1.1, 0.004), 0.55, 0.75, 0.003, BLACK); m.quad(...face(mul(b, 0, 2.05, 0.01), 0.3, 0.1), CAUTION);
  }
  const d = site.plan.one('drum_socket'); if (d) { const b = at(d.p[0], FLOOR, d.p[2]); lathe(m, b, [[0.42, 0], [0.42, 0.03], [0.33, 0.03], [0.33, 0]], 18, CAUTION, { smooth: false }); m.quad(...flat(b, 0.24, 0.24), BLACK); pipe(m, [V(-55.9, 0.6, d.p[2]), V(-55.9, 2.9, d.p[2])], 0.06, COPPER); }
  pipe(m, [V(-46.2, 3.0, 3.8), V(-55.8, 3.0, 3.8)], 0.07, times(STEEL, 0.7)); blot(m, at(-50, FLOOR, -1.6), 0.7, 0.4, BLACK, 5, 0.5); blot(m, at(-47.6, FLOOR, 0.9), 0.4, 0.7, BLOOD, 6, 0.5);
}

// ---------- below ----------
function basement(site: Site, r: () => number) {
  const m = site.mold('deep'), glow = site.mold('deep', 0), y = DEEP + FLOOR, green = L('metal', 0.26, 0.34, 0.27, 0.15);
  for (const s of site.of('generator')) { const [x, h, z] = s.s.p, [hx, hy, hz] = s.s.half, b = at(x, h - hy, z, Math.PI); m.box(mul(b, 0, 0.08, 0), hx, 0.08, hz, IRON); m.box(mul(b, 0.42, 0.72, 0), 0.72, 0.56, hz - 0.04, green, { cut: 0.6 }); for (let i = 0; i < 10; i++) m.box(mul(b, -0.12 + i * 0.12, 0.78, hz - 0.03), 0.018, 0.4, 0.028, times(green, 0.6)); m.box(mul(b, 0.42, 1.32, 0), 0.6, 0.075, 0.22, times(green, 0.7)); m.box(mul(b, -0.75, 0.7, 0), 0.5, 0.54, hz - 0.1, times(IRON, 1.3)); lathe(m, mul(b, -0.72, 0.68, hz - 0.12, 0, HALF), [[0.38, 0], [0.42, 0.02], [0.42, 0.08], [0.34, 0.09], [0.30, 0.04], [0, 0.04]], 20, RUST, { smooth: false }); glow.box(mul(b, 0.95, 1.12, hz - 0.035), 0.018, 0.018, 0.01, lit(0, 1.6, 1, 0.1, 0.04)); m.box(mul(b, 0.8, 1.05, hz - 0.036), 0.24, 0.14, 0.006, BLACK); pipe(m, [V(x - 0.9, h + hy, z), V(x - 0.9, DEEP + 2.6, z), V(x - 0.9, DEEP + 2.6, 55.98)], 0.07, RUST); blot(m, at(x, y, z - 0.9), 0.8, 0.4, { ...BLACK, gloss: 1 }, 5, 0.5); }
  for (const s of site.of('altar')) { // One stone on two, a cloth that was white, and candles somebody still lights.
    const [x, h, z] = s.s.p, [hx, hy, hz] = s.s.half, stone = L('masonry', 0.62, 0.58, 0.50, 0.2), top = h + hy; m.box(at(x, top - 0.09, z), hx, 0.09, hz, stone, { cut: 0.4 }); m.box(at(x, h - 0.09, z), hx - 0.14, hy - 0.09, hz - 0.08, times(stone, 0.75), { cut: 0.4 }); m.sheet(10, 10, (u, v, p) => { const d = (v - 0.5) * 1.6, o = Math.abs(d) > hz + 0.012; p.set(x - 0.42 + u * 0.84 + (o ? Math.sin(d * 8) * 0.02 : 0), o ? top - (Math.abs(d) - hz) * (0.8 + 0.4 * Math.sin(u * 9)) : top + 0.012, z - Math.sign(d) * Math.min(Math.abs(d), hz + 0.015)); }, (u, v) => Math.hypot(u - 0.45, v - 0.42) < 0.27 + 0.1 * Math.sin(u * 17 + v * 11) ? BLOOD : L('canvas', 0.66, 0.60, 0.46)); runs(m, mul(at(x - 0.1, top - 0.02, z + hz + 0.022), 0, 0, 0, 0, HALF), 0.7, 0.8, 10, BLOOD, r); blot(m, at(x, y, z + 1.1), 0.9, 0.5, BLOOD, 7, 0.5);
    for (let i = 0; i < 26; i++) { const a = i / 26 * Math.PI * 2, on = i < 10, px = on ? x + (i % 2 ? 1 : -1) * (0.55 + r() * 0.45) : x + Math.cos(a) * (1.7 + r() * 0.5), pz = on ? z + (r() - 0.5) * 0.7 : z + 0.2 + Math.abs(Math.sin(a)) * (0.7 + r() * 0.9), py = on ? top : site.plan.ground(px, pz) + 0.02, l = 0.05 + r() * 0.16, c = 0.022 + r() * 0.014; lathe(m, at(px, py, pz), [[c * 1.7, 0], [c * 1.1, 0.012], [c, l], [c * 0.5, l - 0.004], [0, l - 0.004]], 7, L('plaster', 0.86, 0.76, 0.56, 0.4)); lathe(m, at(px, py + l, pz), [[0, 0], [0.008, 0.012], [0.005, 0.03], [0, 0.05]], 5, lit(2, 1.9, 1, 0.62, 0.22)); }
    for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2; m.beam(V(x + Math.cos(a) * 0.42, DEEP + 2.0 + Math.sin(a) * 0.42, 19.425), V(x + Math.cos(a + 2.7) * 0.42, DEEP + 2.0 + Math.sin(a + 2.7) * 0.42, 19.425), 0.035, 0.006, V(0, 0, 1), OLD); } }
  for (const l of site.plan.all('strips')) { const wide = l.p[0] < -33 && l.p[0] > -35 ? 2.6 : 1.6; m.box(at(l.p[0], DEEP + 2.93, l.p[2], l.yaw), wide, 0.05, 0.05, RUST, { cut: 1 }); }
  pipe(m, [V(-31.2, DEEP + 2.75, 55.8), V(-31.2, DEEP + 2.75, 40.2)], 0.12, times(RUST, 0.8), { sides: 8 }); pipe(m, [V(-37.6, DEEP + 2.8, 55.8), V(-37.6, DEEP + 2.8, 40)], 0.06, COPPER); pipe(m, [V(-49.1, DEEP + 2.75, 18), V(-49.1, DEEP + 2.75, 36)], 0.1, times(RUST, 0.8)); pipe(m, [V(-31.7, DEEP + 2.75, 34), V(-31.7, DEEP + 2.75, 20)], 0.09, times(RUST, 0.8));
  m.quad(...flat(at(-34, y, 47.5), 0.4, 4.5), L('metal', 0.10, 0.10, 0.10, 0.9)); for (let i = -22; i <= 22; i++) m.box(at(-34, y + 0.004, 47.5 + i * 0.2), 0.4, 0.006, 0.02, RUST); for (const [x, z, s] of [[-36.4, 45.4, 0.7], [-31.6, 45.7, 0.5], [-34.6, 41.6, 0.8], [-43, 38.4, 0.6], [-50.2, 31, 0.5]] as const) blot(m, at(x, y, z), s, s * 0.6, r() < 0.5 ? BLOOD : OLD, x + z, 0.5);
  for (let i = 0; i < 20; i++) blot(m, at(-34 + Math.sin(i) * 0.12, y + 0.002 + (i % 3) * 0.0006, 38.6 - i * 0.72), 0.15, 0.42, i % 4 ? OLD : BLOOD, i, 0.45);
}

// ---------- everywhere ----------
function eyes(site: Site) {
  const P = site.plan, p = V();
  for (let n = 1; n <= 16; n++) { // The lens sits just behind the point the picture is taken from, so no camera ever sees itself.
    const l = P.one(`cam_${String(n).padStart(2, '0')}`); if (!l) continue; const wing = site.wingAt(l.p[0], l.p[1], l.p[2]), m = site.mold(wing), glow = site.mold(wing, 0), b = at(l.p[0], l.p[1], l.p[2], l.yaw, 0.2), i = site.room(l.p[0], l.p[1], l.p[2]), top = i < 0 ? l.p[1] + 0.5 : P.rooms[i].top;
    m.box(mul(b, 0, 0.01, -0.24), 0.06, 0.055, 0.13, L('plaster', 0.56, 0.56, 0.50)); m.box(mul(b, 0, 0.075, -0.21), 0.075, 0.006, 0.17, STEEL); lathe(m, mul(b, 0, 0.01, -0.11, 0, HALF), [[0.045, 0], [0.045, 0.045], [0.034, 0.05], [0.03, 0.02], [0, 0.02]], 10, BLACK, { smooth: false }); glow.box(mul(b, 0.042, -0.03, -0.108), 0.007, 0.007, 0.004, n > 14 ? lit(0, 0.3, 1, 0.08, 0.04) : lit(0, 1.8, 1, 0.08, 0.04));
    p.set(0, 0.07, -0.26).applyMatrix4(b); m.beam(p.clone(), V(p.x, top, p.z), 0.03, 0.03, V(1, 0, 0), IRON); m.box(at(p.x, top - 0.012, p.z), 0.07, 0.012, 0.07, IRON);
  }
  for (const s of P.strobes) { const i = site.room(s.x, s.y, s.z), top = i < 0 ? s.y + 0.4 : P.rooms[i].top, m = site.mold(site.wingAt(s.x, s.y, s.z)); m.beam(V(s.x, s.y + 0.08, s.z), V(s.x, top, s.z), 0.035, 0.035, V(1, 0, 0), IRON); lathe(m, at(s.x, s.y, s.z), [[0.09, 0.05], [0.11, 0.05], [0.11, 0.09], [0.05, 0.11]], 12, DARK, { smooth: false }); lathe(m, at(s.x, s.y, s.z), [[0, -0.11], [0.05, -0.10], [0.08, -0.05], [0.085, 0.05]], 12, lit(1, 1.5, 1, 0.06, 0.03)); for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; m.beam(V(s.x + Math.cos(a) * 0.1, s.y + 0.05, s.z + Math.sin(a) * 0.1), V(s.x + Math.cos(a) * 0.045, s.y - 0.125, s.z + Math.sin(a) * 0.045), 0.008, 0.008, UP, IRON); } }
  for (const l of P.all('speaker')) { const i = site.room(l.p[0], l.p[1], l.p[2]), top = i < 0 ? l.p[1] + 0.4 : P.rooms[i].top, m = site.mold(site.wingAt(l.p[0], l.p[1], l.p[2])); m.beam(V(l.p[0], l.p[1] + 0.05, l.p[2]), V(l.p[0], top, l.p[2]), 0.03, 0.03, V(1, 0, 0), IRON); for (const e of [0, Math.PI]) lathe(m, at(l.p[0], l.p[1], l.p[2], l.yaw + e, HALF), [[0.05, 0.02], [0.05, 0.1], [0.09, 0.2], [0.18, 0.29], [0.19, 0.29], [0.1, 0.19], [0, 0.1]], 12, L('metal', 0.50, 0.50, 0.44)); }
  for (let k = 0; k < 4; k++) { const f = P.one(`flood_${k}`); if (!f) continue; const wing = site.wingAt(f.p[0], f.p[1], f.p[2]), m = site.mold(wing), glow = site.mold(wing, FLOOD0 + k), i = site.room(f.p[0], f.p[1], f.p[2]), top = i < 0 ? 3.4 : P.rooms[i].top; for (const x of [-0.5, 0.5]) { const b = at(f.p[0], f.p[1], f.p[2], f.yaw, 0.22).multiply(at(x, 0, -0.1)); m.box(b, 0.26, 0.15, 0.07, DARK); glow.quad(...face(mul(b, 0, 0, 0.074), 0.23, 0.12), lit(0, 1.95, 1, 0.96, 0.84)); p.set(0, 0.14, 0).applyMatrix4(b); m.beam(p.clone(), V(p.x, top, p.z), 0.03, 0.03, V(1, 0, 0), IRON); } }
}
function roofs(site: Site) { // Seen from the yards: a kerb round every roof, and the two stacks.
  const m = site.mold('yard'); for (const s of site.of('wall')) { if (!isRoof(s)) continue; const { lo, hi } = s, y = hi.y + 0.1, x = (lo.x + hi.x) / 2, z = (lo.z + hi.z) / 2; for (const e of [lo.z + 0.1, hi.z - 0.1]) m.box(at(x, y, e), (hi.x - lo.x) / 2, 0.1, 0.1, times(TRIM, 0.7), { skip: 'y', cut: 2 }); for (const e of [lo.x + 0.1, hi.x - 0.1]) m.box(at(e, y, z), 0.1, 0.1, (hi.z - lo.z) / 2 - 0.2, times(TRIM, 0.7), { skip: 'yzZ', cut: 2 }); }
  m.box(at(18.8, 6.6, 38), 0.6, 2.2, 0.85, L('brick', 0.42, 0.30, 0.26), { skip: 'y', cut: 0.7 }); m.box(at(18.8, 8.85, 38), 0.7, 0.09, 0.95, TRIM); for (const x of [-25.8, -32.8, -39.8]) lathe(m, at(x, 7.4, -3.8), [[0.36, 0], [0.36, 3.2], [0.42, 3.2], [0.42, 3.35], [0.3, 3.35]], 12, times(RUST, 0.8));
}
const isRoof = (s: Slab) => Math.abs(s.h[1] - 0.1) < 4e-3 && Math.min(s.h[0], s.h[2]) > 1.5 && s.lo.y > 2;
