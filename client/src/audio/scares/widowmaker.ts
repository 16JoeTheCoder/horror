// The Widowmaker, heard: dead timber taking weight in a windless wood, and hide stretched over it. No wind ever answers
// it. In your face it is a whole trunk folding, then splitting.
import type { ArchetypeVoice } from '../../horror/types';
import { type Synth, filter, shaper } from '../Synth';

/** A limb taking weight: the slow stick-slip groan of wet hardwood, pitch falling as it gives. */
function creak(s: Synth, dst: AudioNode, delay: number, sec: number, hz0: number, hz1: number, vol: number, slip = 26) {
  const c = s.ctx, t = c.currentTime + delay, rip = shaper(c, 0.42), g = s.gain(vol, dst), am = c.createGain(), lfo = c.createOscillator(), depth = c.createGain();
  am.gain.value = 0.55; lfo.type = 'triangle'; lfo.frequency.setValueAtTime(slip, t); lfo.frequency.linearRampToValueAtTime(slip * 0.62, t + sec); depth.gain.value = 0.45; lfo.connect(depth).connect(am.gain); lfo.start(t); lfo.stop(t + sec + 0.08);
  // two body tones beating a little: the same piece of wood in two modes
  for (const [m, v] of [[1, 0.9], [1.023, 0.7], [2.02, 0.32]]) s.tone(rip, 'sawtooth', hz0 * m, hz1 * m, sec, v, { delay, attack: sec * 0.14, hold: sec * 0.52 });
  s.burst(rip, 'bandpass', hz0 * 6.5, hz1 * 5.2, sec, 0.7, 2.6, { delay, attack: sec * 0.2, hold: sec * 0.4 });
  rip.connect(filter(c, 'highpass', 55)).connect(am); am.connect(filter(c, 'bandpass', hz0 * 4.4, 2.2)).connect(g); am.connect(filter(c, 'bandpass', hz0 * 11.0, 3.0)).connect(g);
  // the fibres that let go one by one along the way
  s.ticks(g, Math.round(sec * slip * 0.55), sec * 0.82, hz0 * 9.5, hz0 * 17, 0.16 * Math.min(1, vol * 2.2), 7, delay + sec * 0.06);
}
/** One dry crack, splitting along the grain: the wood first, then a tail of splinters. */
function split(s: Synth, dst: AudioNode, delay: number, vol: number, hz = 1700, low = 150) {
  const f = hz * (0.88 + Math.random() * 0.24);
  s.burst(dst, 'bandpass', f, f * 0.36, 0.05, vol * 1.45, 2.4, { delay }); s.burst(dst, 'highpass', 4200, 3200, 0.012, vol * 0.85, 0.8, { delay });
  s.burst(dst, 'bandpass', f * 2.3, f * 1.1, 0.03, vol * 0.6, 4, { delay: delay + 0.008 }); s.tone(dst, 'triangle', low, low * 0.45, 0.09, vol * 0.55, { delay });
  s.ticks(dst, 7, 0.085, f * 0.9, f * 2.6, vol * 0.30, 6, delay + 0.012);
}
/** Wet hide, stretched past what it will take: a long damp pull, then the little snaps of it going. */
function stretch(s: Synth, dst: AudioNode, delay: number, sec: number, vol: number) {
  s.burst(dst, 'bandpass', 420, 1500, sec, vol * 0.62, 3.2, { delay, attack: sec * 0.45, hold: sec * 0.18 });
  s.burst(dst, 'bandpass', 1900, 3400, sec * 0.8, vol * 0.24, 7, { delay: delay + sec * 0.2, attack: sec * 0.3 });
  s.ticks(dst, Math.round(sec * 34), sec * 0.86, 700, 2300, vol * 0.24, 11, delay + 0.01);
}
/** A heavy foot of timber on soft ground. */
function land(s: Synth, dst: AudioNode, delay: number, hz: number, vol: number) {
  s.tone(dst, 'sine', hz, hz * 0.52, 0.30, vol, { delay, hold: 0.04 }); s.tone(dst, 'triangle', hz * 1.7, hz * 0.8, 0.12, vol * 0.35, { delay });
  s.burst(dst, 'lowpass', 240, 90, 0.22, vol * 0.8, 1.1, { delay });
}
/** It is burning: hiss, sap, and the crackle of the seam walking up the trunk. */
function burning(s: Synth, dst: AudioNode, delay: number, sec: number, vol: number) {
  s.burst(dst, 'bandpass', 2400, 5200, sec, vol * 0.42, 0.9, { delay, attack: 0.03, hold: sec * 0.35 }); s.burst(dst, 'highpass', 5200, 7200, sec, vol * 0.28, 0.7, { delay, attack: 0.02, hold: sec * 0.3 });
  s.burst(dst, 'lowpass', 170, 110, sec, vol * 0.55, 0.8, { delay, attack: 0.05, hold: sec * 0.3 });
  s.ticks(dst, Math.round(sec * 44), sec * 0.9, 1400, 5200, vol * 0.34, 5, delay + 0.01);
}

export const voice: ArchetypeVoice = {
  sting(s, bus, at, seed) {
    const d = at - s.ctx.currentTime, k = 1 + (seed % 7) / 90, r = () => Math.random();
    // 0-100 ms: the branches come down round the lens, one side a moment before the other; hide draws tight.
    creak(s, bus.mid, d, 0.16, 175 * k, 120 * k, 0.50, 34); creak(s, bus.mid, d + 0.040, 0.16, 192 * k, 128 * k, 0.46, 36);
    split(s, bus.mid, d + 0.018, 0.34, 1900, 130); stretch(s, bus.mid, d + 0.02, 0.15, 0.45);
    // 100-270 ms: the whole trunk bows over you: a long falling groan, lower and lower.
    creak(s, bus.mid, d + 0.095, 0.30, 138 * k, 62 * k, 0.85, 24); creak(s, bus.sub, d + 0.11, 0.26, 82, 46, 0.55, 18);
    split(s, bus.mid, d + 0.15, 0.42, 1450, 110); split(s, bus.mid, d + 0.205, 0.34, 1600, 120);
    s.burst(bus.high, 'highpass', 6500, 5800, 0.03, 0.5, 0.7, { delay: d + 0.02 }); s.burst(bus.high, 'highpass', 7000, 6200, 0.025, 0.42, 0.7, { delay: d + 0.10 });
    // 270 ms: the cage shuts. Weight. A creak that is almost a voice, because a trunk that big should not groan that low.
    const hit = d + 0.268; land(s, bus.sub, hit, 74 * k, 2.2); s.tone(bus.sub, 'triangle', 58, 44, 0.50, 0.9, { delay: hit, hold: 0.14 });
    creak(s, bus.mid, hit, 0.34, 118 * k, 70 * k, 1.0, 30); creak(s, bus.mid, hit + 0.02, 0.30, 236 * k, 150 * k, 0.5, 40);
    split(s, bus.mid, hit, 0.9, 1350, 96); split(s, bus.high, hit + 0.006, 0.6, 2600, 200); s.burst(bus.high, 'highpass', 6800, 6000, 0.035, 0.8, 0.7, { delay: hit });
    stretch(s, bus.mid, hit + 0.05, 0.24, 0.75);
    // 330-600 ms: held. It keeps leaning, timber complaining in pulses; the hide has nothing left to give.
    for (let i = 0; i < 4; i++) creak(s, bus.mid, hit + 0.10 + i * 0.072 + r() * 0.02, 0.11, (104 + i * 9) * k, 76 * k, 0.46 + 0.08 * i, 38);
    s.ticks(bus.mid, 18, 0.26, 900, 2400, 0.22, 8, hit + 0.08);
    // 560-760 ms: fire finds the seam. It splits from the ground up, the two halves part, and the groan falls away with it.
    const b = d + 0.565; burning(s, bus.mid, b, 0.24, 0.62); burning(s, bus.high, b, 0.24, 0.55);
    for (let i = 0; i < 6; i++) split(s, bus.mid, b + i * 0.026 + r() * 0.012, 0.85 - i * 0.1, 1500 + i * 260, 110 - i * 8);
    creak(s, bus.mid, b + 0.01, 0.17, 96 * k, 44 * k, 0.75, 22);
    s.tone(bus.sub, 'sine', 68, 40, 0.26, 0.9, { delay: b + 0.02, hold: 0.05 });
    s.burst(bus.high, 'highpass', 6000, 9000, 0.14, 0.3, 0.7, { delay: b + 0.05, attack: 0.03 });
  },
  tell(s, dst, heat) {
    // One creaking bough, and the wood is otherwise dead quiet: no wind behind it, nothing for it to hide in.
    const vol = 0.55 + 0.35 * heat, k = 0.9 + Math.random() * 0.25, sec = 0.55 + 0.25 * Math.random() + 0.25 * heat;
    creak(s, dst, 0, sec, (150 - 26 * heat) * k, (96 - 18 * heat) * k, vol, 22 + 8 * heat);
    split(s, dst, sec * (0.72 + 0.16 * Math.random()), vol * (0.42 + 0.25 * heat), 1500 * k, 105);
    if (heat > 0.75 && Math.random() < 0.4) { creak(s, dst, sec + 0.11, 0.34, 92, 58, vol * 0.7, 20); split(s, dst, sec + 0.30, vol * 0.5, 1250, 92); return sec + 0.62 + Math.random() * 0.3; }
    return sec + 0.14 + (1 - heat) * (0.7 + Math.random() * 1.8);
  },
  pain(s, to) {
    // Shot enough: it burns from the seam out, every splinter letting go, and comes apart.
    const dst = s.gain(0.5, to), r = () => Math.random(); burning(s, dst, 0, 1.12, 1.5);
    for (let i = 0; i < 12; i++) split(s, dst, 0.02 + i * 0.072 + r() * 0.03, 0.9 - i * 0.045, 1500 + r() * 900, 140 - i * 6);
    creak(s, dst, 0.0, 0.46, 150, 74, 1.15, 28); creak(s, dst, 0.34, 0.52, 112, 48, 1.05, 22); creak(s, dst, 0.70, 0.46, 86, 40, 0.9, 18);
    stretch(s, dst, 0.06, 0.34, 0.9); stretch(s, dst, 0.58, 0.42, 0.85);
    land(s, dst, 0.84, 64, 1.3); s.ticks(dst, 22, 0.9, 1100, 4200, 0.3, 7, 0.12);
    return 1.3;
  },
};
