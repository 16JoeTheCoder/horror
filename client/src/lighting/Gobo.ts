// What the glass of a cheap torch throws on a wall: a hot heart, a ring where the reflector ends, dirt, and a wide weak spill round it. One picture in
// front of one lamp instead of two lamps.
import * as THREE from 'three';

const N = 512;
/** Tangent of the half angle of the heart, and of the ring, over that of the whole cone. */
const HEART = 0.20, RING = 0.37;
export function gobo(): THREE.DataTexture {
  const d = new Uint8Array(N * N * 4), hash = (x: number, y: number) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) & 65535) / 65535; };
  const lump = (x: number, y: number) => { const i = Math.floor(x), j = Math.floor(y); let f = x - i, g = y - j; f = f * f * (3 - 2 * f); g = g * g * (3 - 2 * g); return (hash(i, j) * (1 - f) + hash(i + 1, j) * f) * (1 - g) + (hash(i, j + 1) * (1 - f) + hash(i + 1, j + 1) * f) * g; };
  // Specks and one hair on the glass, out of focus.
  const specks = Array.from({ length: 13 }, (_, i) => ({ x: (hash(i, 71) - 0.5) * 1.1, y: (hash(i, 72) - 0.5) * 1.1, r: 0.02 + 0.05 * hash(i, 73) ** 2, k: 0.10 + 0.20 * hash(i, 74) }));
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = (i + 0.5) / N * 2 - 1, y = (j + 0.5) / N * 2 - 1, a = Math.atan2(y, x), r = Math.hypot(x * 1.03, y) * (1 + 0.025 * Math.sin(a * 3 + 1) + 0.015 * Math.sin(a * 7)); // nothing cheap is quite round
    let v = 0.52 + 0.36 * Math.exp(-((r / HEART) ** 2) * 0.7) + 0.12 * Math.exp(-(((r - RING) / 0.035) ** 2)) + 0.13 * (1 - THREE.MathUtils.smoothstep(r, RING - 0.03, RING + 0.05));
    v *= 1 - 0.05 * Math.sin(r * 70 + Math.sin(a * 5)) * Math.exp(-r * 3); // the turned rings of the reflector
    v *= 0.88 + 0.24 * lump(x * 5 + 9, y * 5 + 4) * (0.6 + 0.4 * lump(x * 17, y * 17));
    for (const s of specks) v *= 1 - s.k * (1 - THREE.MathUtils.smoothstep(Math.hypot(x - s.x, y - s.y), s.r * 0.35, s.r * 1.3));
    v *= 1 - 0.16 * Math.exp(-(((y - 0.18 - 0.25 * x * x + 0.1 * x) / 0.012) ** 2)) * (1 - THREE.MathUtils.smoothstep(Math.abs(x - 0.12), 0.18, 0.30));
    v *= 1 - THREE.MathUtils.smoothstep(r, 0.86, 1.0); const o = (j * N + i) * 4, warm = THREE.MathUtils.smoothstep(r, 0.1, 0.55); // the spill is a little yellower than the heart
    d[o] = Math.min(255, v * 255); d[o + 1] = Math.min(255, v * (1 - 0.035 * warm) * 255); d[o + 2] = Math.min(255, v * (1 - 0.13 * warm) * 255); d[o + 3] = 255;
  }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat, THREE.UnsignedByteType); t.name = 'gobo'; t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}
