// The Spindle: dry joints. Nothing in it is wet, nothing rings; it is all knuckles, and then a neck.
import type { ArchetypeVoice } from '../../horror/types';
import type { Synth } from '../Synth';
import { dice, scream } from './confessor';

/** One joint that gives: a snap, and the hollow bone behind it. */
function pop(s: Synth, dst: AudioNode, delay: number, vol: number, size = 1) {
  const f = (1500 + Math.random() * 1700) / size; s.burst(dst, 'bandpass', f, f * 0.55, 0.016 * size, vol * 1.5, 5, { delay }); s.burst(dst, 'highpass', 5200, 4200, 0.004, vol * 0.7, 0.8, { delay }); s.tone(dst, 'triangle', 420 / size, 190 / size, 0.022 * size, vol * 0.55, { delay: delay + 0.001 });
}
export const voice: ArchetypeVoice = {
  sting(s, bus, at, seed) {
    const d = at - s.ctx.currentTime, r = dice(seed);
    // Two hands on the glass, not quite together, ten fingertips after them.
    for (const [t, v] of [[0.012, 1], [0.052, 0.85]]) { s.tone(bus.sub, 'sine', 105, 50, 0.16, 0.95 * v, { delay: d + t }); s.burst(bus.mid, 'bandpass', 950, 380, 0.05, 0.9 * v, 1.6, { delay: d + t }); s.burst(bus.high, 'highpass', 6500, 5200, 0.014, 0.7 * v, 0.8, { delay: d + t }); }
    for (let i = 0; i < 10; i++) pop(s, bus.mid, d + 0.02 + i * 0.0085 + r() * 0.004, 0.30);
    // The neck: vertebra after vertebra as the head comes down, then all of it at once.
    for (let i = 0; i < 6; i++) pop(s, bus.mid, d + 0.13 + i * 0.019, 0.35 + i * 0.09, 1.2); pop(s, bus.mid, d + 0.262, 1.3, 2.1); s.burst(bus.high, 'highpass', 7600, 6000, 0.03, 1.0, 0.7, { delay: d + 0.262 });
    s.tone(bus.sub, 'sine', 82, 46, 0.56, 2.5, { delay: d + 0.268, hold: 0.16 }); s.tone(bus.sub, 'triangle', 66, 50, 0.38, 1.0, { delay: d + 0.28, hold: 0.1 });
    // It rattles 22 times a second, exactly as the jaw does in the picture.
    scream(s, bus.mid, at + 0.275, 0.42, { folds: [1046, 1108, 1480, 1567, 740], bend: [[0, 0.6], [0.10, 1.12], [0.6, 1.24], [1, 1.5]], mouth: [[1250, 5, 0.9], [2100, 6, 1], [2950, 5, 0.8]], rough: [22, 0.8], tear: 0.6, vol: 1.1, cut: 0.72 }, r);
    for (let i = 0; i < 7; i++) { s.burst(bus.high, 'bandpass', 7200, 6200, 0.02, 0.6, 2, { delay: d + 0.29 + i / 22 }); pop(s, bus.mid, d + 0.29 + i / 22, 0.35); }
    // Up and out of the picture.
    s.burst(bus.mid, 'bandpass', 700, 3000, 0.2, 0.5, 1.3, { delay: d + 0.57, attack: 0.05 }); s.burst(bus.high, 'highpass', 6000, 9000, 0.16, 0.3, 0.7, { delay: d + 0.58, attack: 0.05 }); for (let i = 0; i < 5; i++) pop(s, bus.mid, d + 0.60 + i * 0.03, 0.4 - i * 0.06);
  },
  tell(s, dst, heat) {
    // Runs of clicks that get faster, a pause, and one that is late.
    const vol = 0.5 + heat * 0.25; let t = 0; for (let run = 0; run < 1 + Math.floor(Math.random() * 2 + heat); run++) {
      const n = 5 + Math.floor(Math.random() * 6 + heat * 5); let gap = 0.095 - heat * 0.035; for (let i = 0; i < n; i++) { pop(s, dst, t, vol * (0.5 + Math.random() * 0.6), 0.8 + Math.random() * 0.8); t += gap * (0.75 + Math.random() * 0.5); gap *= 0.93; } t += 0.22 + Math.random() * 0.2;
    } pop(s, dst, t, vol * 1.25, 1.9); return t + 0.35 + (1 - heat) * (0.9 + Math.random() * 2.2);
  },
  pain(s, dst) {
    scream(s, dst, s.ctx.currentTime + 0.01, 1.3, { folds: [880, 932, 1318], bend: [[0, 0.7], [0.06, 1.5], [0.4, 1.1], [1, 0.5]], mouth: [[1400, 4, 1], [2300, 5, 0.9], [3100, 4, 0.5]], rough: [22, 0.8], tear: 0.6, vol: 1.1, cut: 0.55 });
    for (let i = 0; i < 16; i++) pop(s, dst, Math.random() * 0.9, 0.5 + Math.random() * 0.5, 1 + Math.random()); s.tone(dst, 'sine', 120, 50, 0.4, 0.7); return 1.3;
  },
};
