// Where a friend's voice goes once normalizer.ts has made it as loud as everybody else's: from the air to the walkie, or, for the dead, into the ear.
import { type Synth, bed, filter, shaper } from '../audio/Synth';

/** Metres over which a voice goes over from the air to the walkie. Never through silence: one comes up as the other goes. */
export const AIR = 22, BAND = 28;
/** 0 = only the air, 1 = only the walkie. */
export const cross = (d: number) => { const k = Math.min(1, Math.max(0, (d - AIR) / (BAND - AIR))); return k * k * (3 - 2 * k); };

/** The dead in your ear: thinner than any walkie, nothing of the place they are in, and a breath of static under it. The returned gain is its volume. */
export function earRadio(c: BaseAudioContext, from: AudioNode, to: AudioNode): GainNode {
  const out = c.createGain(); out.gain.value = 0;
  from.connect(filter(c, 'highpass', 600, 0.54)).connect(shaper(c, 0.05)).connect(filter(c, 'highpass', 600, 1.31)).connect(filter(c, 'lowpass', 2600, 0.54)).connect(filter(c, 'lowpass', 2600, 1.31)).connect(out).connect(to); return out;
}
/** Its static: one bed for all of them. */
export function earStatic(c: BaseAudioContext): AudioNode { const g = c.createGain(); g.gain.value = 0.5; bed(c, 0.93).connect(filter(c, 'bandpass', 1400, 0.7)).connect(g); return g; }

/** Dead Air is about to borrow your voice: 400 ms of notes that do not belong together, for you alone. */
export function warning(s: Synth, o: AudioNode): void {
  for (const [hz, v] of [[311, 0.20], [330, 0.20], [466, 0.15], [494, 0.13], [1245, 0.04]]) s.tone(o, 'triangle', hz, hz * 0.985, 0.4, v, { attack: 0.012, hold: 0.30 });
  s.tone(o, 'sine', 58, 52, 0.4, 0.35, { attack: 0.02, hold: 0.25 }); s.burst(o, 'bandpass', 1700, 900, 0.4, 0.10, 0.8, { attack: 0.25, hold: 0.1 });
}
