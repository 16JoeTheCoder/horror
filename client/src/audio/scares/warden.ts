// The Warden, heard: iron over concrete, all night, and it does not come any faster when it comes for you. What he does to you is felt first.
import type { ArchetypeVoice } from '../../horror/types';
import { type Synth, filter, shaper } from '../Synth';

/** One link that catches and lets go: a clank with no note in it. */
function clank(s: Synth, dst: AudioNode, delay: number, v: number) {
  const f = 0.9 + Math.random() * 0.2; for (const [hz, vol, sec] of [[388, 0.40, 0.24], [743, 0.34, 0.30], [1271, 0.26, 0.24], [2190, 0.18, 0.16], [3420, 0.10, 0.09]]) s.tone(dst, 'triangle', hz * f, hz * f * 0.985, sec, vol * v, { delay }); s.burst(dst, 'bandpass', 2900 * f, 1700, 0.022, 0.9 * v, 1.2, { delay }); s.tone(dst, 'sine', 148 * f, 78, 0.09, 0.5 * v, { delay });
}
/** Links dragged over a rough floor. */
function drag(s: Synth, dst: AudioNode, delay: number, sec: number, v: number) {
  s.burst(dst, 'bandpass', 880, 1240, sec, 0.55 * v, 2.2, { delay, attack: sec * 0.25, hold: sec * 0.35 }); s.burst(dst, 'bandpass', 2700, 2100, sec, 0.26 * v, 4, { delay, attack: sec * 0.2, hold: sec * 0.4 }); s.burst(dst, 'lowpass', 190, 140, sec, 0.65 * v, 1, { delay, attack: sec * 0.3, hold: sec * 0.3 });
  s.ticks(dst, Math.round(sec * 26), sec * 0.9, 1500, 4600, 0.5 * v, 9, delay);
}
/** A chest like a boiler. */
function roar(s: Synth, dst: AudioNode, delay: number, sec: number, hz: number, v: number) {
  const c = s.ctx, rip = shaper(c, 0.6), g = s.gain(v, dst), shake = c.createGain(), lfo = c.createOscillator(), deep = c.createGain(), t = c.currentTime + delay; shake.gain.value = 0.7; lfo.frequency.value = 24; deep.gain.value = 0.3; lfo.connect(deep).connect(shake.gain); lfo.start(t); lfo.stop(t + sec + 0.1);
  rip.connect(filter(c, 'highpass', 90)).connect(shake); shake.connect(filter(c, 'bandpass', 480, 1.4)).connect(g); shake.connect(filter(c, 'bandpass', 1050, 2)).connect(g); shake.connect(filter(c, 'bandpass', 2300, 3)).connect(g);
  for (const [m, vol] of [[1, 0.6], [1.02, 0.5], [2.01, 0.3]]) s.tone(rip, 'sawtooth', hz * m * 1.25, hz * m * 0.8, sec, vol, { delay, attack: 0.03, hold: sec * 0.55 }); s.burst(rip, 'bandpass', 700, 520, sec, 0.8, 0.8, { delay, attack: 0.03, hold: sec * 0.5 });
}

export const voice: ArchetypeVoice = {
  sting(s, bus, at, seed) {
    const d = at - s.ctx.currentTime, k = 1 + (seed % 7) / 90;
    // Gauntlets on the harness, the pull, and then the whole weight of him.
    s.tone(bus.sub, 'sine', 80, 52, 0.12, 0.8, { delay: d }); clank(s, bus.mid, d + 0.004, 0.35); s.burst(bus.high, 'highpass', 6500, 6000, 0.03, 0.55, 0.7, { delay: d }); s.burst(bus.mid, 'bandpass', 600, 1500, 0.14, 0.18, 1.4, { delay: d + 0.12, attack: 0.05 });
    const hit = d + 0.275; s.tone(bus.sub, 'sine', 74 * k, 50, 0.62, 2.0, { delay: hit, hold: 0.24 }); s.tone(bus.sub, 'triangle', 62 * k, 46, 0.50, 0.9, { delay: hit, hold: 0.16 }); s.tone(bus.sub, 'sine', 56, 44, 0.42, 1.1, { delay: hit + 0.13, hold: 0.1 });
    roar(s, bus.mid, hit, 0.36, 92 * k, 0.75); clank(s, bus.mid, hit, 0.40); s.burst(bus.high, 'highpass', 6800, 6100, 0.04, 0.8, 0.7, { delay: hit }); s.ticks(bus.high, 26, 0.32, 6200, 10500, 0.32, 5, hit + 0.01); // the sparks
    s.tone(bus.sub, 'sine', 66, 42, 0.26, 1.0, { delay: d + 0.62 }); s.ticks(bus.mid, 6, 0.16, 1300, 3000, 0.16, 8, d + 0.62);
  },
  tell(s, dst, heat) {
    const o = s.gain(0.75 + 0.35 * heat, dst), sec = 0.75 - 0.25 * heat; drag(s, o, 0, sec, 0.9); clank(s, o, sec * (0.7 + 0.3 * Math.random()), 0.45 + 0.35 * Math.random()); if (Math.random() < 0.3 + 0.4 * heat) clank(s, o, sec + 0.10, 0.3); s.tone(o, 'sine', 72, 44, 0.24, 0.9, { delay: sec * 0.15 }); // his boot
    if (heat > 0.8 && Math.random() < 0.3) roar(s, o, 0.1, 0.7, 70, 0.45); return sec + 0.18 + (1 - heat) * (0.5 + Math.random() * 1.2);
  },
  pain(s, to) { const dst = s.gain(0.4, to); roar(s, dst, 0, 1.25, 104, 1.6); s.tone(dst, 'sine', 78, 40, 0.5, 1); drag(s, dst, 0.35, 0.5, 0.8); clank(s, dst, 0.42, 0.9); clank(s, dst, 0.75, 0.6); return 1.3; },
};
