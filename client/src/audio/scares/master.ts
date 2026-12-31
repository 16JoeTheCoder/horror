// Three layers into one sting. Lane 1 owns this file; the names and types below are fixed.
// sub + mid + high -> compressor -> soft limiter -> normalised -> the ceiling of the whole game. The stings are rendered offline while the lobby
// is still up and only played back later: a scare then costs one buffer source, and all six arrive at the same true peak whatever their recipe adds up to.
import { ARCHETYPE_IDS } from '../../../../shared/monsters';
import type { ArchetypeId } from '../../../../shared/protocol';
import type { StingBus } from '../../horror/types';
import type { Sfx } from '../Sfx';
import { master, Synth } from '../Synth';
import { VOICES } from './registry';

export interface ScareAudit { peakDbfs: number; rmsDbfs: number; /** Share of the energy between 40 and 80 Hz, 0..1. */ subBassEnergy: number; /** Longest stretch before the peak under -40 dBFS. */ silenceTroughMs: number }
const SEC = 1.5, RATE = 48000, QUIET = 0.01;
/** True peak behind everything: -1.25 dBFS, the middle of what is asked for. */
const PEAK = 0.866;
/** How far the loudest moment is driven into the limiter: dense, but not square. */
const DRIVE = 1.45;
/** The game's own ceiling (Synth.master, `loud`) bends everything over 0.6 a little down. The level is found through it. */
const ceiling = (x: number) => { const a = Math.abs(x); return a < 0.6 ? x : Math.sign(x) * (0.6 + 0.38 * Math.tanh((a - 0.6) / 0.38)); };
/** What each layer brings to the compressor. The chest is given more than the ear thinks it needs: small speakers lose it, headphones do not. */
const LAYER = { sub: 1.7, mid: 0.62, high: 0.72 };

async function offline(build: (c: OfflineAudioContext) => void): Promise<AudioBuffer> { const c = new OfflineAudioContext(2, SEC * RATE, RATE); build(c); return c.startRendering(); }
const sides = (b: AudioBuffer) => [b.getChannelData(0), b.getChannelData(1)];
/** One finished sting. */
async function make(id: ArchetypeId, seed: number, clip: AudioBuffer | null): Promise<AudioBuffer> {
  const b = await offline(c => {
    const squash = c.createDynamicsCompressor(); squash.threshold.value = -16; squash.knee.value = 8; squash.ratio.value = 5; squash.attack.value = 0.003; squash.release.value = 0.11; squash.connect(c.destination);
    const way = (vol: number) => { const g = c.createGain(); g.gain.value = vol; g.connect(squash); return g; }, bus: StingBus = { sub: way(LAYER.sub), mid: way(LAYER.mid), high: way(LAYER.high) }; VOICES[id].sting(new Synth(c, c.destination), bus, 0.01, seed, clip);
  }), x = sides(b), most = x.reduce((m, d) => d.reduce((a, v) => Math.max(a, Math.abs(v)), m), 0); if (most < 1e-5) return b;
  // Straight up to 0.5, then ever flatter: it never has a corner, so nothing is clipped hard. The last 40 ms go down to nothing.
  const g = DRIVE / most, n = b.length; for (const d of x) for (let i = 0; i < n; i++) { const v = d[i] * g, a = Math.abs(v); d[i] = (a < 0.5 ? v : Math.sign(v) * (0.5 + 0.5 * Math.tanh((a - 0.5) / 0.5))) * Math.min(1, (n - i) / (0.04 * RATE)); }
  let lo = 0.3, hi = 1.6; for (let k = 0; k < 9; k++) { const m = (lo + hi) / 2; if (truePeak(x, v => ceiling(v * m)) > PEAK) hi = m; else lo = m; } for (const d of x) for (let i = 0; i < n; i++) d[i] *= lo; return b;
}

/** Two of each, so that the second one is not the first one again. */
const stock = new Map<ArchetypeId, AudioBuffer[]>(); let busy: Promise<void> | null = null;
/** At the start, long before anybody is scared. A browser that cannot render offline stays silent rather than wrong. */
export function prepareStings(): Promise<void> { return busy ??= (async () => { for (const seed of [7, 1986]) for (const id of ARCHETYPE_IDS) { const b = await make(id, seed, null), l = stock.get(id); if (l) l.push(b); else stock.set(id, [b]); await new Promise(r => setTimeout(r, 0)); } })().catch(() => {}); }

/** Plays the sting of `id` now, in the ear and not in the world. */
export function playSting(sfx: Sfx, id: ArchetypeId, seed: number, clip: AudioBuffer | null, from = 0): void {
  if (!sfx.running) return; const c = sfx.ctx, t0 = c.currentTime, ready = clip ? undefined : stock.get(id); sfx.lead(t0, 0.9);
  // With a teammate's voice in it, it has to be made now. What that takes is skipped, so that picture and sound stay together.
  const go = (b: AudioBuffer) => { const s = c.createBufferSource(), late = Math.max(0, c.currentTime - t0); s.buffer = b; s.connect(sfx.bus.loud); s.onended = () => s.disconnect(); if (late < 0.4) s.start(0, late + from); };
  if (ready?.length) go(ready[Math.abs(Math.floor(seed)) % ready.length]); else void make(id, seed, clip).then(go).catch(() => {});
}

/** The same sting through the same chain, rendered offline and measured. */
export async function auditScareAudio(id: ArchetypeId): Promise<ScareAudit> {
  const b = await make(id, 7, null), x = sides(await offline(c => { const s = c.createBufferSource(); s.buffer = b; s.connect(master(c, c.destination).loud); s.start(); })), db = (v: number) => 20 * Math.log10(Math.max(1e-9, v)), n = x[0].length;
  let at = 0, best = 0, e = 0; for (const d of x) for (let i = 0; i < n; i++) { const a = Math.abs(d[i]); e += d[i] * d[i]; if (a > best) { best = a; at = i; } }
  let run = 0, trough = 0; for (let i = 0; i < at; i++) { run = Math.max(Math.abs(x[0][i]), Math.abs(x[1][i])) < QUIET ? run + 1 : 0; trough = Math.max(trough, run); }
  return { peakDbfs: db(truePeak(x)), rmsDbfs: db(Math.sqrt(e / (2 * n))), subBassEnergy: share(x, 40, 80), silenceTroughMs: trough / RATE * 1000 };
}
/** The true peak: what a converter makes of the curve between the samples. Only looked for near the loud ones. */
function truePeak(x: Float32Array[], shape: (v: number) => number = v => v): number {
  let best = 0; for (const d of x) for (let i = 0; i < d.length; i++) best = Math.max(best, Math.abs(d[i])); const near = best * 0.45; best = Math.abs(shape(best)); let m = best;
  for (const d of x) for (let i = 16; i < d.length - 17; i++) { if (Math.abs(d[i]) < near && Math.abs(d[i + 1]) < near) continue; for (const w of BETWEEN) { let v = 0; for (let k = 0; k < 32; k++) v += shape(d[i + k - 15]) * w[k]; m = Math.max(m, Math.abs(v)); } } return m;
}
/** Windowed sinc at a quarter, a half and three quarters of the way to the next sample. */
const BETWEEN = [0.25, 0.5, 0.75].map(f => Array.from({ length: 32 }, (_, k) => { const u = f - (k - 15); return Math.sin(Math.PI * u) / (Math.PI * u) * (0.5 + 0.5 * Math.cos(Math.PI * u / 17)); }));
/** Energy between lo and hi Hz over all of it, by a plain FFT of both sides. */
function share(x: Float32Array[], lo: number, hi: number): number {
  const N = 65536; let part = 0, all = 1e-12; for (const d of x) {
    const re = new Float64Array(N), im = new Float64Array(N); for (let i = 0; i < Math.min(N, d.length); i++) re[i] = d[i];
    for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; } }
    for (let L = 2; L <= N; L <<= 1) for (let k = 0; k < L / 2; k++) { const a = -2 * Math.PI * k / L, c = Math.cos(a), s = Math.sin(a); for (let i = k; i < N; i += L) { const j = i + L / 2, u = re[j] * c - im[j] * s, v = re[j] * s + im[j] * c; re[j] = re[i] - u; im[j] = im[i] - v; re[i] += u; im[i] += v; } }
    for (let i = 1; i < N / 2; i++) { const p = re[i] ** 2 + im[i] ** 2, hz = i * RATE / N; all += p; if (hz >= lo && hz <= hi) part += p; }
  } return part / all;
}
