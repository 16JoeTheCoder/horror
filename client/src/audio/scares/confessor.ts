// The Confessor: prayers said backwards, close to the ear and without any room around them; and a choir that is torn in half.
import type { ArchetypeVoice } from '../../horror/types';
import { filter, shaper, type Synth } from '../Synth';

/** The luck of one scare: same seed, same scream. */
export const dice = (seed: number) => { let a = (seed * 2654435761) >>> 0 || 1; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
export interface Throat {
  /** Pitches of the folds in Hz; what is not in tune with itself is what makes it a crowd. */ folds: number[];
  /** Pitch over the length: [0..1, factor]. */ bend: readonly (readonly [number, number])[];
  /** The mouth: Hz, sharpness, loudness. */ mouth: readonly (readonly [number, number, number])[];
  /** Beats per second and depth 0..1. Between 30 and 80 it is what the ear takes for a scream before anybody has thought about it. */ rough: readonly [number, number];
  tear: number; vol: number; attack?: number; /** Share of the length at which it is cut off. */ cut?: number;
}
/** A scream made of folds, a torn throat and a mouth, from `at` (context time) for `sec` seconds. The Spindle, the Seamstress and pain use it too. */
export function scream(s: Synth, dst: AudioNode, at: number, sec: number, o: Throat, rnd: () => number = Math.random) {
  const c = s.ctx, all = c.createGain(), beat = c.createGain(), lfo = c.createOscillator(), depth = c.createGain(), torn = shaper(c, o.tear), end = at + sec, cut = at + sec * (o.cut ?? 0.86), rise = at + (o.attack ?? 0.012);
  all.gain.setValueAtTime(0.0001, at); all.gain.exponentialRampToValueAtTime(o.vol, rise); all.gain.setValueAtTime(o.vol, Math.max(rise, cut)); all.gain.exponentialRampToValueAtTime(0.0001, end);
  lfo.type = 'sawtooth'; lfo.frequency.setValueAtTime(o.rough[0], at); lfo.frequency.linearRampToValueAtTime(o.rough[0] * 1.35, end); depth.gain.value = o.rough[1] * 0.5; beat.gain.value = 1 - o.rough[1] * 0.5; lfo.connect(depth).connect(beat.gain); lfo.start(at); lfo.stop(end + 0.05);
  for (const hz of o.folds) {
    const v = c.createOscillator(), g = c.createGain(), off = 1 + (rnd() - 0.5) * 0.03; v.type = 'sawtooth'; g.gain.value = 0.9 / Math.sqrt(o.folds.length); v.frequency.setValueAtTime(hz * off * o.bend[0][1], at);
    for (let i = 1; i < o.bend.length; i++) { const [k, f] = o.bend[i], from = o.bend[i - 1]; for (let n = 1; n <= 5; n++) { const u = n / 5; v.frequency.linearRampToValueAtTime(hz * off * (from[1] + (f - from[1]) * u) * (1 + (rnd() - 0.5) * 0.07), at + sec * (from[0] + (k - from[0]) * u)); } }
    v.connect(g).connect(beat); v.start(at); v.stop(end + 0.05);
  }
  beat.connect(torn); for (const [hz, q, vol] of o.mouth) { const f = filter(c, 'bandpass', hz * (0.96 + rnd() * 0.08), q), g = c.createGain(); g.gain.value = vol; torn.connect(f).connect(g).connect(all); } all.connect(dst);
}

/** One syllable said backwards: it swells and is bitten off. */
function mutter(s: Synth, dst: AudioNode, delay: number, len: number, hz: number, vol: number) {
  s.burst(dst, 'bandpass', hz, hz * 1.25, len + 0.05, vol, 5, { delay, attack: len }); s.burst(dst, 'bandpass', 2300 + hz * 0.6, 2900, len + 0.03, vol * 0.45, 3.5, { delay, attack: len });
}
export const voice: ArchetypeVoice = {
  sting(s, bus, at, seed) {
    const d = at - s.ctx.currentTime, r = dice(seed);
    // It glides in behind its veil: air, and under it something that is already far too low.
    s.tone(bus.sub, 'sine', 38, 58, 0.30, 0.34, { delay: d, attack: 0.24 }); s.burst(bus.mid, 'bandpass', 700, 1700, 0.13, 0.16, 1.2, { delay: d, attack: 0.10 });
    // The cloth is ripped: hundreds of threads one after the other.
    s.ticks(bus.high, 34, 0.15, 5200, 9800, 0.55, 2.5, d + 0.12); s.burst(bus.high, 'highpass', 6200, 8800, 0.17, 0.32, 0.8, { delay: d + 0.12, attack: 0.05 }); s.burst(bus.mid, 'bandpass', 1500, 2600, 0.16, 0.35, 1.6, { delay: d + 0.125, attack: 0.03 });
    // The jaw goes, and the choir comes out of it.
    s.tone(bus.sub, 'sine', 118, 46, 0.52, 1.5, { delay: d + 0.28, hold: 0.06 }); s.tone(bus.sub, 'triangle', 74, 52, 0.40, 0.55, { delay: d + 0.285, hold: 0.10 });
    s.burst(bus.high, 'highpass', 7800, 6200, 0.05, 1.0, 0.7, { delay: d + 0.279 }); s.burst(bus.mid, 'bandpass', 900, 420, 0.045, 1.1, 3, { delay: d + 0.281 });
    scream(s, bus.mid, at + 0.283, 0.50, { folds: [392, 415, 554, 587, 831, 1175], bend: [[0, 0.72], [0.12, 1.08], [0.55, 1.16], [1, 0.84]], mouth: [[930, 5, 1], [1480, 6, 0.9], [2750, 5, 0.75]], rough: [46, 0.55], tear: 0.8, vol: 1.15 }, r);
    // Static: the choir is on a tape that has been used too often.
    s.burst(bus.high, 'bandpass', 8200, 6600, 0.44, 0.34, 0.7, { delay: d + 0.30, hold: 0.20 }); for (let i = 0; i < 5; i++) s.burst(bus.high, 'highpass', 6500, 7500, 0.018, 0.5, 1, { delay: d + 0.33 + r() * 0.2 });
    // Sucked away.
    s.burst(bus.mid, 'bandpass', 2600, 300, 0.26, 0.4, 1.1, { delay: d + 0.60, attack: 0.02 }); s.tone(bus.sub, 'sine', 62, 30, 0.34, 0.5, { delay: d + 0.62 });
  },
  tell(s, dst, heat) {
    // A hum that cannot hold its note, and words on top of it.
    const n = 5 + Math.floor(Math.random() * 5), pace = 0.27 - heat * 0.12, sec = n * pace + 0.5, hz = 118 + Math.random() * 26 + heat * 22, vol = 0.30 + heat * 0.22;
    s.tone(dst, 'triangle', hz, hz * (Math.random() < 0.5 ? 0.88 : 1.09), sec, vol * 0.50, { attack: sec * 0.35, hold: sec * 0.3 }); s.tone(dst, 'sine', hz * 1.503, hz * 1.36, sec * 0.9, vol * 0.24, { delay: 0.1, attack: sec * 0.4, hold: sec * 0.2 });
    let t = 0.12; for (let i = 0; i < n; i++) { const len = pace * (0.45 + Math.random() * 0.5); mutter(s, dst, t, len, [620, 880, 1150, 1500, 760][Math.floor(Math.random() * 5)], vol * (0.6 + Math.random() * 0.6)); t += pace * (0.8 + Math.random() * 0.5); }
    return sec + 0.4 + (1 - heat) * (1 + Math.random() * 2.4);
  },
  pain(s, dst) {
    const at = s.ctx.currentTime + 0.01; scream(s, dst, at, 1.3, { folds: [370, 392, 523, 740], bend: [[0, 0.8], [0.08, 1.3], [0.5, 1.05], [1, 0.42]], mouth: [[980, 4, 1], [1650, 5, 0.8], [2900, 4, 0.5]], rough: [38, 0.6], tear: 0.7, vol: 1.1, cut: 0.6 });
    s.burst(dst, 'highpass', 5000, 3000, 0.9, 0.22, 0.7, { attack: 0.05 }); s.tone(dst, 'sine', 130, 48, 0.5, 0.8); s.ticks(dst, 16, 0.5, 2500, 6000, 0.3); return 1.3;
  },
};
