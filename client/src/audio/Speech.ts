// People, talking. No recording and no words anybody could swear to: one pair of vocal cords, three resonances that move from vowel to
// vowel, and the breath that makes an s. The text only says where they move; the caption says what it was. Used by the survivors
// (Survivors.ts) and by the nine who still count (Boss.ts).
import { filter, noiseBuffer, shaper, type Synth } from './Synth';

/** First three resonances of a grown throat, Hz. m = shut lips. */
export const VOWELS = { a: [730, 1150, 2440], e: [530, 1750, 2480], i: [310, 2150, 2950], o: [560, 880, 2410], u: [330, 900, 2240], x: [500, 1400, 2400], m: [240, 1050, 2200] } as const;
export type Vowel = keyof typeof VOWELS;
/** hz: pitch at rest. size: length of the throat, 1 = a man's; higher is shorter. breath: how much of it is air. rate 1 = tired. flat 0..1: how much of the melody is gone. */
export interface Speaker { hz: number; size: number; breath: number; rough: number; rate: number; flat: number }

const SOUNDS = /igh|tch|[aeiouy]+|th|sh|ch|ck|ph|ng|[a-z]|[,.?!]|\s+/g, r = Math.random;
const vowel = (s: string): Vowel => /^(ee|ea|i|y|ie|ey)$/.test(s) ? 'i' : /^(oo|u|ou|ew)$/.test(s) ? 'u' : s[0] === 'o' ? 'o' : s[0] === 'a' ? /^(ai|ay)/.test(s) ? 'e' : 'a' : s[0] === 'e' ? 'e' : 'x';
/** Air through a narrow place: middle of the band, loudness, seconds. */
const AIR: Record<string, readonly [number, number, number]> = { s: [6200, 0.30, 0.085], z: [5600, 0.20, 0.07], x: [5400, 0.28, 0.08], sh: [3100, 0.34, 0.09], ch: [3300, 0.36, 0.07], tch: [3300, 0.36, 0.07], j: [2900, 0.22, 0.06], f: [4300, 0.13, 0.07], ph: [4300, 0.13, 0.07], v: [3600, 0.08, 0.05], th: [4800, 0.11, 0.06], h: [1300, 0.14, 0.05] };
/** Something shuts and lets go: where the click sits. */
const STOP: Record<string, number> = { p: 900, b: 650, t: 3600, d: 2700, k: 1900, c: 1900, ck: 1900, g: 1500, q: 1700 };

/** Says `text` into dst and returns how long that takes, seconds. late = starts that much later. Everything is scheduled at once; to break it off, close the gain it runs into. */
export function speak(s: Synth, dst: AudioNode, text: string, v: Speaker, late = 0): number {
  const c = s.ctx, t0 = c.currentTime + late + 0.02, cords = c.createOscillator(), flutter = c.createOscillator(), depth = c.createGain(), air = c.createBufferSource(), voiced = c.createGain(), husk = c.createGain(), hiss = c.createGain(), band = filter(c, 'bandpass', 5000, 1.1), chest = c.createGain(), form = [0, 1, 2].map(i => filter(c, 'bandpass', VOWELS.x[i] * v.size, [5, 8, 9][i]));
  cords.type = 'sawtooth'; cords.frequency.value = v.hz; flutter.frequency.value = 27; depth.gain.value = v.hz * 0.035 * v.rough; flutter.connect(depth).connect(cords.frequency); air.buffer = noiseBuffer(c); air.loop = true; voiced.gain.value = hiss.gain.value = husk.gain.value = 0;
  const throat = c.createGain(); throat.gain.value = 1; cords.connect(filter(c, 'lowpass', 1500, 0.3)).connect(voiced).connect(throat); air.connect(filter(c, 'lowpass', 3800, 0.4)).connect(husk).connect(throat); throat.connect(filter(c, 'lowpass', 260 * v.size, 0.5)).connect(chest).connect(dst); chest.gain.value = 0.22;
  const out = c.createGain(), torn = v.rough > 0.5 ? shaper(c, 0.2) : c.createGain(); out.connect(torn).connect(filter(c, 'highpass', 45, 0.5)).connect(dst); form.forEach((f, i) => { const g = c.createGain(); g.gain.value = [1.5, 1.15, 0.6][i]; throat.connect(f).connect(g).connect(out); }); air.connect(band).connect(hiss).connect(dst);
  const list = text.toLowerCase().replace(/['’]/g, '').replace(/([^aeiou\s]{1,2}[aeiou]+[^aeiou\s,.?!]+)e\b/g, '$1').match(SOUNDS) ?? [], len = list.length; let t = t0, from = 0;
  const shape = (k: Vowel, at: number, tau: number) => { for (let i = 0; i < 3; i++) form[i].frequency.setTargetAtTime(VOWELS[k][i] * v.size * (0.97 + r() * 0.06), at, tau); }, sound = (on: number, at: number, tau = 0.014) => { voiced.gain.setTargetAtTime(on * (1 - 0.5 * v.breath), at, tau); husk.gain.setTargetAtTime(on * v.breath * 0.55, at, tau); };
  for (let i = 0; i < len; i++) {
    const p = list[i], next = list[i + 1] ?? '.', stop = /[,.?!]/.test(p);
    if (stop) { sound(0, t, 0.03); t += (p === ',' ? 0.19 : 0.42) / v.rate; from = i + 1; continue; }
    if (p[0] === ' ' || p[0] === '\n') { t += 0.012; continue; }
    if (/^[aeiouy]+$|^igh$/.test(p)) {
      let end = i; while (end < len && !/[.?!]/.test(list[end])) end++; const k = (i - from) / Math.max(1, end - from), last = i + 3 >= end || /[,.?!]/.test(next), ask = list[end] === '?';
      const tune = 1.10 - 0.24 * k + (ask && last ? 0.34 : 0) + (r() - 0.5) * 0.09, sec = (0.088 + 0.018 * p.length + (last ? 0.075 : 0) + r() * 0.022) / v.rate; cords.frequency.setTargetAtTime(v.hz * (1 + (tune - 1) * (1 - v.flat)), t, 0.03);
      shape(p === 'igh' ? 'a' : vowel(p), t, 0.018); if (p === 'igh' || p.length > 1) shape('i', t + sec * 0.55, 0.035); sound(0.85 + r() * 0.15, t); t += sec; continue;
    }
    const a = AIR[p], b = STOP[p];
    if (a) { sound(/[vzj]/.test(p) ? 0.3 : 0, t, 0.01); band.frequency.setValueAtTime(a[0] * (0.95 + r() * 0.1), t); hiss.gain.setTargetAtTime(a[1], t, 0.012); t += a[2] / v.rate; hiss.gain.setTargetAtTime(0, t - 0.012, 0.011); }
    else if (b) { sound(0, t, 0.007); t += 0.038 / v.rate; band.frequency.setValueAtTime(b, t); hiss.gain.setValueAtTime(0.30, t); hiss.gain.setTargetAtTime(0, t + 0.004, 0.009); t += 0.014; }
    else { shape(/[mn]|ng/.test(p) ? 'm' : p === 'w' ? 'u' : p === 'l' ? 'i' : 'x', t, 0.012); sound(0.5, t, 0.012); t += 0.055 / v.rate; }
  }
  sound(0, t, 0.04); const end = t + 0.25; for (const o of [cords, flutter]) { o.start(t0); o.stop(end); } air.start(t0, r()); air.stop(end); return end - c.currentTime;
}

/** A mouth that moves from one vowel to another while whatever is played into it sounds. For throats that say nothing. */
export function mouth(s: Synth, dst: AudioNode, from: Vowel, to: Vowel, late: number, sec: number, size = 1, rough = 0): AudioNode {
  const c = s.ctx, t = c.currentTime + late, into = c.createGain(), out = rough ? shaper(c, rough) : c.createGain(); out.connect(filter(c, 'highpass', 45, 0.5)).connect(dst); // a torn throat rests a little off zero
  VOWELS[from].forEach((hz, i) => { const f = filter(c, 'bandpass', hz * size, [3.5, 5, 6][i]), g = c.createGain(); g.gain.value = [1.4, 1.1, 0.7][i]; f.frequency.setValueAtTime(hz * size, t); f.frequency.linearRampToValueAtTime(VOWELS[to][i] * size, t + sec); into.connect(f).connect(g).connect(out); }); return into;
}
