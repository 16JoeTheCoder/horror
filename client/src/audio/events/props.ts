// Things that are funny once. A duck, a cushion, a fish on a board; cans on a string, which are not funny at all; and a badge that does
// something to a friend's voice.
import type { Vec3 } from '../../../../shared/protocol';
import type { Make } from '../../horror/events/types';
import { type Synth, filter, shaper } from '../Synth';
import { Outlet } from './outlet';

const r = Math.random;
/** In when it is trodden on, out when the foot leaves: twice, and the second one is worse. */
function duck(s: Synth, o: AudioNode) {
  const c = s.ctx, nose = filter(c, 'bandpass', 1750, 2.2), f = 0.94 + r() * 0.12; nose.connect(o);
  for (const [t, a, b, len, v] of [[0, 640, 1480, 0.10, 1], [0.10, 1480, 1120, 0.09, 0.9], [0.27, 980, 1300, 0.07, 0.5], [0.34, 1300, 720, 0.16, 0.45]]) { s.tone(nose, 'sawtooth', a * f, b * f, len, v, { delay: t, attack: 0.008, hold: len * 0.5 }); s.tone(o, 'triangle', a * f, b * f, len, v * 0.35, { delay: t, attack: 0.008, hold: len * 0.5 }); s.burst(o, 'bandpass', 2600, 1800, len, v * 0.16, 1.4, { delay: t, attack: 0.02 }); }
}
/** Lips of wet rubber: every flap a little puff of its own, slower and slower, and one more when you thought it was over. */
function cushion(s: Synth, o: AudioNode) {
  const c = s.ctx, torn = shaper(c, 0.35), body = filter(c, 'bandpass', 340, 0.9); body.connect(torn).connect(filter(c, 'highpass', 60, 0.7)).connect(o); let t = 0, hz = 92 + r() * 24;
  for (const [len, to] of [[0.62 + r() * 0.25, 58], [0.16, 74]]) { const end = t + len, from = hz; while (t < end) { const k = 1 - (end - t) / len, f = from + (to - from) * k; s.tone(body, 'sawtooth', f * 3.1, f * 1.7, 0.75 / f, 1.1 * (1 - 0.5 * k), { delay: t }); t += (1 + (r() - 0.5) * 0.34) / f; } s.burst(o, 'bandpass', 760, 420, len, 0.14, 1.6, { delay: t - len, attack: 0.03 }); t += 0.09; hz = 96; }
  s.ticks(o, 9, 0.8, 500, 1500, 0.3, 6, 0.1);
}
/** A chip, a speaker behind plastic scales, and the little motor that bends him to the beat. */
function fish(s: Synth, o: AudioNode) {
  const c = s.ctx, tin = filter(c, 'bandpass', 1650, 1.1), B = 0.21, tune: [number, number, number][] = [[0, 587.3, 1], [1, 740, 1], [2, 880, 1.5], [3.5, 740, 0.5], [4, 784, 1], [5, 659.3, 1], [6, 587.3, 2], [8, 659.3, 1], [9, 740, 0.5], [9.5, 659.3, 0.5], [10, 587.3, 1], [11, 440, 1], [12, 587.3, 3]]; tin.connect(o);
  for (const [b, hz, n] of tune) s.tone(tin, 'square', hz, hz * (b === 12 ? 0.93 : 1), n * B, 0.42, { delay: 0.12 + b * B, hold: n * B * 0.75 }); // the battery gives in on the last note
  for (let b = 0; b < 15; b += 2) { s.tone(tin, 'square', b % 4 ? 220 : 146.8, b % 4 ? 220 : 146.8, 0.12, 0.3, { delay: 0.12 + b * B, hold: 0.07 }); const t = 0.12 + (b + 1) * B; s.burst(o, 'bandpass', 480, 700, 0.12, 0.2, 5, { delay: t, attack: 0.02 }); s.burst(o, 'lowpass', 700, 240, 0.05, 0.6, 1, { delay: t + 0.12 }); s.burst(o, 'bandpass', 2200, 1500, 0.02, 0.25, 4, { delay: t + 0.125 }); }
}
/** Three cans that have waited for an ankle: together, then each for itself, then one that rolls away. */
function cans(s: Synth, o: AudioNode) {
  s.tone(o, 'triangle', 1480, 690, 0.12, 0.5); s.burst(o, 'highpass', 3200, 2400, 0.03, 0.8);
  for (let i = 0; i < 3; i++) { const f = 0.86 + i * 0.13 + r() * 0.06; let t = 0.03 + r() * 0.05, gap = 0.2 + r() * 0.09, v = 1; for (let hit = 0; hit < 7; hit++) { for (const [hz, k, len] of [[617, 0.42, 0.13], [1342, 0.4, 0.10], [2310, 0.3, 0.07], [3720, 0.18, 0.04]]) s.tone(o, 'triangle', hz * f, hz * f * 0.985, len, k * v, { delay: t }); s.burst(o, 'bandpass', 2900 * f, 1900, 0.022, v, 1.6, { delay: t }); t += gap * (0.9 + r() * 0.2); gap *= 0.74; v *= 0.78; } }
  for (let i = 0; i < 9; i++) s.tone(o, 'triangle', 1210 + r() * 160, 1190, 0.05, 0.16 * (1 - i / 10), { delay: 0.75 + i * 0.085 }); s.burst(o, 'bandpass', 1500, 900, 0.8, 0.12, 3, { delay: 0.7, attack: 0.1 });
}
const LONG = { duck: 0.8, cushion: 1.7, fish: 4 } as const, MAKE = { duck, cushion, fish } as const;

export const make: Make = stage => {
  const out = new Outlet(stage), busy = new Map<number, GainNode>();
  return {
    clear() { out.clear(); busy.clear(); },
    /** In the lobby too: a badge lasts from one match to the next draw. */
    snapshot(s) { for (const p of s.players) if (p.id !== stage.id) stage.voice.badge(p.id, p.badge); },
    event(e) {
      if (e.kind === 'comic_prop') { if (!out.on) return; const again = busy.get(e.id); if (again) out.cut(again); const g = out.at(e.p, e.prop === 'duck' ? 0.6 : 0.55, LONG[e.prop], e.prop === 'fish' ? 5 : 6); busy.set(e.id, g); MAKE[e.prop](stage.sfx.synth, g); return; }
      if (e.kind !== 'wire' || !out.on) return; const s = stage.sfx.synth, p: Vec3 = e.p;
      if (e.what === 'snap') { cans(s, out.at(p, 0.6, 2, 12)); return; }
      const g = out.at(p, 0.22, 1, 2.5); s.tone(g, 'triangle', 620, 940, 0.24, 0.5, { attack: 0.05 }); for (const t of [0.26, 0.41, 0.5]) { s.tone(g, 'triangle', 1340 + r() * 300, 1300, 0.09, 0.4, { delay: t }); s.burst(g, 'bandpass', 2700, 1900, 0.018, 0.5, 3, { delay: t }); } // pulled tight, and the cans touch
    },
  };
};
