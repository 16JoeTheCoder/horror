// The last look at a colour: a cube of 32 steps a side, read once in BodycamPass. No black is dead (it ends in a dark slate), shadows keep their steps,
// what is bright leans back before it is white. In and out are display values.
import * as THREE from 'three';

const N = 32;
/** What nothing at all looks like, and how much of the darkest third is opened up. */
const SLATE = [0.019, 0.028, 0.034], OPEN = 0.55;
/** Where the shoulder begins, and how much room it has. */
const KNEE = 0.80, ROOM = 0.24;
const smooth = (x: number, a: number, b: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function tone(x: number): number {
  let y = x + OPEN * x * Math.exp(-x / 0.10) + 0.55 * x * (x - 0.26) * (1 - x) * (x < 0.26 ? 0.25 : 1);
  if (y > KNEE) y = KNEE + ROOM * (1 - Math.exp(-(y - KNEE) / ROOM)); return y;
}
export function grade(): THREE.Data3DTexture {
  const d = new Uint16Array(N * N * N * 4), half = THREE.DataUtils.toHalfFloat, out = [0, 0, 0];
  for (let b = 0, o = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++, o += 4) {
    const c = [r / (N - 1), g / (N - 1), b / (N - 1)], l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], floor = (1 - Math.min(1, l)) ** 14, warm = smooth(l, 0.55, 1);
    for (let k = 0; k < 3; k++) out[k] = tone(c[k]) + SLATE[k] * floor; out[1] *= 1 - 0.012 * warm; out[2] *= 1 - 0.05 * warm;
    for (let k = 0; k < 3; k++) d[o + k] = half(Math.min(1, Math.max(0, out[k]))); d[o + 3] = half(1);
  }
  const t = new THREE.Data3DTexture(d, N, N, N); t.name = 'grade'; t.format = THREE.RGBAFormat; t.type = THREE.HalfFloatType; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping; t.unpackAlignment = 1; t.needsUpdate = true; return t;
}
