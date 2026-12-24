// What every friend's voice goes through before it is put anywhere: lifted, evened out, trimmed by hand, and stopped a hair below full.
// A whisper and a shout then arrive as the same friend, and nobody has to be asked to come closer to their microphone.
import { type Synth, bed, filter, shaper } from '../audio/Synth';

export const LIFT_DB = 15, CEILING_DB = -1;
/** The compressor of the browser turns itself up again by (1 / its gain at full scale) ^ 0.6: 9 dB with these numbers. A third of that is taken back. */
const BACK_DB = -3;
/** Metres over which a voice goes over from the air to the walkie. Never through silence: one comes up as the other goes. */
export const AIR = 22, BAND = 28;
export const db = (x: number) => 10 ** (x / 20);
/** 0 = only the air, 1 = only the walkie. */
export const cross = (d: number) => { const k = Math.min(1, Math.max(0, (d - AIR) / (BAND - AIR))); return k * k * (3 - 2 * k); };

export interface Strip { into: AudioNode; trim: GainNode; out: AudioNode }
/** gain -> compressor -> trim -> limiter. The last curve has a flat end, so whatever comes, nothing gets over the ceiling. */
export function strip(c: BaseAudioContext): Strip {
  const lift = c.createGain(), even = c.createDynamicsCompressor(), back = c.createGain(), trim = c.createGain(), stop = c.createDynamicsCompressor(), top = c.createWaveShaper(), max = db(CEILING_DB), knee = 0.7;
  lift.gain.value = db(LIFT_DB); even.threshold.value = -18; even.knee.value = 0; even.ratio.value = 6; even.attack.value = 0.003; even.release.value = 0.08; back.gain.value = db(BACK_DB);
  stop.threshold.value = -4; stop.knee.value = 0; stop.ratio.value = 20; stop.attack.value = 0.001; stop.release.value = 0.06;
  const cv = new Float32Array(2049); for (let i = 0; i < cv.length; i++) { const x = i / 1024 - 1, a = Math.abs(x); cv[i] = Math.sign(x) * (a < knee ? a : knee + (max - knee) * Math.tanh((a - knee) / (max - knee))); } top.curve = cv;
  lift.connect(even).connect(back).connect(trim).connect(stop).connect(top); return { into: lift, trim, out: top };
}

/** The dead in your ear: thinner than any walkie, nothing of the place they are in, and a breath of static under it. The returned gain is its volume. */
export function earRadio(c: BaseAudioContext, from: AudioNode, to: AudioNode): GainNode {
  const out = c.createGain(); out.gain.value = 0;
  from.connect(filter(c, 'highpass', 600, 0.54)).connect(filter(c, 'highpass', 600, 1.31)).connect(shaper(c, 0.05)).connect(filter(c, 'lowpass', 2600, 0.54)).connect(filter(c, 'lowpass', 2600, 1.31)).connect(out).connect(to); return out;
}
/** Its static: one bed for all of them. */
export function earStatic(c: BaseAudioContext): AudioNode { const g = c.createGain(); g.gain.value = 0.5; bed(c, 0.93).connect(filter(c, 'bandpass', 1400, 0.7)).connect(g); return g; }

/** Dead Air is about to borrow your voice: 400 ms of notes that do not belong together, for you alone. */
export function warning(s: Synth, o: AudioNode): void {
  for (const [hz, v] of [[311, 0.20], [330, 0.20], [466, 0.15], [494, 0.13], [1245, 0.04]]) s.tone(o, 'triangle', hz, hz * 0.985, 0.4, v, { attack: 0.012, hold: 0.30 });
  s.tone(o, 'sine', 58, 52, 0.4, 0.35, { attack: 0.02, hold: 0.25 }); s.burst(o, 'bandpass', 1700, 900, 0.4, 0.10, 0.8, { attack: 0.25, hold: 0.1 });
}
