// The Frame-Skip, heard: a tape that is cut and glued. Every sound of it starts at once and stops at once, and between them there is nothing.
import type { ArchetypeVoice } from '../../horror/types';
import { type Synth, filter, shaper } from '../Synth';

/** A splice going over the head: a pop, and the wow of the reel behind it. */
function splice(s: Synth, dst: AudioNode, delay: number, v: number) {
  s.burst(dst, 'highpass', 6500, 5200, 0.012, 1.5 * v, 0.8, { delay }); s.burst(dst, 'bandpass', 2600, 1500, 0.020, 1.3 * v, 1.2, { delay }); s.tone(dst, 'square', 310, 74, 0.035, 0.5 * v, { delay });
}
/** Opens at once, closes at once. */
function gate(s: Synth, dst: AudioNode, from: number, to: number, vol: number): GainNode {
  const g = s.ctx.createGain(); g.gain.value = 0; g.gain.setValueAtTime(vol, from); g.gain.setValueAtTime(0, to); g.connect(dst); return g;
}
/** A scream recorded far too loud: three throats a quarter tone apart, chopped, and the noise of the tape torn with them. */
function shriek(s: Synth, dst: AudioNode, at: number, sec: number, hz: number) {
  const c = s.ctx, d = at - c.currentTime, rip = shaper(c, 0.9), chop = c.createGain(), lfo = c.createOscillator(), deep = c.createGain(); chop.gain.value = 0.62; lfo.type = 'square'; lfo.frequency.value = 43; deep.gain.value = 0.38; lfo.connect(deep).connect(chop.gain); lfo.start(at); lfo.stop(at + sec);
  rip.connect(filter(c, 'peaking', 1850, 1.4, 9)).connect(filter(c, 'highpass', 620)).connect(chop).connect(dst);
  for (const m of [1, 1.031, 1.417]) s.tone(rip, 'sawtooth', hz * m, hz * m * 1.09, sec, 0.34, { delay: d, hold: sec }); s.burst(rip, 'bandpass', 2300, 2700, sec, 0.9, 0.9, { delay: d, hold: sec });
}

export const voice: ArchetypeVoice = {
  sting(s, bus, at, seed) {
    const d = at - s.ctx.currentTime, k = 1 + (seed % 7) / 60; // the pictures change at 0, 250, 500 and 750 ms, and so does this
    splice(s, bus.high, d, 0.7); s.tone(bus.sub, 'sine', 64, 47, 0.13, 0.5, { delay: d }); const hum = gate(s, bus.mid, at + 0.004, at + 0.19, 0.10); s.tone(hum, 'triangle', 1180 * k, 1180 * k, 0.19, 0.7, { delay: d, hold: 0.19 });
    splice(s, bus.high, d + 0.25, 1); s.tone(bus.sub, 'sine', 70, 46, 0.16, 0.8, { delay: d + 0.25 }); shriek(s, gate(s, bus.mid, at + 0.25, at + 0.31, 0.5), at + 0.25, 0.06, 640 * k);
    splice(s, bus.high, d + 0.5, 1.5); s.tone(bus.sub, 'triangle', 74, 48, 0.25, 1.25, { delay: d + 0.5, hold: 0.16 }); shriek(s, gate(s, bus.mid, at + 0.5, at + 0.75, 1), at + 0.5, 0.25, 880 * k); s.burst(gate(s, bus.high, at + 0.5, at + 0.75, 1), 'highpass', 6400, 7600, 0.26, 0.55, 0.7, { delay: d + 0.5, hold: 0.25 });
    splice(s, bus.high, d + 0.75, 0.6); // and the tape has run out
  },
  /** Two or three pictures of it: pops, exactly a quarter of a second apart, each with a shred of a voice stuck to it. */
  tell(s, dst, heat) {
    const n = 2 + Math.round(heat * 3), out = s.gain(0.5 + 0.35 * heat, dst); for (let i = 0; i < n; i++) { splice(s, out, i * 0.25, 0.55 + 0.45 * Math.random()); const hz = 420 + 260 * Math.random(); s.tone(out, 'sawtooth', hz, hz, 0.045 + 0.05 * heat, 0.16, { delay: i * 0.25 + 0.004, hold: 0.04 }); s.burst(out, 'bandpass', 1900, 1900, 0.07, 0.35, 2, { delay: i * 0.25 + 0.006, hold: 0.05 }); }
    return n * 0.25 + (heat > 0.8 ? 0.25 : 1.4 - 0.8 * heat) + Math.random() * 1.6 * (1 - heat);
  },
  pain(s, to) { const dst = s.gain(0.4, to), t = s.ctx.currentTime + 0.01; for (const [a, b, hz] of [[0, 0.25, 760], [0.25, 0.5, 990], [0.625, 0.75, 610], [0.875, 1.2, 1120]]) { splice(s, dst, a, 1.2); shriek(s, gate(s, dst, t + a, t + b, 0.8), t + a, b - a, hz); } s.tone(dst, 'sine', 96, 41, 0.5, 0.8); return 1.3; },
};
