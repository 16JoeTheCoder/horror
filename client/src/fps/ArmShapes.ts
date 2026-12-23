// Arms for the one camera that is 30 cm away from them. The rig's own were made to be seen from across a clearing: at arm's
// length a sleeve is a flat slab and a hand a brick. Same bones, same skin colours, new shapes: a sleeve with folds and a cuff
// or a bare forearm, and hands with fingers. Every shape carries its own paint, so all of it stays in the arms' one draw call.
import * as THREE from 'three';
import { paintOf } from '../entities/partMaterial';

/** How a hand closes: round a foregrip, round a grip with the first finger on the trigger, round something wide, or flat. */
export type Curl = 'grip' | 'trigger' | 'hold' | 'flat';
/** Radians that each joint of a finger bends towards the palm. */
const BEND: Record<Curl, readonly [number, number, number]> = { grip: [0.95, 1.15, 0.75], trigger: [1.15, 1.30, 0.85], hold: [0.42, 0.50, 0.35], flat: [0.07, 0.10, 0.08] };
/** Side of the hand they start at (thumb is +z), and how long they are against the middle one. */
const FINGERS = [[0.0275, 0.93], [0.0092, 1.03], [-0.0092, 0.97], [-0.0265, 0.78]] as const, BONES = [0.041, 0.026, 0.020];
const _c = new THREE.Color(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _u = new THREE.Vector3(), _v = new THREE.Vector3();

/** Collects rings of points into one painted geometry. */
class Skin {
  private pos: number[] = []; private paint: number[] = []; private idx: number[] = [];
  private r = 1; private g = 1; private b = 1; private finish = 0.5;
  use(m: THREE.Material, name: string, tone = 1) { this.finish = paintOf(m, name, _c); this.r = _c.r * tone; this.g = _c.g * tone; this.b = _c.b * tone; }
  flat(r: number, g: number, b: number, finish: number) { this.r = r; this.g = g; this.b = b; this.finish = finish; }
  private at(x: number, y: number, z: number, k: number) { this.pos.push(x, y, z); this.paint.push(this.r * k, this.g * k, this.b * k, this.finish); return this.pos.length / 3 - 1; }
  /** Rings of n points each, joined; both ends closed when `caps`. ring(i, angle) gives a point and how lit it is. */
  rings(count: number, n: number, ring: (i: number, a: number, out: THREE.Vector3) => number, caps = true) {
    const first = this.pos.length / 3;
    for (let i = 0; i < count; i++) for (let k = 0; k < n; k++) { const s = ring(i, k / n * Math.PI * 2, _a); this.at(_a.x, _a.y, _a.z, s); }
    for (let i = 0; i < count - 1; i++) for (let k = 0; k < n; k++) { const a = first + i * n + k, b = first + i * n + (k + 1) % n; this.idx.push(a, b, a + n, b, b + n, a + n); }
    if (caps) for (const i of [0, count - 1]) { _b.set(0, 0, 0); let s = 0; for (let k = 0; k < n; k++) { s += ring(i, k / n * Math.PI * 2, _a) / n; _b.addScaledVector(_a, 1 / n); } const m = this.at(_b.x, _b.y, _b.z, s); for (let k = 0; k < n; k++) { const a = first + i * n + k, b = first + i * n + (k + 1) % n; if (i) this.idx.push(a, b, m); else this.idx.push(b, a, m); } }
  }
  build(mirror: boolean): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(); if (mirror) { for (let i = 0; i < this.pos.length; i += 3) this.pos[i] = -this.pos[i]; for (let i = 0; i < this.idx.length; i += 3) { const t = this.idx[i]; this.idx[i] = this.idx[i + 1]; this.idx[i + 1] = t; } }
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('aPaint', new THREE.Float32BufferAttribute(this.paint, 4)); g.setIndex(this.idx); g.computeVertexNormals(); return g;
  }
}
/** Straight pieces between y0 and y1 through [y, half width in x, half width in z]. */
const along = (p: readonly (readonly number[])[], y: number, k: number) => { let i = 1; while (i < p.length - 1 && y < p[i][0]) i++; const a = p[i - 1], b = p[i], t = THREE.MathUtils.clamp((a[0] - y) / (a[0] - b[0]), 0, 1), s = t * t * (3 - 2 * t); return a[k] + (b[k] - a[k]) * s; };

const SLEEVE = [[0.035, 0.030, 0.030], [0.0, 0.038, 0.040], [-0.07, 0.037, 0.039], [-0.16, 0.031, 0.033], [-0.222, 0.0275, 0.030]] as const;
const BARE = [[0.035, 0.028, 0.028], [0.0, 0.034, 0.035], [-0.07, 0.035, 0.037], [-0.16, 0.027, 0.030], [-0.236, 0.0195, 0.026], [-0.275, 0.0185, 0.026]] as const;

/** The forearm of a rig: along its own -Y, elbow at 0, wrist at -0.27. */
export function forearm(from: THREE.Mesh): THREE.BufferGeometry {
  const s = new Skin(), m = from.material as THREE.Material, bare = /skin/.test(m.name), N = 16;
  if (bare) { s.use(m, from.name); s.rings(15, N, (i, a, o) => { const y = 0.035 - i / 14 * 0.31; o.set(Math.cos(a) * along(BARE, y, 1), y, Math.sin(a) * along(BARE, y, 2)); return 0.86 + 0.14 * Math.cos(a - 0.6); }); return s.build(false); }
  s.use(m, from.name, 0.92); const R = 26;
  s.rings(R, N, (i, a, o) => {
    // Cloth gathers at the elbow and above the cuff, and lies smooth between them. The dark is in the valleys.
    const y = 0.035 - i / (R - 1) * 0.257, near = Math.max(Math.exp(-(((y + 0.005) / 0.05) ** 2)), 0.9 * Math.exp(-(((y + 0.195) / 0.03) ** 2))), f = Math.sin(y * 330 + 1.7 * Math.sin(a + 0.4) + 0.8 * Math.sin(2 * a)) * near + 0.35 * Math.sin(y * 95 + 2 * a), k = 1 + 0.052 * f;
    o.set(Math.cos(a) * along(SLEEVE, y, 1) * k, y, Math.sin(a) * along(SLEEVE, y, 2) * k); return 0.80 + 0.17 * f + 0.08 * Math.cos(a - 0.6);
  });
  // The cuff: a doubled band that stands off the wrist, its seam, the button, and the dark inside of it.
  s.use(m, from.name, 1.0); const C = [[-0.219, 0.0292, 0.6], [-0.2215, 0.0325, 0.9], [-0.226, 0.0325, 0.70], [-0.228, 0.0325, 1.0], [-0.256, 0.0318, 1.02], [-0.2595, 0.0305, 0.85], [-0.2595, 0.0262, 0.35], [-0.250, 0.0245, 0.10]];
  s.rings(C.length, N, (i, a, o) => { o.set(Math.cos(a) * C[i][1] * 0.94, C[i][0], Math.sin(a) * C[i][1] * 1.04); return C[i][2]; }, false);
  s.flat(0.55, 0.53, 0.48, 0.4); s.rings(3, 8, (i, a, o) => { const r = [0.0042, 0.0042, 0.003][i]; o.set(-0.0300 - [0, 0.0022, 0.003][i], -0.243 + Math.sin(a) * r, 0.006 + Math.cos(a) * r); return i ? 1 : 0.5; });
  return s.build(false);
}
export function upperArm(from: THREE.Mesh): THREE.BufferGeometry {
  const s = new Skin(); s.use(from.material as THREE.Material, from.name, 0.86);
  s.rings(12, 14, (i, a, o) => { const t = i / 11, y = -0.005 - t * 0.305, r = (0.045 - 0.007 * t) * Math.sqrt(Math.min(1, 0.35 + Math.min(t, 1 - t) * 7)) * (1 + 0.04 * Math.sin(y * 210 + 2 * a)); o.set(Math.cos(a) * r, y, Math.sin(a) * r); return 0.92 + 0.12 * Math.sin(y * 210 + 2 * a); });
  return s.build(false);
}

/** The side of somebody who hangs over your left shoulder: ribs above, waist and hip below, shirt all the way. Along y, about 0.5 m. */
export function flank(from: THREE.Mesh): THREE.BufferGeometry {
  const s = new Skin(), S = [[0.27, 0.06, 0.08], [0.20, 0.125, 0.16], [0.05, 0.135, 0.175], [-0.10, 0.115, 0.15], [-0.22, 0.13, 0.165], [-0.31, 0.07, 0.10]]; s.use(from.material as THREE.Material, from.name, 0.62);
  s.rings(24, 20, (i, a, o) => { const y = 0.27 - i / 23 * 0.58, f = Math.sin(y * 62 + 2.2 * Math.sin(a) + a) * 0.6 + 0.4 * Math.sin(y * 128 - a * 2), k = 1 + 0.028 * f; o.set(Math.cos(a) * along(S, y, 1) * k, y, Math.sin(a) * along(S, y, 2) * k); return 0.72 + 0.24 * f + 0.10 * Math.cos(a - 0.4); });
  return s.build(false);
}

/** A tube along points in the plane of one finger, thinner towards a round tip. */
function finger(s: Skin, pts: THREE.Vector3[], r0: number, r1: number, side: THREE.Vector3, palm: THREE.Vector3) {
  const N = 9, n = pts.length, dirs = pts.map((p, i) => new THREE.Vector3().subVectors(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]).normalize()), tip = 3;
  s.rings(n + tip, N, (i, a, o) => {
    const j = Math.min(i, n - 1), over = i - (n - 1), t = j / (n - 1), base = r0 + (r1 - r0) * t, joint = 1 + 0.07 * Math.cos(t * Math.PI * 6), cap = over > 0 ? Math.cos(over / tip * 1.35) : 1;
    _u.copy(side); _v.crossVectors(dirs[j], _u).normalize(); const r = base * joint * cap, c = Math.cos(a), z = Math.sin(a);
    o.copy(pts[j]).addScaledVector(dirs[j], over > 0 ? Math.sin(over / tip * 1.35) * base : 0).addScaledVector(_u, c * r).addScaledVector(_v, z * r);
    // Darker between the fingers and on the inside, where they meet what they hold.
    const inside = _v.multiplyScalar(z).addScaledVector(side, c).dot(palm); return (1 - 0.26 * Math.abs(c)) * (1 - 0.24 * Math.max(0, inside)) * (0.80 + 0.20 * Math.min(1, t * 3));
  });
}
/** A hand of the rig: wrist at 0, fingers towards -Y, thumb on +z, the palm of the left one on -x. */
export function hand(from: THREE.Mesh | THREE.Material, side: 'l' | 'r', curl: Curl): THREE.BufferGeometry {
  const s = new Skin(), m = (from as THREE.Mesh).isMesh ? (from as THREE.Mesh).material as THREE.Material : from as THREE.Material, bend = BEND[curl], palm = new THREE.Vector3(-1, 0, 0), Z = new THREE.Vector3(0, 0, 1); s.use(m, 'hand', 0.94);
  const P = [[0.022, 0.0165, 0.0235], [0.0, 0.0170, 0.0245], [-0.025, 0.0175, 0.0320], [-0.065, 0.0155, 0.0385], [-0.094, 0.0130, 0.0375], [-0.106, 0.0085, 0.0335]] as const;
  s.rings(12, 18, (i, a, o) => {
    const y = 0.022 - i / 11 * 0.128, c = Math.cos(a), z = Math.sin(a), q = 0.72, sx = Math.sign(c) * Math.abs(c) ** q, sz = Math.sign(z) * Math.abs(z) ** q; // rounder than a box, flatter than a tube
    const knuckle = y < -0.075 && c > 0 ? 0.0022 * (0.5 + 0.5 * Math.cos(z * 0.0385 / 0.0185 * Math.PI * 2 + 3.1)) : 0; o.set(sx * along(P, y, 1) + knuckle, y, sz * along(P, y, 2)); return 0.9 + 0.1 * c + (knuckle ? knuckle * 40 : 0) - (c < -0.3 ? 0.12 : 0);
  });
  FINGERS.forEach(([z, len], f) => {
    const p = new THREE.Vector3(0.001, -0.092, z), pts = [p.clone()], first = curl === 'trigger' && f === 0; let a = 0;
    for (let k = 0; k < 3; k++) { const turn = first ? [0.55, 0.85, 0.45][k] : bend[k] * (1 + 0.05 * f); for (let j = 0; j < 3; j++) { a += turn / 3; p.x -= Math.sin(a) * BONES[k] * len / 3; p.y -= Math.cos(a) * BONES[k] * len / 3; p.z += curl === 'flat' ? z * 0.045 : -z * 0.012; pts.push(p.clone()); } }
    finger(s, pts, 0.0098 - f * 0.0004, 0.0074 - f * 0.0004, Z, palm);
  });
  // The thumb leaves from the heel of the hand and lies across, or beside, what the fingers hold.
  const open = curl === 'flat' ? 0 : curl === 'hold' ? 0.5 : 1, d = new THREE.Vector3(-0.15 - 0.40 * open, -0.72, 0.62 - 0.12 * open).normalize(), p = new THREE.Vector3(-0.003, -0.026, 0.024), pts = [p.clone()], turn = new THREE.Vector3(-0.35, -0.55, -0.75).normalize();
  for (const L of [0.034, 0.030, 0.023]) for (let j = 0; j < 3; j++) { d.addScaledVector(turn, 0.11 * open + 0.03).normalize(); p.addScaledVector(d, L / 3); pts.push(p.clone()); }
  finger(s, pts, 0.0132, 0.0086, new THREE.Vector3(0.75, 0, 0.66).normalize(), palm);
  return s.build(side === 'r');
}

/** The Lurker's hand, for the inside of GrabView: far too long, each finger its own mesh turning at the knuckle. Fingers along -Y, the back of it away from the lens. */
export function grasp(): { palm: THREE.Mesh; fingers: THREE.Mesh[] } {
  const m = new THREE.MeshStandardMaterial({ color: 0xc9cdbd, roughness: 0.5 }); m.name = 'pale'; const Z = new THREE.Vector3(1, 0, 0), IN = new THREE.Vector3(0, 0, 1), s = new Skin(); s.use(m, 'hand', 0.80);
  s.rings(12, 18, (i, a, o) => { const y = 0.085 - i / 11 * 0.115, w = [0.034, 0.036, 0.040, 0.046, 0.051, 0.055, 0.058, 0.059, 0.058, 0.056, 0.051, 0.040][i], c = Math.cos(a), z = Math.sin(a); o.set(Math.sign(c) * Math.abs(c) ** 0.7 * w, y, Math.sign(z) * Math.abs(z) ** 0.7 * (0.017 - 0.004 * i / 11)); return 0.72 + 0.16 * Math.cos(o.x * 210) + 0.12 * z; });
  const palm = new THREE.Mesh(s.build(false), m), fingers: THREE.Mesh[] = [];
  for (const [x, y, len, r, lean] of [[-0.042, -0.018, 0.88, 0.0118, -0.10], [-0.014, -0.024, 1.04, 0.0124, -0.03], [0.015, -0.024, 1.0, 0.0122, 0.03], [0.042, -0.016, 0.80, 0.0112, 0.10], [0.052, 0.040, 0.62, 0.0136, 0.75]]) {
    const f = new Skin(), pts: THREE.Vector3[] = []; f.use(m, 'hand', 0.86); let bend = -0.10, px = 0, py = 0.012, pz = 0; for (let k = 0; k <= 15; k++) { pts.push(new THREE.Vector3(px, py, pz)); const j = k === 5 || k === 10 ? 0.26 : 0.018; bend += j; const step = 0.0152 * len; px += Math.sin(lean) * step; py -= Math.cos(lean) * Math.cos(bend) * step; pz += Math.sin(bend) * step; }
    finger(f, pts, r, r * 0.62, Z, IN); // the nail: long, split, darker than the rest
    const e = pts[pts.length - 1], d = new THREE.Vector3().subVectors(e, pts[pts.length - 2]).normalize(); f.flat(0.10, 0.075, 0.05, 11.35); f.rings(6, 8, (i, a, o) => { const w = [0.0062, 0.0066, 0.006, 0.0048, 0.003, 0.0006][i] * r / 0.012; o.copy(e).addScaledVector(d, -0.010 + i * 0.0062); o.x += Math.cos(a) * w; o.z += Math.sin(a) * 0.0026 - 0.0045; return 1 - i * 0.08; });
    const g = new THREE.Mesh(f.build(false), m); g.position.set(x, y, 0); fingers.push(g);
  }
  return { palm, fingers };
}

/** Puts the new shapes on the arms of a rig that nobody else uses. Hands come back with every way they can close. */
export function dress(bones: Record<string, THREE.Object3D>): Record<'l' | 'r', { mesh: THREE.Mesh; as: Record<Curl, THREE.BufferGeometry> } | null> {
  const shell = (b: string) => bones[b]?.children.find(o => (o as THREE.Mesh).isMesh && o.visible && /_shell_/.test(o.name)) as THREE.Mesh | undefined, out = { l: null, r: null } as ReturnType<typeof dress>;
  for (const side of ['l', 'r'] as const) {
    const u = shell(`upperArm_${side}`), f = shell(`forearm_${side}`), h = shell(`hand_${side}`); if (u) u.geometry = upperArm(u); if (f) f.geometry = forearm(f);
    if (h) { const as = { grip: hand(h, side, 'grip'), trigger: hand(h, side, 'trigger'), hold: hand(h, side, 'hold'), flat: hand(h, side, 'flat') }; h.geometry = as[side === 'r' ? 'trigger' : 'grip']; out[side] = { mesh: h, as }; }
  }
  return out;
}
