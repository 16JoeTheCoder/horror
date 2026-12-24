// The set in the one room they leave alone. A dance tune from a time before all this, over and over, a little slower each time you listen,
// until the tape stops and so does the reason they stayed away.
import type { Feature, Make } from '../../horror/events/types';
import { Dial, Spot, Synth, filter, shaper } from '../Synth';
import { Outlet } from './outlet';

const RATE = 22050, BEAT = 0.78, LONG = 32 * BEAT, TAIL = 1.6;
const hz = (n: number) => 440 * 2 ** ((n - 69) / 12);
/** Beat, note, beats. Written for this set; nobody has danced to it. */
const TUNE: readonly [number, number, number][] = [[0, 76, 1.5], [1.5, 74, 0.5], [2, 72, 1], [3, 69, 1], [4, 72, 2.5], [6.5, 71, 0.5], [7, 69, 1], [8, 74, 1.5], [9.5, 72, 0.5], [10, 69, 1], [11, 65, 1], [12, 68, 3], [16, 76, 1.5], [17.5, 77, 0.5], [18, 76, 1], [19, 72, 1], [20, 69, 2], [22, 72, 1], [23, 74, 1], [24, 71, 1.5], [25.5, 68, 0.5], [26, 64, 1], [27, 68, 1], [28, 69, 3.2]];
const CHORDS = [[45, 57, 60, 64], [41, 57, 60, 65], [38, 57, 62, 65], [40, 56, 59, 62], [45, 57, 60, 64], [41, 57, 60, 65], [40, 56, 59, 62], [45, 57, 60, 64]];

/** The tune on its way through a bad pressing. Rendered beside the game, once, and folded so that the end runs into the beginning. */
async function press(): Promise<AudioBuffer> {
  const c = new OfflineAudioContext(1, Math.ceil((LONG + TAIL) * RATE), RATE), out = c.createGain(), s = new Synth(c, out), room = c.createDelay(0.2), back = c.createGain(); out.gain.value = 0.5; out.connect(c.destination); room.delayTime.value = 0.093; back.gain.value = 0.42; room.connect(back).connect(room); back.connect(out);
  const saw = c.createGain(); saw.connect(out); saw.connect(room); // the lead: a singing saw, late on its vibrato
  for (const [at, note, len] of TUNE) {
    const t = at * BEAT, end = t + len * BEAT, f = hz(note); for (const [type, k, v] of [['sine', 1, 0.34], ['triangle', 1.004, 0.15], ['sine', 2.003, 0.05]] as const) {
      const o = c.createOscillator(), g = c.createGain(), lfo = c.createOscillator(), deep = c.createGain(); o.type = type; o.frequency.setValueAtTime(f * k * 0.965, t); o.frequency.setTargetAtTime(f * k, t, 0.045); lfo.frequency.value = 5.4; deep.gain.setValueAtTime(0, t); deep.gain.linearRampToValueAtTime(f * k * 0.011, t + 0.5); lfo.connect(deep).connect(o.frequency);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.07); g.gain.setValueAtTime(v, Math.max(t + 0.07, end - 0.12)); g.gain.linearRampToValueAtTime(0, end + 0.1); o.connect(g).connect(saw); o.start(t); o.stop(end + 0.12); lfo.start(t); lfo.stop(end + 0.12);
    }
  }
  CHORDS.forEach((ch, bar) => { for (let b = 0; b < 4; b++) {
    const delay = (bar * 4 + b) * BEAT; if (b % 2 === 0) { s.tone(out, 'sine', hz(ch[0]), hz(ch[0]), 0.7, 0.42, { delay, attack: 0.008 }); s.tone(out, 'triangle', hz(ch[0] + 12), hz(ch[0] + 12), 0.3, 0.12, { delay }); } else for (let i = 1; i < 4; i++) { s.tone(out, 'triangle', hz(ch[i]), hz(ch[i]), 0.42, 0.13, { delay: delay + i * 0.013, attack: 0.004 }); s.tone(room, 'sine', hz(ch[i] + 12), hz(ch[i] + 12), 0.3, 0.05, { delay: delay + i * 0.013 }); }
    s.burst(out, 'bandpass', 4200, 5200, b % 2 ? 0.16 : 0.34, b % 2 ? 0.07 : 0.035, 0.8, { delay, attack: b % 2 ? 0.008 : 0.12 }); // brushes
  } });
  s.ticks(out, 90, LONG, 1800, 6500, 0.16, 3); s.burst(out, 'bandpass', 3000, 3000, LONG + TAIL, 0.012, 0.4, { hold: LONG + TAIL - 0.1 });
  const all = (await c.startRendering()).getChannelData(0), n = Math.round(LONG * RATE), b = new AudioBuffer({ length: n, sampleRate: RATE, numberOfChannels: 1 }), d = b.getChannelData(0); d.set(all.subarray(0, n)); for (let i = n; i < all.length; i++) d[i - n] += all[i];
  let top = 0; for (let i = 0; i < n; i++) top = Math.max(top, Math.abs(d[i])); if (top > 0) for (let i = 0; i < n; i++) d[i] *= 0.9 / top; return b;
}
let pressed: Promise<AudioBuffer> | null = null;

interface Set { spot: Spot; src: AudioBufferSourceNode; wow: OscillatorNode; out: GainNode; pitch: Dial }
export const make: Make = stage => {
  const once = new Outlet(stage); let record: AudioBuffer | null = null, set: Set | null = null, x = NaN, y = NaN, z = NaN, ends: ReturnType<typeof setTimeout> | null = null;
  const start = (record: AudioBuffer, pitch: number): Set => {
    const c = stage.sfx.ctx, spot = new Spot(c, stage.sfx.listener.getInput(), 2.6, 1.25, 60), src = c.createBufferSource(), wow = c.createOscillator(), deep = c.createGain(), out = c.createGain(); src.buffer = record; src.loop = true; src.playbackRate.value = pitch; wow.frequency.value = 0.62; deep.gain.value = 0.006; wow.connect(deep).connect(src.playbackRate);
    out.gain.value = 0; out.gain.setTargetAtTime(0.2, c.currentTime, 0.25); src.connect(filter(c, 'highpass', 330, 0.7)).connect(shaper(c, 0.08)).connect(filter(c, 'highpass', 260, 0.7)).connect(filter(c, 'peaking', 1250, 1.4, 6)).connect(filter(c, 'lowpass', 2700, 0.8)).connect(out).connect(spot.panner); src.start(0, Math.random() * LONG); wow.start(); return { spot, src, wow, out, pitch: new Dial(c, src.playbackRate, 0.6, 0.004) };
  };
  const drop = (s: Set) => { s.src.stop(); s.wow.stop(); s.src.disconnect(); s.wow.disconnect(); s.out.disconnect(); s.spot.panner.disconnect(); };
  const silence = () => { if (ends) { clearTimeout(ends); ends = null; } if (set) drop(set); set = null; x = NaN; };
  /** The hand of nobody on the brake: a second of a tune falling through the floor, then the key jumps up. */
  const brake = (s: Set) => {
    const c = stage.sfx.ctx, t = c.currentTime, r = s.src.playbackRate, now = Math.max(0.05, r.value); s.wow.disconnect(); r.cancelScheduledValues(t); r.setValueAtTime(now, t); r.exponentialRampToValueAtTime(0.02, t + 1.05); s.out.gain.cancelScheduledValues(t); s.out.gain.setValueAtTime(s.out.gain.value, t); s.out.gain.setTargetAtTime(0, t + 0.95, 0.03);
    const g = once.at([x, y, z], 0.55, 1.5, 3), y1 = stage.sfx.synth; y1.burst(g, 'bandpass', 1700, 900, 0.03, 1, 2.4, { delay: 1.08 }); y1.tone(g, 'sine', 150, 80, 0.06, 0.8, { delay: 1.08 }); y1.burst(g, 'bandpass', 3100, 2400, 0.014, 0.6, 5, { delay: 1.13 }); ends = setTimeout(() => { ends = null; if (set === s) silence(); }, 1300);
  };
  const f: Feature = {
    clear() { silence(); once.clear(); },
    snapshot(s) {
      const r = s.radio; if (!r || !once.on) { if (set) silence(); return; } if (!record) { if (!pressed) { pressed = press(); void pressed.then(b => { record = b; }, () => undefined); } if (r.on) return; }
      if (!r.on) { if (set && !ends) brake(set); return; } if (ends) silence(); set ??= start(record!, r.pitch); set.pitch.to(Math.min(1.2, Math.max(0.2, r.pitch)));
      if (r.p[0] !== x || r.p[1] !== y || r.p[2] !== z) { [x, y, z] = r.p; set.spot.move(x, y + 0.2, z); }
    },
  };
  return f;
};
