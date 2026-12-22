// Seeded, seamlessly tiling 256 px surfaces: albedo, tangent normal, and height (R) + roughness (G).
// Everything is built from periodic noise, so opposite edges always match. u runs right, v runs up.
import * as THREE from 'three';

export type PbrKind = 'timber' | 'corrugate' | 'rock' | 'concrete' | 'caution' | 'blood' | 'metal' | 'bark' | 'ground' | 'canvas';
export interface TextureSet { albedo: THREE.Texture; normal: THREE.Texture; rough: THREE.Texture }

const S = 256, N = S * S, MASK = S - 1;
type Field = Float32Array;

const rand = (seed: number) => {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
};
const clamp = (v: number) => v < 0 ? 0 : v > 1 ? 1 : v;
const step = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Adds one octave of value noise with fx by fy cells per tile. */
function octave(out: Field, fx: number, fy: number, amp: number, r: () => number) {
  const g = new Float32Array(fx * fy); for (let i = 0; i < g.length; i++) g[i] = r();
  const x0 = new Uint16Array(S), x1 = new Uint16Array(S), wx = new Float32Array(S);
  for (let x = 0; x < S; x++) { const f = x * fx / S, i = Math.floor(f), t = f - i; x0[x] = i; x1[x] = (i + 1) % fx; wx[x] = t * t * (3 - 2 * t); }
  // Each grid row is widened to pixels once, so the inner loop is a single blend.
  const wide = (j: number, to: Float32Array) => { const a = j * fx; for (let x = 0; x < S; x++) { const l = g[a + x0[x]]; to[x] = (l + (g[a + x1[x]] - l) * wx[x]) * amp; } };
  let lo = new Float32Array(S), hi = new Float32Array(S), row = -1; wide(0, hi);
  for (let y = 0, o = 0; y < S; y++) {
    const f = y * fy / S, i = Math.floor(f), t = f - i, w = t * t * (3 - 2 * t);
    if (i !== row) { const swap = lo; lo = hi; hi = swap; wide((i + 1) % fy, hi); row = i; }
    for (let x = 0; x < S; x++, o++) out[o] += lo[x] + (hi[x] - lo[x]) * w;
  }
}
/** Fractal noise, 0..1 with a mean near 0.5. */
function fbm(seed: number, fx: number, fy: number, octaves: number, gain = 0.5): Field {
  const out = new Float32Array(N), r = rand(seed); let amp = 1, sum = 0;
  for (let i = 0; i < octaves && fx <= S && fy <= S; i++, fx *= 2, fy *= 2, amp *= gain) { octave(out, fx, fy, amp, r); sum += amp; }
  for (let i = 0; i < N; i++) out[i] /= sum;
  return out;
}
/** Distances to the nearest and second nearest of n by n jittered points, in cells, plus the id of the nearest. */
function cells(seed: number, n: number) {
  const r = rand(seed), px = new Float32Array(n * n), py = new Float32Array(n * n), f1 = new Float32Array(N), f2 = new Float32Array(N), id = new Uint16Array(N);
  for (let i = 0; i < n * n; i++) { px[i] = 0.1 + r() * 0.8; py[i] = 0.1 + r() * 0.8; }
  const qx = new Float32Array(9), qy = new Float32Array(9), qk = new Uint16Array(9), k = n / S;
  for (let cy = 0; cy < n; cy++) for (let cx = 0; cx < n; cx++) {
    for (let j = -1, q = 0; j <= 1; j++) for (let i = -1; i <= 1; i++, q++) { const c = ((cy + j + n) % n) * n + (cx + i + n) % n; qx[q] = cx + i + px[c]; qy[q] = cy + j + py[c]; qk[q] = c; }
    for (let y = Math.ceil(cy / k), y1 = Math.ceil((cy + 1) / k); y < y1; y++) for (let x = Math.ceil(cx / k), x1 = Math.ceil((cx + 1) / k); x < x1; x++) {
      let a = 9, b = 9, m = 0;
      for (let q = 0; q < 9; q++) { const dx = qx[q] - x * k, dy = qy[q] - y * k, d = dx * dx + dy * dy; if (d < a) { b = a; a = d; m = qk[q]; } else if (d < b) b = d; }
      const o = y * S + x; f1[o] = Math.sqrt(a); f2[o] = Math.sqrt(b); id[o] = m;
    }
  }
  return { f1, f2, id };
}
const at = (f: Field, x: number, y: number) => f[(y & MASK) * S + (x & MASK)];

/** A surface writes height 0..1 and roughness 0..1, and returns its colour in c (sRGB 0..255). */
type Surface = (i: number, x: number, y: number, c: Float32Array) => void;
interface Work { h: Field; rough: Field; relief: number; paint: Surface }
// Colours are 0xrrggbb integers: array literals here would cost an allocation per pixel.
const mix = (c: Float32Array, a: number, b: number, t: number) => {
  const r = a >> 16, g = a >> 8 & 255, l = a & 255; c[0] = r + ((b >> 16) - r) * t; c[1] = g + ((b >> 8 & 255) - g) * t; c[2] = l + ((b & 255) - l) * t;
};
const over = (c: Float32Array, b: number, t: number) => { c[0] += ((b >> 16) - c[0]) * t; c[1] += ((b >> 8 & 255) - c[1]) * t; c[2] += ((b & 255) - c[2]) * t; };
const gain = (c: Float32Array, m: number) => { c[0] *= m; c[1] *= m; c[2] *= m; };

const RUST = 0x8a4a2a, RUST_DARK = 0x542a1a, MOSS = 0x54683a;
const field = () => new Float32Array(N);

const SURFACES: Record<PbrKind, () => Work> = {
  /** Deep vertical plates split by crooked fissures. */
  bark() {
    const h = field(), rough = field(), warp = fbm(11, 3, 4, 3), plates = fbm(12, 15, 2, 2), fine = fbm(13, 40, 10, 3), tone = fbm(14, 3, 3, 3), cross = fbm(15, 5, 9, 2);
    return { h, rough, relief: 5, paint(i, x, y, c) {
      const n = at(plates, x + Math.round((warp[i] - 0.5) * 40), y), ridge = step(0.02, 0.2, Math.abs(n - 0.5) * 2), gap = step(0.03, 0.09, Math.abs(cross[i] - 0.5) * 2);
      h[i] = ridge * (0.55 + 0.25 * gap) + fine[i] * 0.3; rough[i] = 0.95 - ridge * 0.1;
      mix(c, 0x221914, 0x7a604c, clamp(h[i] * 1.15 - 0.2)); over(c, 0x767068, step(0.45, 0.72, tone[i]) * ridge * 0.5); gain(c, 0.72 + fine[i] * 0.56); over(c, MOSS, step(0.62, 0.78, tone[(i + 9000) % N]) * 0.5);
    } };
  },
  /** Fractured grey stone with moss in the hollows and pale lichen. */
  rock() {
    const h = field(), rough = field(), big = fbm(21, 3, 3, 5, 0.55), fine = fbm(22, 24, 24, 3, 0.6), c1 = cells(23, 4), warp = fbm(24, 5, 5, 3), moss = fbm(25, 4, 4, 5, 0.6);
    return { h, rough, relief: 6, paint(i, x, y, c) {
      const j = ((y + Math.round((warp[i] - 0.5) * 70)) & MASK) * S + ((x + Math.round((warp[(i + 7777) % N] - 0.5) * 70)) & MASK), crack = step(0.0, 0.07, c1.f2[j] - c1.f1[j] + Math.max(0, big[i] - 0.5) * 0.35), slab = (c1.id[j] * 37 % 16) / 16;
      h[i] = big[i] * 0.6 + slab * 0.12 + crack * 0.18 + fine[i] * 0.2;
      mix(c, 0x52565e, 0x989a9d, clamp((big[i] - 0.25) * 1.5 + (fine[i] - 0.5) * 0.7)); gain(c, (0.72 + 0.28 * crack) * (0.86 + slab * 0.28));
      const m = step(0.56, 0.66, moss[i] + (fine[i] - 0.5) * 0.25); over(c, MOSS, m * 0.85); over(c, 0xbabea8, step(0.72, 0.8, moss[(i + 21000) % N] + fine[i] * 0.12) * 0.6);
      rough[i] = 0.8 + m * 0.18;
    } };
  },
  /** Four weathered vertical planks. */
  timber() {
    const h = field(), rough = field(), grain = fbm(31, 32, 2, 4, 0.6), wave = fbm(32, 4, 3, 3), stain = fbm(33, 3, 2, 4), r = rand(34);
    const planks = [0, 1, 2, 3].map(() => ({ tone: 0.82 + r() * 0.36, off: Math.floor(r() * S), butt: Math.floor(r() * S), knot: [0.3 + r() * 0.4, Math.floor(r() * S)] }));
    return { h, rough, relief: 5, paint(i, x, y, c) {
      const p = planks[x >> 6], u = (x & 63) / 64, edge = step(0, 0.055, Math.min(u, 1 - u)), dy = Math.min((y - p.butt) & MASK, (p.butt - y) & MASK), butt = step(0.5, 3, dy);
      const ky = ((y - p.knot[1] + 128) & MASK) - 128, kd = Math.hypot((u - p.knot[0]) * 64, ky * 0.55), knot = 1 - step(3, 9, kd);
      const g = at(grain, x + Math.round((wave[i] - 0.5) * 18 + 90 / (kd + 9)), y + p.off), solid = edge * butt;
      h[i] = solid * 0.6 + g * 0.3 - knot * 0.1; rough[i] = 0.92 - g * 0.12;
      mix(c, 0x523c2a, 0xac8c68, clamp((g - 0.25) * 1.7)); gain(c, p.tone * (0.28 + 0.72 * solid)); over(c, 0x8c8a84, step(0.45, 0.75, stain[i]) * 0.45 * solid); over(c, 0x302018, knot * 0.75);
    } };
  },
  /** Galvanised sheet, rusting from the valleys outward. */
  corrugate() {
    const h = field(), rough = field(), patch = fbm(41, 4, 3, 5, 0.6), streak = fbm(42, 24, 2, 3), fine = fbm(43, 48, 48, 2);
    return { h, rough, relief: 13, paint(i, x, y, c) {
      const wave = 0.5 + 0.5 * Math.cos(x / S * Math.PI * 16), rust = step(0.44, 0.62, patch[i] * 0.7 + streak[i] * 0.35 + (1 - wave) * 0.08);
      h[i] = wave * 0.85 + fine[i] * rust * 0.06; rough[i] = 0.42 + rust * 0.5;
      mix(c, 0x788084, 0xaab0b2, streak[i]); over(c, RUST, rust); over(c, RUST_DARK, rust * step(0.5, 0.75, fine[i]) * 0.7); gain(c, 0.72 + wave * 0.28);
    } };
  },
  /** Grimy poured slab: pores, stains and one wandering crack network. */
  concrete() {
    const h = field(), rough = field(), blot = fbm(51, 3, 3, 5, 0.6), fine = fbm(52, 64, 64, 2), pores = cells(53, 22), cr = cells(54, 2), warp = fbm(55, 6, 6, 4);
    return { h, rough, relief: 3.5, paint(i, x, y, c) {
      const j = ((y + Math.round((warp[i] - 0.5) * 90)) & MASK) * S + ((x + Math.round((warp[(i + 5000) % N] - 0.5) * 90)) & MASK), crack = 1 - step(0.004, 0.022, cr.f2[j] - cr.f1[j]);
      const pore = pores.id[i] % 5 === 0 ? 1 - step(0.12, 0.24, pores.f1[i]) : 0;
      h[i] = 0.7 + (blot[i] - 0.5) * 0.25 + fine[i] * 0.12 - pore * 0.4 - crack * 0.6; rough[i] = 0.88 - step(0.55, 0.75, blot[i]) * 0.2;
      mix(c, 0x5c5c5a, 0xa09e98, clamp((blot[i] - 0.25) * 1.8)); gain(c, 0.9 + fine[i] * 0.2); over(c, 0x222020, Math.max(pore * 0.7, crack * 0.85)); over(c, 0x464430, step(0.6, 0.8, warp[i]) * 0.4);
    } };
  },
  /** Hazard paint worn down to steel. */
  caution() {
    const h = field(), rough = field(), wear = fbm(61, 6, 6, 5, 0.65), fine = fbm(62, 32, 32, 3);
    return { h, rough, relief: 2.5, paint(i, x, y, c) {
      const band = ((x + y) & 127) / 128, yellow = step(0, 0.012, band) * (1 - step(0.5, 0.512, band)), bare = step(0.6, 0.66, wear[i] + (fine[i] - 0.5) * 0.2);
      h[i] = 0.7 - bare * 0.3 + fine[i] * 0.08; rough[i] = 0.55 + bare * 0.3;
      mix(c, 0x1e1d1f, 0xf2b632, yellow); gain(c, 0.78 + fine[i] * 0.35); over(c, 0x684e3e, bare * 0.9);
    } };
  },
  /** Thick wet splatter over a dried film. */
  blood() {
    const h = field(), rough = field(), pool = fbm(71, 5, 5, 4), fine = fbm(72, 30, 30, 2);
    return { h, rough, relief: 5, paint(i, _x, _y, c) {
      const wet = step(0.42, 0.56, pool[i]); h[i] = wet * 0.5 + pool[i] * 0.3 + fine[i] * (1 - wet) * 0.12; rough[i] = 0.75 - wet * 0.55;
      mix(c, 0x5c0e0e, 0x8a0f14, wet); gain(c, 0.8 + fine[i] * 0.35);
    } };
  },
  /** Near-neutral worn steel, so a tint reads as paint. Rust sits in the chips. */
  metal() {
    const h = field(), rough = field(), brush = fbm(81, 4, 64, 2), blot = fbm(82, 5, 5, 5, 0.6), chip = fbm(83, 12, 12, 4, 0.6);
    return { h, rough, relief: 2.5, paint(i, _x, _y, c) {
      const r = step(0.62, 0.7, chip[i] * 0.7 + blot[i] * 0.35); h[i] = 0.7 + brush[i] * 0.08 + blot[i] * 0.15 - r * 0.25; rough[i] = 0.42 + blot[i] * 0.2 + r * 0.35;
      mix(c, 0x96999e, 0xd0d2d4, clamp(brush[i] * 0.5 + (blot[i] - 0.3) * 0.9)); over(c, 0x805c48, r * 0.75);
    } };
  },
  /** Packed dirt with pebbles, clods and fallen needles. */
  ground() {
    const h = field(), rough = field(), clod = fbm(91, 6, 6, 5, 0.6), tone = fbm(92, 3, 3, 3), peb = cells(93, 15), edge = fbm(95, 20, 20, 2), r = rand(94), needle = field();
    for (let k = 0; k < 210; k++) {
      const a = r() * 6.283, len = 9 + r() * 13, x = r() * S, y = r() * S, dx = Math.cos(a), dy = Math.sin(a), v = 0.5 + r() * 0.5;
      for (let t = 0; t < len; t += 0.5) needle[(Math.round(y + dy * t) & MASK) * S + (Math.round(x + dx * t + Math.sin(t * 0.15)) & MASK)] = v;
    }
    return { h, rough, relief: 6, paint(i, _x, _y, c) {
      const id = peb.id[i], big = 0.1 + (id * 29 % 11) * 0.02, stone = id * 13 % 7 < 2 ? 1 - step(big, big + 0.1, peb.f1[i] + (edge[i] - 0.5) * 0.3) : 0, n = needle[i];
      h[i] = clod[i] * 0.7 + stone * 0.32 + n * 0.12; rough[i] = 0.97 - stone * 0.22;
      mix(c, 0x3e2e22, 0x8e6e50, clamp((clod[i] - 0.28) * 1.9)); gain(c, 0.82 + tone[i] * 0.36); over(c, id % 2 ? 0x847a6e : 0x645a52, stone * 0.8); over(c, 0xa87846, n * 0.75);
    } };
  },
  /** Light woven cloth with damp stains and soft folds; tint it to any fabric. */
  canvas() {
    const h = field(), rough = field(), fold = fbm(101, 3, 2, 3), stain = fbm(102, 4, 4, 5, 0.6);
    return { h, rough, relief: 5, paint(i, x, y, c) {
      const weave = ((x >> 1) + (y >> 1)) & 1 ? Math.sin((x & 1) * 1.57 + 0.8) : Math.sin((y & 1) * 1.57 + 0.4) * 0.8;
      h[i] = fold[i] * 0.6 + weave * 0.07; rough[i] = 0.92;
      mix(c, 0x96928a, 0xe2ded4, clamp((stain[i] - 0.22) * 1.9)); gain(c, 0.86 + weave * 0.14);
    } };
  },
};

function toTexture(data: Uint8ClampedArray<ArrayBuffer>, srgb: boolean): THREE.Texture {
  const cv = document.createElement('canvas'); cv.width = cv.height = S;
  cv.getContext('2d', { willReadFrequently: true })!.putImageData(new ImageData(data, S, S), 0, 0);
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.flipY = false; t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function generate(kind: PbrKind): TextureSet {
  const w = SURFACES[kind](), alb = new Uint8ClampedArray(N * 4), nrm = new Uint8ClampedArray(N * 4), rgh = new Uint8ClampedArray(N * 4), c = new Float32Array(3), { h, rough, relief, paint } = w;
  for (let y = 0, i = 0; y < S; y++) for (let x = 0; x < S; x++, i++) { paint(i, x, y, c); const o = i * 4; alb[o] = c[0]; alb[o + 1] = c[1]; alb[o + 2] = c[2]; alb[o + 3] = 255; }
  for (let y = 0, i = 0; y < S; y++) for (let x = 0; x < S; x++, i++) {
    const row = y * S, nx = (h[row + (x - 1 & MASK)] - h[row + (x + 1 & MASK)]) * relief, ny = (h[(y - 1 & MASK) * S + x] - h[(y + 1 & MASK) * S + x]) * relief, k = 127.5 / Math.sqrt(nx * nx + ny * ny + 1), o = i * 4;
    nrm[o] = nx * k + 127.5; nrm[o + 1] = ny * k + 127.5; nrm[o + 2] = k + 127.5; nrm[o + 3] = 255;
    rgh[o] = h[i] * 255; rgh[o + 1] = rough[i] * 255; rgh[o + 2] = 0; rgh[o + 3] = 255;
  }
  return { albedo: toTexture(alb, true), normal: toTexture(nrm, false), rough: toTexture(rgh, false) };
}
