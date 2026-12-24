// The Hollow, heard: nothing, most of the time. It has no steps. Then something a friend of yours really said, from a mouth that is too long
// for it. Without a friend's voice it makes do with the shape of a sentence.
import type { ArchetypeVoice } from '../../horror/types';
import { type Synth, filter, noiseBuffer, shaper } from '../Synth';

/** Where it gets a friend's voice from. VoiceChat fills it in; the clip stays in memory. */
export const friend: { clip: () => AudioBuffer | null } = { clip: () => null };
/** Somebody trying out words: a throat, two moving formants, no language. */
function babble(s: Synth, dst: AudioNode, delay: number, words: number, pitch: number, v: number): number {
  let at = delay; for (let i = 0; i < words; i++) { const d = 0.13 + Math.random() * 0.17, p = pitch * (0.92 + Math.random() * 0.22), a = 420 + Math.random() * 380, b = 950 + Math.random() * 900; const m = filter(s.ctx, 'bandpass', a, 4), n = filter(s.ctx, 'bandpass', b, 6), g = s.gain(v, dst); m.connect(g); n.connect(g); for (const f of [m, n]) { s.tone(f, 'sawtooth', p, p * 0.86, d, 1.1, { delay: at, attack: 0.03, hold: d * 0.5 }); s.burst(f, 'bandpass', b, a, d, 0.25, 1, { delay: at, attack: 0.03 }); } at += d + 0.02 + Math.random() * 0.08; }
  return at;
}
function crack(s: Synth, dst: AudioNode, delay: number, v: number) { s.ticks(dst, 7, 0.14, 1400, 3600, 1.1 * v, 5, delay); s.burst(dst, 'bandpass', 900, 2100, 0.10, 0.7 * v, 5, { delay, attack: 0.02 }); s.burst(dst, 'bandpass', 520, 1300, 0.16, 0.5 * v, 7, { delay: delay + 0.03, attack: 0.05 }); }

export const voice: ArchetypeVoice = {
  sting(s, bus, at, seed, clip) {
    const c = s.ctx, d = at - c.currentTime;
    s.burst(bus.mid, 'bandpass', 700, 1500, 0.11, 0.16, 1.2, { delay: d, attack: 0.07 }); // he draws a breath, as if to say your name
    crack(s, bus.mid, d + 0.125, 0.7); s.ticks(bus.high, 6, 0.13, 6200, 9500, 0.7, 4, d + 0.13);
    const hit = d + 0.28; s.tone(bus.sub, 'sine', 78, 45, 0.46, 1.3, { delay: hit, hold: 0.10 }); s.tone(bus.sub, 'triangle', 58, 46, 0.34, 0.5, { delay: hit }); s.burst(bus.high, 'highpass', 7000, 6000, 0.05, 1.3, 0.7, { delay: hit }); s.burst(bus.high, 'highpass', 6200, 6800, 0.30, 0.22, 0.7, { delay: hit + 0.02, hold: 0.2 });
    // The friend, crushed: played at two speeds at once, both of them wrong, from the loudest place in what was said.
    const g = c.createGain(), rip = shaper(c, 0.8), t = at + 0.28, end = at + 0.60; g.gain.setValueAtTime(0, t - 0.005); g.gain.linearRampToValueAtTime(clip ? 1.5 : 1, t + 0.006); g.gain.setValueAtTime(clip ? 1.5 : 1, end - 0.03); g.gain.exponentialRampToValueAtTime(0.001, end + 0.14); rip.connect(filter(c, 'peaking', 1250, 1.1, 7)).connect(filter(c, 'highpass', 300)).connect(g).connect(bus.mid);
    if (clip) { const from = loudest(clip, 0.45); for (const [rate, vol] of [[0.70, 1], [1.33, 0.6]]) { const b = c.createBufferSource(), v = c.createGain(); b.buffer = clip; b.playbackRate.setValueAtTime(rate, t); b.playbackRate.linearRampToValueAtTime(rate * 0.8, end + 0.1); v.gain.value = vol; b.connect(v).connect(rip); b.start(t, from); b.stop(end + 0.16); } }
    const u = clip ? 0.30 : 0.8, k = 1 + (seed % 9) / 50; for (const m of [1, 1.06, 1.5]) s.tone(rip, 'sawtooth', 390 * m * k, 610 * m * k, 0.42, u * 0.42, { delay: hit, attack: 0.02, hold: 0.24 }); s.burst(rip, 'bandpass', 1100, 1900, 0.42, u, 1.4, { delay: hit, hold: 0.2 });
    s.burst(bus.mid, 'bandpass', 1500, 380, 0.20, 0.5, 1, { delay: d + 0.57, attack: 0.03 });
  },
  tell(s, dst, heat) {
    const o = s.gain(1.1, dst); if (heat > 0.8) { crack(s, o, 0, 0.9); const t = babble(s, o, 0.12, 3, 88, 0.9); return t + 0.5 + Math.random() * 0.7; }
    const said = Math.random() < 0.65 ? friend.clip() : null; if (said) return call(s, o, said) + 3 + Math.random() * 4; if (Math.random() < 0.4) { s.burst(o, 'bandpass', 950, 1900, 0.5, 0.35, 1.5, { attack: 0.3 }); s.burst(o, 'bandpass', 1300, 600, 0.8, 0.3, 1.5, { delay: 0.62, attack: 0.1 }); return 3 + Math.random() * 3; } // breathing in time with you
    return babble(s, o, 0, 2 + Math.floor(Math.random() * 3), 112, 0.55) + 2.5 + Math.random() * 3.5;
  },
  pain(s, dst) {
    const c = s.ctx, rip = shaper(c, 0.7), g = s.gain(0.42, dst); rip.connect(filter(c, 'peaking', 1050, 1.2, 8)).connect(g); crack(s, g, 0, 1.3);
    for (const [m, v] of [[1, 0.4], [1.5, 0.25], [2.03, 0.2]]) { s.tone(rip, 'sawtooth', 210 * m, 640 * m, 0.4, v, { attack: 0.05, hold: 0.3 }); s.tone(rip, 'sawtooth', 640 * m, 130 * m, 0.95, v, { delay: 0.32, hold: 0.25 }); } s.burst(rip, 'bandpass', 900, 1700, 1.2, 0.8, 1.3, { attack: 0.05, hold: 0.7 }); s.tone(g, 'sine', 90, 42, 0.6, 0.8); return 1.3;
  },
};
/** Seconds into a clip at which its loudest `sec` begin. */
function loudest(b: AudioBuffer, sec: number): number {
  const x = b.getChannelData(0), hop = Math.round(b.sampleRate * 0.05), len = Math.min(x.length, Math.round(b.sampleRate * sec)); let best = 0, top = -1;
  for (let a = 0; a + len <= x.length; a += hop) { let e = 0; for (let i = a; i < a + len; i += 4) e += x[i] * x[i]; if (e > top) { top = e; best = a; } } return best / b.sampleRate;
}
/**
 * What Haunters or a mimic line may play from its mouth: a phrase of the living, one and a half semitones down, through a jaw that hangs.
 * Returns its length in seconds.
 */
export function call(s: Synth, dst: AudioNode, clip: AudioBuffer): number {
  const c = s.ctx, rate = 2 ** (-1.5 / 12), src = c.createBufferSource(), g = s.gain(0.9, dst), t = c.currentTime + 0.02, sec = clip.duration / rate, hiss = c.createBufferSource(), h = c.createGain(); src.buffer = clip; src.playbackRate.setValueAtTime(rate, t); src.playbackRate.setValueAtTime(rate, t + sec * 0.7); src.playbackRate.linearRampToValueAtTime(rate * 0.9, t + sec);
  src.connect(filter(c, 'highpass', 260)).connect(filter(c, 'peaking', 720, 1.6, 7)).connect(filter(c, 'lowpass', 3400)).connect(shaper(c, 0.1)).connect(g); src.start(t); hiss.buffer = noiseBuffer(c); hiss.loop = true; h.gain.value = 0.012; hiss.connect(filter(c, 'bandpass', 900, 0.8)).connect(h).connect(g); hiss.start(t); hiss.stop(t + sec * 1.05); return sec * 1.06;
}
