// The Seamstress: she has nothing but her ears, so she keeps quiet; her teeth do not. And before she strikes there is no sound at all.
import type { ArchetypeVoice } from '../../horror/types';
import type { Synth } from '../Synth';
import { dice, scream } from './confessor';

/** Teeth on teeth with spit between them. */
function click(s: Synth, dst: AudioNode, delay: number, vol: number, f = 1) {
  s.burst(dst, 'bandpass', 2700 * f, 1500 * f, 0.011, vol * 1.6, 6, { delay }); s.burst(dst, 'bandpass', 980 * f, 560 * f, 0.03, vol * 0.8, 4, { delay: delay + 0.001 }); s.tone(dst, 'sine', 520 * f, 1150 * f, 0.026, vol * 0.24, { delay: delay + 0.012, attack: 0.006 }); s.burst(dst, 'highpass', 5200, 3600, 0.022, vol * 0.18, 0.7, { delay: delay + 0.008, attack: 0.006 });
}
/** When she goes off. The script of the picture (horror/scares/seamstress.ts) opens the jaws at the same moment. */
const NOW = 0.30;
export const voice: ArchetypeVoice = {
  sting(s, bus, at, seed) {
    const d = at - s.ctx.currentTime, r = dice(seed), hit = d + NOW;
    // One damp breath in through the nose, far under -40 dBFS: it is there only for whoever has stopped breathing themselves.
    s.burst(bus.mid, 'bandpass', 900, 1500, 0.19, 0.0011, 1.2, { delay: d + 0.05, attack: 0.11 });
    // Bone, metal and the floor, all in the same sample.
    s.tone(bus.sub, 'sine', 84, 46, 0.56, 2.3, { delay: hit, hold: 0.15 }); s.tone(bus.sub, 'triangle', 70, 48, 0.42, 1.1, { delay: hit + 0.004, hold: 0.12 });
    s.burst(bus.high, 'highpass', 8200, 6200, 0.06, 1.2, 0.7, { delay: hit }); s.burst(bus.mid, 'bandpass', 1300, 380, 0.07, 1.4, 2, { delay: hit }); s.burst(bus.mid, 'bandpass', 2900, 900, 0.05, 1.1, 5, { delay: hit + 0.007 }); s.ticks(bus.mid, 14, 0.09, 1100, 3000, 0.9, 5, hit);
    for (const f of [6400, 7130, 9050]) s.tone(bus.high, 'triangle', f, f * 0.97, 0.22, 0.16, { delay: hit + 0.002 });
    scream(s, bus.mid, at + NOW + 0.012, 0.36, { folds: [523, 554, 622, 987, 1244], bend: [[0, 0.9], [0.10, 1.25], [0.6, 1.1], [1, 0.7]], mouth: [[880, 4, 0.9], [1750, 5, 1], [2850, 5, 0.9]], rough: [62, 0.65], tear: 0.9, vol: 1.2, cut: 0.7 }, r);
    s.burst(bus.high, 'bandpass', 7600, 6400, 0.28, 0.4, 0.8, { delay: hit + 0.02, hold: 0.12 });
    // The jaws close three times across the microphone.
    for (const t of [0.085, 0.155, 0.215]) { click(s, bus.mid, hit + t, 1.2, 0.85); s.burst(bus.high, 'highpass', 7000, 6000, 0.012, 0.8, 0.8, { delay: hit + t }); s.tone(bus.sub, 'sine', 90, 52, 0.07, 0.5, { delay: hit + t }); }
    s.burst(bus.mid, 'bandpass', 1900, 260, 0.24, 0.45, 1.2, { delay: d + 0.59, attack: 0.02 }); click(s, bus.mid, d + 0.72, 0.25); click(s, bus.mid, d + 0.80, 0.2);
  },
  tell(s, dst, heat) {
    // click-click ... click-click. Never one, never three. The pause is what gets shorter.
    const vol = 0.75 + heat * 0.25, pairs = 2 + Math.floor(Math.random() * 2 + heat * 3), gap = 0.115 - heat * 0.04, wait = 0.72 - heat * 0.50; let t = 0;
    for (let i = 0; i < pairs; i++) { const f = 0.92 + Math.random() * 0.16; click(s, dst, t, vol, f); click(s, dst, t + gap, vol * 0.8, f * 1.12); t += gap + wait * (0.9 + Math.random() * 0.2); }
    if (Math.random() < 0.35) s.burst(dst, 'bandpass', 800, 1500, 0.5, 0.10, 1.2, { delay: t, attack: 0.34 }); return t + (1 - heat) * (0.8 + Math.random() * 1.6);
  },
  pain(s, dst) {
    scream(s, dst, s.ctx.currentTime + 0.01, 1.3, { folds: [466, 494, 698, 932], bend: [[0, 1], [0.05, 1.45], [0.5, 1.2], [1, 0.35]], mouth: [[900, 4, 1], [1700, 5, 0.9], [2800, 4, 0.6]], rough: [58, 0.7], tear: 0.8, vol: 1.1, cut: 0.6 });
    for (let i = 0; i < 9; i++) click(s, dst, 0.1 + i * 0.09, 0.6 - i * 0.05); s.tone(dst, 'sine', 125, 46, 0.45, 0.8); return 1.3;
  },
};
