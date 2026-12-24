// Shapes that Shell.ts and Props.ts share, on top of Mold: pipes, turned things, pools of blood, stencilled numbers.
import * as THREE from 'three';
import type { Look, Mold, RGB } from '../Mold';
import { bumps } from '../Mold';

export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
export const at = (x: number, y: number, z: number, yaw = 0, pitch = 0, roll = 0, s = 1) => new THREE.Matrix4().compose(V(x, y, z), _q.setFromEuler(_e.set(pitch, yaw, roll, 'YXZ')), V(s, s, s));
export const L = (layer: Look['layer'], r: number, g: number, b: number, gloss = 0, glow = 0): Look => ({ layer, tint: [r, g, b], gloss, glow });
export const times = (k: Look, s: number): Look => ({ ...k, tint: k.tint.map(v => v * s) as unknown as RGB });
export const BLOOD = L('concrete', 0.46, 0.026, 0.018, 0.8), OLD = L('concrete', 0.30, 0.095, 0.055, 0.35), BLACK = L('metal', 0.03, 0.03, 0.032), DARK_STEEL = L('metal', 0.16, 0.16, 0.17), IRON = L('metal', 0.20, 0.20, 0.20), CHROME = L('metal', 0.72, 0.74, 0.74, 0.7), COPPER = L('metal', 0.50, 0.29, 0.17, 0.3), CLOTH = L('canvas', 0.80, 0.78, 0.68), SKIN_ = L('concrete', 0.70, 0.68, 0.56, 0.3), BONE = L('ossuary', 0.95, 0.88, 0.72), WHITE = L('plaster', 0.92, 0.92, 0.86);
/** Glow lines of the shader: 0 the lamp's own circuit, 1 the red strobes, 2 fire and candles. */
export const lit = (line: 0 | 1 | 2, power: number, r: number, g: number, b: number): Look => L('plaster', r, g, b, 0, line * 2 + power);

/** Turned about y: [radius, height] from the foot up. */
export function lathe(m: Mold, at: THREE.Matrix4, line: readonly (readonly [number, number])[], sides: number, k: Look | ((v: number) => Look), o: { sx?: number; sz?: number; smooth?: boolean } = {}) {
  const n = line.length - 1, { sx = 1, sz = 1 } = o;
  m.sheet(sides, n, (u, v, p) => { const [r, y] = line[Math.round(v * n)], a = u * Math.PI * 2; p.set(Math.cos(a) * r * sx, y, -Math.sin(a) * r * sz).applyMatrix4(at); }, typeof k === 'function' ? (_u, v) => k(v) : k, undefined, o.smooth ?? true);
}
/** A pipe through these points, with a collar where it bends. */
export function pipe(m: Mold, pts: readonly THREE.Vector3[], r: number, k: Look, o: { sides?: number; collar?: boolean; step?: number } = {}) {
  const sides = o.sides ?? 7, d = V(), x = V(), z = V(), M = new THREE.Matrix4();
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], len = d.subVectors(b, a).length(); d.divideScalar(len); x.set(Math.abs(d.y) > 0.9 ? 1 : 0, Math.abs(d.y) > 0.9 ? 0 : 1, 0).cross(d).normalize(); z.crossVectors(x, d); M.makeBasis(x, d, z).setPosition(a);
    const n = Math.max(1, Math.round(len / (o.step ?? 1.6))), line: [number, number][] = Array.from({ length: n + 1 }, (_, j) => [r, len * j / n]); lathe(m, M, line, sides, k);
    if (o.collar !== false) for (const y of [0, len]) lathe(m, M, [[r, y - r * 0.45], [r * 1.35, y - r * 0.4], [r * 1.35, y + r * 0.4], [r, y + r * 0.45]], sides, times(k, 0.7), { smooth: false });
  }
}
/** A ragged pool or stain lying on the plane of `at` (its y points away from it). */
export function blot(m: Mold, at: THREE.Matrix4, rx: number, rz: number, k: Look, seed: number, ragged = 0.35, n = 18) {
  const c = V().applyMatrix4(at), ring = Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2, r = 1 + ragged * bumps(Math.cos(a) * 1.7 + seed, seed * 3.1, Math.sin(a) * 1.7); return V(Math.cos(a) * rx * r, 0, -Math.sin(a) * rz * r).applyMatrix4(at); });
  for (let i = 0; i < n; i++) m.tri(c, ring[i], ring[(i + 1) % n], k);
}
/** Something ran down from here: thin tongues along -z of `at`. */
export function runs(m: Mold, at: THREE.Matrix4, wide: number, long: number, n: number, k: Look, r: () => number) {
  const P = (a: number, b: number, h = 0) => V(a, h, b).applyMatrix4(at); blot(m, at.clone().multiply(_m.makeTranslation(0, 0.0006, 0)), wide * 0.5, 0.03 + long * 0.05, k, wide * 31 + n, 0.7);
  for (let i = 0; i < n; i++) { const x = (r() + r() - 1) * wide * 0.5, w = 0.004 + r() * r() * 0.016, l = long * (0.15 + 0.85 * r() * r()), y = -0.02 * r(), h = 0.0002 * i; m.tri(P(x, y - w * 5, h), P(x - w, y, h), P(x + w, y, h), k); m.quad(P(x - w, y, h), P(x - w * 0.45, l, h), P(x + w * 0.45, l, h), P(x + w, y, h), k); m.tri(P(x - w * 0.45, l, h), P(x, l + w * 4, h), P(x + w * 0.45, l, h), k); }
}
/** Four fingers and a palm that slid. */
export function hand(m: Mold, at: THREE.Matrix4, k: Look, slid: number, seed: number) {
  const P = (a: number, b: number) => V(a, 0, b).applyMatrix4(at);
  blot(m, at, 0.045, 0.05, k, seed, 0.2); for (let i = 0; i < 4; i++) { const x = (i - 1.5) * 0.026, top = -0.12 - 0.02 * Math.sin(i * 1.3 + 0.5); m.quad(P(x * 1.5 - 0.009, top), P(x - 0.010, slid * (0.6 + 0.2 * i % 0.5)), P(x + 0.010, slid * (0.6 + 0.2 * i % 0.5)), P(x * 1.5 + 0.009, top), k); }
}

const SEG: readonly (readonly [number, number, number, number])[] = [[0, 0.45, 0.42, 0.1], [0.25, 0.23, 0.1, 0.38], [0.25, -0.23, 0.1, 0.38], [0, -0.45, 0.42, 0.1], [-0.25, -0.23, 0.1, 0.38], [-0.25, 0.23, 0.1, 0.38], [0, 0, 0.42, 0.1]];
const GLYPH: Record<string, string> = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', A: 'abcefg', B: 'cdefg', C: 'adef', D: 'bcdeg' };
/** Strokes of a stencil: middle and size of each in a line one high, centred on 0. x runs right, y up. */
export function strokes(text: string): [number, number, number, number][] { const out: [number, number, number, number][] = []; [...text].forEach((c, i) => { const o = (i - (text.length - 1) / 2) * 0.8; for (const s of GLYPH[c] ?? '') { const [x, y, w, h] = SEG[s.charCodeAt(0) - 97]; out.push([x + o, y, w, h]); } }); return out; }
