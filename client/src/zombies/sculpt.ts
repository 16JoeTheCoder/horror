// The bodies themselves: lofted limbs, a sculpted head with a jaw that opens, and what each kind has had done to it. Vertex colours only.
// Built facing +Z in the rest pose of skeleton.ts. `fine` is for the living, the coarse one for whatever lies still.
import * as THREE from 'three';
import { PART } from './bodies';
import { B, REST } from './skeleton';

/** roughness, how much of the skin texture, how much it glows. */
type Surf = readonly [number, number, number];
const FLESH: Surf = [0.74, 0.8, 0], CLOTH: Surf = [0.86, 0.9, 0], WET: Surf = [0.16, 0.4, 0], GORE: Surf = [0.07, 0.2, 0], BONEY: Surf = [0.4, 0.5, 0], TOOTH: Surf = [0.14, 0.25, 0], METAL: Surf = [0.3, 0.6, 0], EYE: Surf = [0.05, 0, 1], PUPIL: Surf = [0.05, 0, 0], GLASS: Surf = [0.04, 0.1, 0];
/** 0..1, the same everywhere for the same point. */
const hash = (x: number, y: number, z: number) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
function noise(x: number, y: number, z: number) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), f = (t: number) => t * t * (3 - 2 * t), fx = f(x - ix), fy = f(y - iy), fz = f(z - iz), L = THREE.MathUtils.lerp;
  const q = (dy: number, dz: number) => L(hash(ix, iy + dy, iz + dz), hash(ix + 1, iy + dy, iz + dz), fx);
  return L(L(q(0, 0), q(1, 0), fy), L(q(0, 1), q(1, 1), fy), fz);
}
const bump = (d: number, r: number) => Math.exp(-(d * d) / (r * r));
type Paint = (p: THREE.Vector3, out: THREE.Color) => void;
type Weight = (p: THREE.Vector3) => readonly [number, number, number];
const on = (bone: number): Weight => { const w = [bone, bone, 0] as const; return () => w; };
/** Between two bones around a height. */
const joint = (low: number, high: number, y: number, soft = 0.06): Weight => p => [low, high, THREE.MathUtils.smoothstep(p.y, y - soft, y + soft)];
const flat = (hex: number, rough = 0): Paint => { const c = new THREE.Color(hex); return (p, out) => { out.copy(c).multiplyScalar(1 + rough * (noise(p.x * 23, p.y * 23, p.z * 23) - 0.5) * 2); }; };

export class Sculpt {
  private pos: number[] = []; private col: number[] = []; private skin: number[] = []; private surf: number[] = []; private part: number[] = []; private index: number[] = [];
  private p = new THREE.Vector3(); private c = new THREE.Color();
  add(g: THREE.BufferGeometry, paint: Paint, weight: Weight, surf: Surf, part: number = PART.body, at?: THREE.Matrix4) {
    if (at) g.applyMatrix4(at); const a = g.attributes.position, base = this.pos.length / 3;
    for (let i = 0; i < a.count; i++) { this.p.fromBufferAttribute(a, i); paint(this.p, this.c); const w = weight(this.p); this.pos.push(this.p.x, this.p.y, this.p.z); this.col.push(this.c.r, this.c.g, this.c.b); this.skin.push(w[0], w[1], w[2]); this.surf.push(surf[0], surf[1], surf[2]); this.part.push(part); }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.index.push(base + g.index.getX(i)); else for (let i = 0; i < a.count; i++) this.index.push(base + i);
    g.dispose();
  }
  /** Rings [y, half width, half depth, x, z] joined into one skin, closed at both ends; `rag` roughens it. */
  loft(rings: readonly (readonly [number, number, number, number?, number?])[], sides: number, rag: number, paint: Paint, weight: Weight, surf: Surf, part: number = PART.body) {
    const all = [rings[0], ...rings, rings[rings.length - 1]], pts: number[] = [], idx: number[] = [], W = sides + 1;
    all.forEach(([y, rx, rz, x = 0, z = 0], j) => {
      const cap = j === 0 || j === all.length - 1 ? 0.05 : 1;
      for (let i = 0; i <= sides; i++) { const a = (i % sides) / sides * Math.PI * 2, n = 1 + rag * (noise(Math.cos(a) * 4 + y * 3, y * 19, Math.sin(a) * 4 + x * 9) - 0.5) * 2; pts.push(x + Math.sin(a) * rx * cap * n, y, z + Math.cos(a) * rz * cap * n); }
    });
    const down = all[all.length - 1][0] < all[0][0];
    for (let j = 0; j + 1 < all.length; j++) for (let i = 0; i < sides; i++) { const a = j * W + i, b = a + 1, c = a + W, d = c + 1; if (down) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.setIndex(idx); this.add(g, paint, weight, surf, part);
  }
  ball(x: number, y: number, z: number, r: number, paint: Paint, weight: Weight, surf: Surf, part: number = PART.body, detail = 8, sy = 1) {
    const g = new THREE.SphereGeometry(r, detail, Math.max(4, detail - 2)); g.scale(1, sy, 1); g.translate(x, y, z); this.add(g, paint, weight, surf, part);
  }
  /** A tooth, a claw, a barb: from `a` to the point `b`. */
  spike(a: THREE.Vector3, b: THREE.Vector3, r: number, paint: Paint, weight: Weight, surf: Surf, part: number = PART.body, sides = 4) {
    const d = b.clone().sub(a), g = new THREE.ConeGeometry(r, d.length(), sides, 1, true); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); this.add(g, paint, weight, surf, part);
  }
  wire(points: THREE.Vector3[], r: number, paint: Paint, weight: Weight, surf: Surf, part: number = PART.body, segs = 40, sides = 5) {
    this.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), segs, r, sides, false), paint, weight, surf, part);
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(), f = (name: string, a: number[], n: number) => g.setAttribute(name, new THREE.Float32BufferAttribute(a, n));
    f('position', this.pos, 3); f('color', this.col, 3); f('aSkin', this.skin, 3); f('aSurf', this.surf, 3); f('aPart', this.part, 1); g.setIndex(this.index); g.computeVertexNormals(); return g;
  }
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
export interface Look { skin: number; cloth: number; pants: number; blood: number; bulk: number; coat: boolean; bare: boolean }
/** Trench corpse, spelunker, strangler, gas mask. */
export const LOOKS: readonly Look[] = [
  { skin: 0x84796a, cloth: 0x2f2d20, pants: 0x25231a, blood: 0x3a0604, bulk: 1, coat: true, bare: false },
  { skin: 0x93a4ac, cloth: 0x93a4ac, pants: 0x4a5054, blood: 0x400506, bulk: 0.8, coat: false, bare: true },
  { skin: 0x897365, cloth: 0x32241d, pants: 0x1e1c1b, blood: 0x3c0503, bulk: 0.95, coat: false, bare: false },
  { skin: 0x6c6658, cloth: 0x262a20, pants: 0x1f211a, blood: 0x2c0604, bulk: 1.3, coat: true, bare: false },
];
const HEAD = V(0, 1.69, 0.012), MOUTH = 1.638;

/** The head as one surface, pushed and pulled into a face. What lies below the mouth in front hangs on the jaw, and the skin in between stretches into the dark. */
function head(s: Sculpt, look: Look, fine: boolean, gaunt: number) {
  const g = new THREE.SphereGeometry(1, fine ? 28 : 14, fine ? 26 : 11), a = g.attributes.position, q = new THREE.Vector3(), mouth = new Set<number>();
  for (let i = 0; i < a.count; i++) {
    q.fromBufferAttribute(a, i); const front = Math.max(0, q.z), x = q.x, y = q.y;
    let r = 1 - 0.2 * THREE.MathUtils.smoothstep(-y, 0.25, 1) * (1 - front * 0.7); // chin and nape
    r += front * (0.09 * bump(Math.abs(x) - 0.38, 0.3) * bump(y - 0.24, 0.1) // brow
      - 0.3 * bump(Math.abs(x) - 0.36, 0.17) * bump(y - 0.06, 0.13) // sockets
      - gaunt * 0.17 * bump(Math.abs(x) - 0.55, 0.2) * bump(y + 0.3, 0.2) // cheeks
      + 0.08 * bump(Math.abs(x) - 0.52, 0.16) * bump(y + 0.1, 0.11) // cheekbones
      + 0.2 * bump(x, 0.09) * bump(y + 0.16, 0.12) + 0.09 * bump(x, 0.07) * bump(y - 0.04, 0.2) // nose
      - 0.36 * bump(x, 0.3) * bump(y + 0.43, 0.085) // the mouth
      + 0.07 * bump(x, 0.34) * bump(y + 0.3, 0.05) + 0.06 * bump(x, 0.3) * bump(y + 0.58, 0.06) // lips drawn back
      + 0.1 * bump(x, 0.22) * bump(y + 0.82, 0.14));
    r += (noise(q.x * 9, q.y * 9, q.z * 9) - 0.5) * 0.045 + (noise(q.x * 27, q.y * 27, q.z * 27) - 0.5) * 0.018;
    a.setXYZ(i, x * r * 0.088 + HEAD.x, y * r * 0.122 + HEAD.y, q.z * r * 0.102 + HEAD.z); if (Math.abs(y + 0.43) < 0.075 && Math.abs(x) < 0.34 && q.z > 0.4) mouth.add(i);
  }
  const skin = new THREE.Color(look.skin), dark = new THREE.Color(0x1a0302), bruise = new THREE.Color(0x3d2b34), lip = new THREE.Color(look.blood);
  s.add(g, (p, c) => {
    const x = (p.x - HEAD.x) / 0.088, y = (p.y - HEAD.y) / 0.122, z = (p.z - HEAD.z) / 0.102, front = Math.max(0, z);
    c.copy(skin).multiplyScalar(0.78 + 0.45 * noise(p.x * 40, p.y * 40, p.z * 40));
    c.lerp(bruise, front * bump(Math.abs(x) - 0.36, 0.26) * bump(y - 0.05, 0.22)); c.multiplyScalar(1 - 0.7 * front * bump(Math.abs(x) - 0.36, 0.2) * bump(y - 0.07, 0.15));
    c.lerp(lip, 0.95 * front * bump(x, 0.45) * bump(y + 0.47, 0.17)); c.lerp(lip, 0.8 * front * bump(x - 0.1, 0.16) * bump(y + 0.72, 0.3) * noise(p.x * 90, p.y * 30, 1));
    if (Math.abs(y + 0.43) < 0.08 && Math.abs(x) < 0.34 && z > 0.3) c.lerp(dark, 0.95);
    if (y > 0.55 && !look.bare) c.multiplyScalar(0.45);
  }, p => p.y < MOUTH && p.z > -0.01 ? [B.jaw, B.jaw, 0] : [B.head, B.head, 0], FLESH, PART.head);
  // Teeth: two broken rows.
  const teeth = fine ? 8 : 4, yellow = flat(0x9c8a55, 0.3);
  for (let i = 0; i < teeth; i++) for (const [up, bone] of [[1, B.head], [-1, B.jaw]] as const) {
    if (hash(i, up, look.skin & 255) < 0.14) continue; const x = (i / (teeth - 1) - 0.5) * 0.048, z = 0.094 - x * x * 14, y = MOUTH + up * 0.01, len = 0.008 + 0.006 * hash(i, up * 3, 2);
    s.spike(V(x, y + up * 0.003, z), V(x + (hash(i, 7, up) - 0.5) * 0.002, y - up * len, z + 0.003), 0.0028, yellow, on(bone), TOOTH, PART.head, 3);
  }
  s.ball(0, MOUTH - 0.004, 0.062, 0.025, flat(0x160202), on(B.head), GORE, PART.head, fine ? 10 : 5, 0.6);
  for (const k of [-1, 1]) s.ball(0.088 * k, 1.69, -0.002, 0.021, flat(look.skin, 0.3), on(B.head), FLESH, PART.head, fine ? 7 : 4, 1.3);
}
/** pupil = its radius; iris colour. */
function eye(s: Sculpt, k: number, r: number, white: number, pupil: number, fine: boolean, z = 0.081) {
  const x = 0.0315 * k, y = 1.697; s.ball(x, y, z, r * 0.9, flat(white, 0.25), on(B.head), EYE, PART.head, fine ? 10 : 5);
  s.wire([V(x - 0.022, y + 0.004, z + 0.006), V(x, y + r * 0.95, z + r * 0.8), V(x + 0.022, y + 0.004, z + 0.006)], 0.0046, flat(0x2a1a1c, 0.3), on(B.head), FLESH, PART.head, fine ? 6 : 2, 3);
  s.ball(x + 0.0012 * k, y, z + r * 0.78, pupil, flat(0x050303), on(B.head), PUPIL, PART.head, fine ? 8 : 4);
}
function torso(s: Sculpt, look: Look, fine: boolean, paint: Paint, surf: Surf) {
  const b = look.bulk, n = fine ? 16 : 10, w: Weight = p => p.y < 1.16 ? [B.hips, B.spine_01, THREE.MathUtils.smoothstep(p.y, 1.0, 1.14)] : [B.spine_01, B.spine_02, THREE.MathUtils.smoothstep(p.y, 1.18, 1.34)];
  s.loft([[0.86, 0.1 * b, 0.08 * b], [0.95, 0.15 * b, 0.11 * b], [1.05, 0.125 * b, 0.095 * b], [1.16, 0.12 * b, 0.092 * b], [1.27, 0.155 * b, 0.11 * b, 0, 0.004], [1.37, 0.185 * b, 0.12 * b, 0, 0.006], [1.45, 0.19 * b, 0.1 * b], [1.5, 0.12, 0.075], [1.53, 0.055, 0.05]], n, fine ? 0.07 : 0.03, paint, w, surf);
}
function limbs(s: Sculpt, look: Look, fine: boolean) {
  const n = fine ? 8 : 6, b = look.bulk, sleeve = flat(look.bare ? look.skin : look.cloth, 0.22), flesh = flat(look.skin, 0.25), pants = flat(look.pants, 0.25), boot = flat(look.bare ? 0x3d4246 : 0x14110d, 0.3), claw = flat(look.bare ? 0x35100c : 0x2a231c);
  for (const [side, k] of [['l', 1], ['r', -1]] as const) {
    const ua = B[`upperArm_${side}`], fa = B[`forearm_${side}`], hand = B[`hand_${side}`], th = B[`thigh_${side}`], sh = B[`shin_${side}`], ft = B[`foot_${side}`], x = 0.2 * k, lx = 0.095 * k;
    s.ball(x * 0.96, 1.435, 0, 0.055 * b, sleeve, on(ua), look.bare ? FLESH : CLOTH, PART.body, n);
    s.loft([[1.45, 0.056 * b, 0.054 * b, x], [1.34, 0.047 * b, 0.048 * b, x], [1.2, 0.037 * b, 0.038 * b, x], [1.145, 0.035, 0.038, x, -0.004], [1.09, 0.04, 0.038, x]], n, 0.09, sleeve, joint(fa, ua, 1.145, 0.045), look.bare ? FLESH : CLOTH);
    s.loft([[1.105, 0.036, 0.034, x], [1.04, 0.036, 0.033, x], [0.95, 0.024, 0.022, x], [0.87, 0.021, 0.016, x]], n, 0.1, flesh, joint(hand, fa, 0.885, 0.025), FLESH);
    s.loft([[0.885, 0.026, 0.015, x], [0.845, 0.034, 0.014, x], [0.805, 0.031, 0.012, x, 0.006]], fine ? 8 : 5, 0.08, flesh, on(hand), FLESH);
    // Fingers, curled forward into claws.
    for (let i = 0; i < 4; i++) {
      const fx = x + (i - 1.5) * 0.016, a = V(fx, 0.812, 0.008), m = V(fx + (i - 1.5) * 0.005, 0.765, 0.022), t = V(fx + (i - 1.5) * 0.008, 0.73 + 0.008 * Math.abs(i - 1), 0.05);
      s.wire([a, m, t], 0.0075, flesh, on(hand), FLESH, PART.body, fine ? 3 : 1, fine ? 4 : 3); s.spike(t, V(t.x, t.y - 0.026, t.z + 0.022), 0.007, claw, on(hand), WET);
    }
    s.wire([V(x - 0.028 * k, 0.86, 0.008), V(x - 0.05 * k, 0.82, 0.026), V(x - 0.052 * k, 0.79, 0.05)], 0.009, flesh, on(hand), FLESH, PART.body, fine ? 2 : 1, 3);
    s.loft([[0.98, 0.078 * b, 0.082 * b, lx], [0.82, 0.07 * b, 0.072 * b, lx], [0.62, 0.052 * b, 0.054 * b, lx], [0.52, 0.047, 0.05, lx, 0.006], [0.47, 0.046, 0.048, lx]], n, 0.08, pants, joint(sh, th, 0.515, 0.05), CLOTH);
    const lower = k > 0 ? PART.lowerL : PART.lowerR, stump = k > 0 ? PART.stumpL : PART.stumpR;
    s.loft([[0.5, 0.047, 0.049, lx], [0.36, 0.05 * b, 0.055 * b, lx, -0.008], [0.2, 0.037, 0.039, lx], [0.08, 0.038, 0.042, lx]], n, 0.09, pants, joint(ft, sh, 0.07, 0.02), CLOTH, lower);
    s.loft([[0.12, 0.045, 0.052, lx, 0], [0.06, 0.053, 0.075, lx, 0.02], [0.025, 0.055, 0.12, lx, 0.052], [0.004, 0.05, 0.115, lx, 0.052]], n, 0.04, boot, on(ft), look.bare ? FLESH : CLOTH, lower);
    s.loft([[0.5, 0.047, 0.048, lx], [0.455, 0.052, 0.05, lx], [0.43, 0.03, 0.026, lx + 0.01 * k]], n, 0.3, flat(0x3a0403, 0.8), on(th), GORE, stump);
    s.spike(V(lx, 0.47, 0), V(lx + 0.012 * k, 0.385, 0.012), 0.014, flat(0xa89a7c, 0.2), on(th), BONEY, stump, 6);
  }
}
function neck(s: Sculpt, look: Look, fine: boolean) {
  const n = fine ? 12 : 6, b = look.bare ? 0.85 : 1;
  s.loft([[1.49, 0.06, 0.056], [1.55, 0.045 * b, 0.047 * b, 0, -0.002], [1.62, 0.046 * b, 0.048 * b, 0, -0.008]], n, 0.14, flat(look.skin, 0.3), joint(B.neck, B.head, 1.6, 0.03), FLESH);
  for (const k of [-1, 1]) s.wire([V(0.05 * k, 1.63, -0.01), V(0.028 * k, 1.56, 0.04), V(0.012 * k, 1.505, 0.062)], 0.007, flat(look.skin, 0.2), joint(B.neck, B.head, 1.58), FLESH, PART.body, fine ? 8 : 2, 4);
  s.loft([[1.53, 0.05, 0.05], [1.575, 0.052, 0.05], [1.585, 0.02, 0.02]], n, 0.3, flat(0x3c0302, 0.9), on(B.neck), GORE, PART.neckStump);
  s.spike(V(0, 1.55, -0.02), V(0.008, 1.63, -0.028), 0.016, flat(0xa89a7c, 0.2), on(B.neck), BONEY, PART.neckStump, 6);
}

function trench(s: Sculpt, fine: boolean) {
  const steel = flat(0x35382a, 0.35), n = fine ? 18 : 9;
  const crack: Paint = (p, c) => { steel(p, c); if (Math.abs(p.x - 0.03 - 0.02 * Math.sin(p.y * 160) - (p.y - 1.75) * 0.7) < 0.004 && p.z > 0) c.multiplyScalar(0.08); if (noise(p.x * 30, p.y * 30, p.z * 30) > 0.66) c.lerp(new THREE.Color(0x4a2410), 0.7); };
  s.loft([[1.742, 0.142, 0.158, 0, -0.004], [1.752, 0.112, 0.128, 0, -0.006], [1.79, 0.103, 0.118, 0, -0.008], [1.825, 0.08, 0.092, 0, -0.008], [1.845, 0.035, 0.04, 0, -0.008]], n, 0.015, crack, on(B.head), METAL, PART.head);
  // Half a cheek is gone: the back teeth show.
  s.ball(-0.062, 1.648, 0.052, 0.026, flat(0x300302, 0.6), on(B.head), GORE, PART.head, fine ? 10 : 5, 0.8);
  for (let i = 0; i < 5; i++) { const z = 0.038 + i * 0.011, x = -0.083 + i * 0.0035; s.spike(V(x, 1.662, z), V(x - 0.004, 1.646, z), 0.004, flat(0xa9944e, 0.2), on(B.head), TOOTH, PART.head); s.spike(V(x, 1.632, z), V(x - 0.004, 1.647, z), 0.004, flat(0x8d7a40, 0.2), on(B.jaw), TOOTH, PART.head); }
  // The breastbone is out.
  s.ball(0, 1.31, 0.093, 0.062, flat(0x220202, 0.8), on(B.spine_02), GORE, PART.body, fine ? 12 : 6, 1.35);
  const bone = flat(0xab9b79, 0.2); s.wire([V(0, 1.24, 0.156), V(0, 1.31, 0.165), V(0, 1.385, 0.152)], 0.012, bone, on(B.spine_02), BONEY, PART.body, fine ? 8 : 2);
  for (let i = 0; i < 4; i++) for (const k of [-1, 1]) { const y = 1.25 + i * 0.042; s.wire([V(0.008 * k, y + 0.012, 0.163), V(0.046 * k, y, 0.152), V(0.078 * k, y - 0.018, 0.112)], 0.0062, bone, on(B.spine_02), BONEY, PART.body, fine ? 4 : 2, 3); }
}
function coat(s: Sculpt, look: Look, fine: boolean) {
  const n = fine ? 18 : 10, g = new THREE.CylinderGeometry(0.15 * look.bulk, 0.21 * look.bulk, 0.44, n, fine ? 4 : 2, true), a = g.attributes.position;
  for (let i = 0; i < a.count; i++) { const x = a.getX(i), y = a.getY(i), z = a.getZ(i), low = y < -0.21; a.setXYZ(i, x * (1 + 0.1 * noise(x * 30, y * 9, z * 30)), y + (low ? 0.16 * noise(x * 26, 1, z * 26) : 0), z * 0.74 * (1 + 0.1 * noise(z * 30, y * 9, x * 30))); }
  g.translate(0, 0.86, 0); const both = g.toNonIndexed(), p = both.attributes.position, arr = Array.from(p.array as Float32Array);
  for (let i = 0; i < p.count; i += 3) for (const j of [i, i + 2, i + 1]) arr.push(p.getX(j) * 0.99, p.getY(j), p.getZ(j) * 0.99);
  g.dispose(); both.dispose(); const two = new THREE.BufferGeometry(); two.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  s.add(two, flat(look.cloth, 0.35), p => p.y > 0.8 ? [B.hips, B.hips, 0] : [B.hips, p.x > 0 ? B.thigh_l : B.thigh_r, Math.min(0.75, (0.8 - p.y) * 3.4)], CLOTH);
}
function spelunker(s: Sculpt, fine: boolean) {
  const bone = flat(0x8b9aa1, 0.2);
  for (let i = 0; i < 9; i++) { const y = 1.02 + i * 0.056; s.ball(0, y, -0.094 - 0.022 * THREE.MathUtils.smoothstep(y, 1.2, 1.42), 0.016, bone, on(y > 1.24 ? B.spine_02 : B.spine_01), FLESH, PART.body, fine ? 7 : 4); }
  for (let i = 0; i < 5; i++) for (const k of [-1, 1]) { const y = 1.19 + i * 0.046; s.wire([V(0.012 * k, y + 0.01, 0.092 + i * 0.006), V(0.085 * k, y, 0.085), V(0.125 * k, y - 0.012, 0.028)], 0.006, bone, on(B.spine_02), FLESH, PART.body, fine ? 4 : 2, 3); }
  s.ball(0.006, 1.634, 0.082, 0.012, flat(0x2c0203, 0.7), on(B.jaw), GORE, PART.head, fine ? 7 : 4, 0.55);
}
function strangler(s: Sculpt, fine: boolean) {
  const rust = flat(0x5d4637, 0.6);
  const strand = (pts: THREE.Vector3[], weight: Weight, part: number, barbs: number) => {
    s.wire(pts, 0.0048, rust, weight, METAL, part, fine ? 40 : 16, 3); const curve = new THREE.CatmullRomCurve3(pts);
    const many = fine ? barbs : Math.ceil(barbs / 3); for (let i = 0; i < many; i++) { const t = (i + 0.5) / many, p = curve.getPointAt(t), tg = curve.getTangentAt(t), u = V(0, 1, 0).cross(tg).normalize(), w = tg.clone().cross(u);
      for (let j = 0; j < 3; j++) { const a = i * 1.7 + j * 2.1; s.spike(p, p.clone().addScaledVector(u, Math.cos(a) * 0.022).addScaledVector(w, Math.sin(a) * 0.022), 0.003, rust, weight, METAL, part, 3); } }
  };
  const around = (turns: number, y0: number, y1: number, ph: number) => { const n = Math.ceil(turns * 10); return Array.from({ length: n + 1 }, (_, i) => { const t = i / n, a = t * turns * Math.PI * 2 + ph, y = y0 + (y1 - y0) * t, r = y > 1.25 ? 0.19 : 0.142; return V(Math.sin(a) * r * 0.96, y, Math.cos(a) * r * 0.66 + 0.008); }); };
  strand(around(2.4, 0.98, 1.46, 0.4), p => p.y > 1.22 ? [B.spine_02, B.spine_02, 0] : [B.spine_01, B.spine_01, 0], PART.body, 20);
  strand([V(-0.1, 1.6, 0.03), V(-0.072, 1.628, 0.085), V(-0.01, 1.642, 0.118), V(0.055, 1.668, 0.098), V(0.096, 1.71, 0.025), V(0.08, 1.75, -0.06)], on(B.head), PART.head, 16);
  strand([V(0.06, 1.6, -0.05), V(0.052, 1.565, 0.03), V(-0.01, 1.55, 0.058), V(-0.056, 1.54, 0.005), V(-0.03, 1.525, -0.055), V(0.05, 1.53, -0.04)], on(B.neck), PART.body, 12);
  for (const [x, y] of [[-0.06, 1.648], [0.05, 1.664], [0.09, 1.2], [-0.1, 1.38]] as const) s.ball(x, y, y > 1.5 ? 0.092 : 0.1, 0.012, flat(0x2e0201), on(y > 1.5 ? B.head : B.spine_02), GORE, y > 1.5 ? PART.head : PART.body, 6, 1.7);
}
function gasmask(s: Sculpt, fine: boolean) {
  const rubber = flat(0x15160f, 0.4), rim = flat(0x3c3a2e, 0.5), n = fine ? 12 : 8;
  s.loft([[1.618, 0.03, 0.02, 0, 0.09], [1.64, 0.058, 0.04, 0, 0.085], [1.68, 0.082, 0.042, 0, 0.07], [1.725, 0.09, 0.04, 0, 0.066], [1.748, 0.06, 0.03, 0, 0.07]], n, 0.04, rubber, on(B.head), [0.42, 0.4, 0], PART.head);
  for (const k of [-1, 1]) {
    const x = 0.036 * k, ring = new THREE.TorusGeometry(0.025, 0.006, 4, fine ? 12 : 8); ring.translate(x, 1.7, 0.116); s.add(ring, rim, on(B.head), METAL, PART.head);
    if (k < 0) { s.ball(x, 1.7, 0.104, 0.024, flat(0x070a08), on(B.head), GLASS, PART.head, fine ? 12 : 6, 1); continue; }
    // The broken lens, and what looks out of it.
    s.ball(x, 1.7, 0.106, 0.019, (p, c) => { c.set(0xb9ab90); if (noise(p.x * 260, p.y * 260, 3) > 0.62) c.set(0x70100a); }, on(B.head), EYE, PART.head, fine ? 16 : 6); s.ball(x, 1.7, 0.1245, 0.0052, flat(0x040202), on(B.head), PUPIL, PART.head, 8);
    for (const [dx, dy] of [[0.022, 0.012], [-0.012, 0.022], [-0.02, -0.014], [0.006, -0.024]]) s.spike(V(x + dx, 1.7 + dy, 0.12), V(x + dx * 0.25, 1.7 + dy * 0.25, 0.128), 0.003, flat(0x9fb3ae), on(B.head), GLASS, PART.head, 3);
  }
  const can = new THREE.CylinderGeometry(0.026, 0.03, 0.045, fine ? 16 : 6); can.rotateX(Math.PI / 2); can.translate(0, 1.645, 0.135); s.add(can, rim, on(B.head), METAL, PART.head);
  const hose = [V(0, 1.645, 0.155), V(0.01, 1.57, 0.2), V(0.05, 1.45, 0.19), V(0.08, 1.33, 0.165)];
  s.wire(hose, 0.019, (p, c) => { c.set(0x1b1c14).multiplyScalar(Math.sin(p.y * 420) > 0 ? 1 : 0.4); }, p => [B.head, B.hose, THREE.MathUtils.smoothstep(1.65 - p.y, 0, 0.16)], [0.35, 0.5, 0], PART.head, fine ? 18 : 8, 5);
  s.loft([[1.72, 0.098, 0.112], [1.78, 0.098, 0.11, 0, -0.01], [1.825, 0.066, 0.075, 0, -0.012], [1.84, 0.02, 0.02]], n, 0.03, flat(0x2b2e22, 0.4), on(B.head), CLOTH, PART.head);
  s.loft([[1.44, 0.14, 0.12, 0, -0.02], [1.52, 0.1, 0.095, 0, -0.012], [1.56, 0.075, 0.07, 0, -0.02]], n, 0.14, flat(LOOKS[3].cloth, 0.3), on(B.spine_02), CLOTH);
}

export function sculpt(index: number, fine: boolean): THREE.BufferGeometry {
  const s = new Sculpt(), look = LOOKS[index], cloth = flat(look.cloth, 0.3), skin = flat(look.skin, 0.25), hole = new THREE.Color(look.blood), pale = new THREE.Color(look.skin);
  const chest: Paint = (p, c) => {
    (look.bare || p.y > 1.5 ? skin : cloth)(p, c);
    if (p.y < 1.03 && !look.bare) c.multiplyScalar(0.55);
    const t = noise(p.x * 17, p.y * 13, p.z * 17); if (!look.bare && t > 0.72) c.copy(pale).multiplyScalar(0.55); if (t > 0.69 && t <= 0.73) c.lerp(hole, 0.9);
    c.lerp(hole, 0.75 * bump(p.x, 0.07) * THREE.MathUtils.smoothstep(p.y, 1.15, 1.5) * THREE.MathUtils.smoothstep(p.z, 0, 0.08) * noise(p.x * 60, p.y * 14, 5));
  };
  torso(s, look, fine, chest, look.bare ? FLESH : CLOTH); limbs(s, look, fine); neck(s, look, fine); head(s, look, fine, index === 3 ? 0.4 : 1);
  if (index === 0) { trench(s, fine); eye(s, -1, 0.0125, 0x9a9474, 0.0038, fine); eye(s, 1, 0.012, 0x8f8a6c, 0.003, fine); }
  if (index === 1) { spelunker(s, fine); eye(s, -1, 0.0165, 0xb9d3dc, 0.0105, fine); eye(s, 1, 0.0118, 0xc8dde4, 0.0022, fine); }
  if (index === 2) { strangler(s, fine); eye(s, -1, 0.012, 0xa58a72, 0.0034, fine); eye(s, 1, 0.0125, 0x9a7a66, 0.0046, fine); }
  if (index === 3) gasmask(s, fine);
  if (look.coat) coat(s, look, fine);
  return s.build();
}

/** A squadmate who has turned: their own skin meshes hung on the bones by their anchors' names, with the jaw torn down. */
export function sculptTurned(skin: THREE.Object3D, fine: boolean): THREE.BufferGeometry {
  const s = new Sculpt(), at = new THREE.Matrix4(), top = skin.children.find(c => c.name.startsWith('skin_')) ?? skin;
  top.updateWorldMatrix(true, true);
  for (const anchor of top.children) {
    const bone = anchor.name in B ? anchor.name as keyof typeof B : anchor.name.startsWith('clavicle') ? 'spine_02' : anchor.name === 'hatMount' ? 'head' : null; if (!bone) continue;
    const inv = new THREE.Matrix4().copy(anchor.matrixWorld).invert(), rest = anchor.name.startsWith('clavicle') ? V(anchor.name.endsWith('l') ? 0.035 : -0.035, 1.445, 0) : anchor.name === 'hatMount' ? V(0, REST[B.head].y + 0.215, 0) : REST[B[bone]];
    const part = bone === 'head' || anchor.name === 'hatMount' ? PART.head : /^(shin|foot)_l/.test(bone) ? PART.lowerL : /^(shin|foot)_r/.test(bone) ? PART.lowerR : PART.body;
    anchor.traverse(o => {
      const m = o as THREE.Mesh; if (!m.isMesh) return;
      const g = new THREE.BufferGeometry(); g.setAttribute('position', m.geometry.attributes.position.clone()); if (m.geometry.index) g.setIndex(m.geometry.index.clone());
      at.multiplyMatrices(inv, m.matrixWorld).premultiply(new THREE.Matrix4().makeTranslation(rest.x, rest.y, rest.z));
      const color = ((Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial).color ?? new THREE.Color(0x555555);
      s.add(g, (p, c) => { c.copy(color).multiplyScalar(0.55 + 0.3 * noise(p.x * 20, p.y * 20, p.z * 20)); }, on(B[bone]), CLOTH, part, at);
    });
  }
  // What their own face does not do any more.
  s.ball(0, 1.648, 0.092, 0.038, flat(0x2a0201, 0.7), on(B.head), GORE, PART.head, fine ? 12 : 6, 0.75);
  s.loft([[1.66, 0.045, 0.03, 0, 0.075], [1.6, 0.038, 0.028, 0, 0.095], [1.57, 0.018, 0.014, 0, 0.1]], fine ? 16 : 6, 0.2, flat(0x4a1410, 0.7), on(B.jaw), GORE, PART.head);
  for (let i = 0; i < 8; i++) { const x = (i / 7 - 0.5) * 0.052; s.spike(V(x, 1.672, 0.12), V(x, 1.657, 0.126), 0.0034, flat(0xb6a874), on(B.head), TOOTH, PART.head); s.spike(V(x, 1.608, 0.114), V(x, 1.624, 0.124), 0.0034, flat(0x9c8a55), on(B.jaw), TOOTH, PART.head); }
  for (const k of [-1, 1]) { s.ball(0.032 * k, 1.705, 0.115, 0.009, flat(0xcfd8c8), on(B.head), EYE, PART.head, 7); s.ball(0.2 * k, 1.47, 0, 0.05, flat(0xffffff), on(B[k > 0 ? 'upperArm_l' : 'upperArm_r']), [0.5, 0.3, 0], PART.rim, fine ? 10 : 5, 0.45); }
  limbStumps(s, fine); return s.build();
}
function limbStumps(s: Sculpt, fine: boolean) {
  const n = fine ? 10 : 6, red = flat(0x3a0403, 0.8);
  s.loft([[1.53, 0.05, 0.05], [1.575, 0.052, 0.05], [1.585, 0.02, 0.02]], n, 0.3, red, on(B.neck), GORE, PART.neckStump);
  for (const [k, th, part] of [[1, B.thigh_l, PART.stumpL], [-1, B.thigh_r, PART.stumpR]] as const) s.loft([[0.52, 0.06, 0.06, 0.095 * k], [0.46, 0.055, 0.055, 0.095 * k], [0.43, 0.03, 0.03, 0.095 * k]], n, 0.3, red, on(th), GORE, part);
}

/** Mottling in red, spatter in green, veins in blue. One for all of them. */
export function skinTexture(): THREE.CanvasTexture {
  const S = 512, canvas = document.createElement('canvas'); canvas.width = canvas.height = S; const g = canvas.getContext('2d')!;
  let seed = 7; const r = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  // Everything is drawn nine times over, so that it has no seam.
  const tile = (draw: () => void) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { g.setTransform(1, 0, 0, 1, i * S, j * S); draw(); } g.setTransform(1, 0, 0, 1, 0, 0); };
  g.fillStyle = 'rgb(130,0,0)'; g.fillRect(0, 0, S, S); g.globalCompositeOperation = 'source-over';
  for (let i = 0; i < 1600; i++) { const x = r() * S, y = r() * S, s = 1 + r() * r() * 26, v = r() < 0.55 ? 40 : 215, a = 0.1 + r() * 0.2; tile(() => { g.fillStyle = `rgba(${v},0,0,${a})`; g.beginPath(); g.arc(x, y, s, 0, 7); g.fill(); }); }
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 60; i++) { const x = r() * S, y = r() * S, s = 3 + r() * r() * 30, drops = Array.from({ length: 12 }, () => [(r() - 0.5) * s * 4, (r() - 0.5) * s * 4, 0.5 + r() * s * 0.22]); tile(() => { g.fillStyle = 'rgba(0,200,0,.85)'; g.beginPath(); g.arc(x, y, s * 0.55, 0, 7); g.fill(); for (const [dx, dy, q] of drops) { g.beginPath(); g.arc(x + dx, y + dy, q, 0, 7); g.fill(); } g.fillRect(x - s * 0.1, y, s * 0.2, s * 2.2); }); }
  for (let i = 0; i < 70; i++) { const pts = [[r() * S, r() * S]]; let a = r() * 7; for (let k = 0; k < 9; k++) { a += (r() - 0.5) * 1.6; const [x, y] = pts[pts.length - 1]; pts.push([x + Math.cos(a) * 9, y + Math.sin(a) * 9]); } tile(() => { g.strokeStyle = 'rgba(0,0,190,.6)'; g.lineWidth = 1.4; g.beginPath(); for (const [x, y] of pts) g.lineTo(x, y); g.stroke(); }); }
  const t = new THREE.CanvasTexture(canvas); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t;
}
