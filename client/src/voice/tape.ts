// Ten seconds of a voice small enough to be handed round: 8 kHz, four bits a sample (IMA ADPCM), 40 KB. More than a cassette in a wet
// corridor can hold anyway. It goes from player to player over a data channel and lives in memory until it has been played.
export const RATE = 8000, MAX_BYTES = 48 * 1024, MAX_SAMPLES = RATE * 10;
const STEPS = Int16Array.from([7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767]), TURN = [-1, -1, -1, -1, 2, 4, 6, 8];
const clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x;

/** From any rate down to RATE, dulled first so that nothing folds back, and brought up to one loudness. */
export function thin(x: Float32Array, n: number, rate: number): Float32Array {
  const r = rate / RATE, out = new Float32Array(Math.min(MAX_SAMPLES, Math.floor(n / r))), half = Math.ceil(8 * r), cut = 0.85 / r; let peak = 0;
  for (let i = 0; i < out.length; i++) { const at = i * r, a = Math.max(0, Math.ceil(at - half)), b = Math.min(n - 1, Math.floor(at + half)); let s = 0, w = 0; for (let j = a; j <= b; j++) { const d = j - at, h = (d ? Math.sin(Math.PI * d * cut) / (Math.PI * d) : cut) * (0.5 + 0.5 * Math.cos(Math.PI * d / half)); s += x[j] * h; w += h; } out[i] = w ? s / w : 0; peak = Math.max(peak, Math.abs(out[i])); }
  const g = peak > 0.004 ? Math.min(12, 0.8 / peak) : 1; for (let i = 0; i < out.length; i++) out[i] *= g; return out;
}
/** 4 bytes: how many samples; then two samples a byte. An empty tape is 4 bytes. */
export function pack(x: Float32Array): Uint8Array<ArrayBuffer> {
  const n = Math.min(x.length, MAX_SAMPLES), b = new Uint8Array(4 + Math.ceil(n / 2)); new DataView(b.buffer).setUint32(0, n); let p = 0, k = 0;
  for (let i = 0; i < n; i++) { const s = STEPS[k]; let d = clamp(Math.round(x[i] * 32767), -32768, 32767) - p, c = 0, v = s >> 3; if (d < 0) { c = 8; d = -d; } if (d >= s) { c |= 4; d -= s; v += s; } if (d >= s >> 1) { c |= 2; d -= s >> 1; v += s >> 1; } if (d >= s >> 2) { c |= 1; v += s >> 2; } p = clamp(p + (c & 8 ? -v : v), -32768, 32767); k = clamp(k + TURN[c & 7], 0, 88); b[4 + (i >> 1)] |= i & 1 ? c << 4 : c; } return b;
}
/** null = that was no tape. */
export function unpack(b: Uint8Array): Float32Array | null {
  if (b.length < 4 || b.length > MAX_BYTES) return null; const n = new DataView(b.buffer, b.byteOffset).getUint32(0); if (n > MAX_SAMPLES || b.length !== 4 + Math.ceil(n / 2)) return null; const x = new Float32Array(n); let p = 0, k = 0;
  for (let i = 0; i < n; i++) { const c = b[4 + (i >> 1)] >> (i & 1 ? 4 : 0) & 15, s = STEPS[k]; let v = s >> 3; if (c & 4) v += s; if (c & 2) v += s >> 1; if (c & 1) v += s >> 2; p = clamp(p + (c & 8 ? -v : v), -32768, 32767); k = clamp(k + TURN[c & 7], 0, 88); x[i] = p / 32768; } return x;
}

/** Pieces that every browser takes, 3 bytes ahead of each: which tape, which piece, of how many. */
const PIECE = 15000;
export function pieces(b: Uint8Array, seq: number): Uint8Array<ArrayBuffer>[] { const of = Math.max(1, Math.ceil(b.length / PIECE)); return Array.from({ length: of }, (_, i) => { const part = b.subarray(i * PIECE, (i + 1) * PIECE), o = new Uint8Array(3 + part.length); o[0] = seq & 255; o[1] = i; o[2] = of; o.set(part, 3); return o; }); }
/** Puts one friend's pieces together again. The channel keeps their order; anything out of it is dropped, and so is anything too long. */
export class Inbox {
  private got: Uint8Array[] = []; private seq = -1; private of = 0;
  take(m: Uint8Array): Float32Array | null {
    const [seq, i, of] = m; if (m.length < 4 || m.length > PIECE + 3 || !of || of * PIECE > MAX_BYTES + PIECE) { this.wipe(); return null; } if (i === 0) { this.wipe(); this.seq = seq; this.of = of; } if (seq !== this.seq || of !== this.of || i !== this.got.length) { this.wipe(); return null; }
    this.got.push(m.slice(3)); if (this.got.length < of) return null; let n = 0; for (const g of this.got) n += g.length; const all = new Uint8Array(n); n = 0; for (const g of this.got) { all.set(g, n); n += g.length; } this.wipe(); const x = unpack(all); all.fill(0); return x;
  }
  wipe() { for (const g of this.got) g.fill(0); this.got.length = 0; this.seq = -1; this.of = 0; }
}
