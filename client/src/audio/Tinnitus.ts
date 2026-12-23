// Too loud, too close. The world goes behind a wall, a tone nobody else hears stands in front of it, and over RING seconds it all
// comes back. Gear.ts sets it off and hands `deafness` to the zones, which everything but the tone runs through.
import type { Synth } from './Synth';

export const RING = 3.5;
/** At full for this long before it begins to clear. */
const STUN = 0.35;
/** 1 = nothing but the tone, 0 = as before; t seconds after it began. */
export function deafness(t: number): number { if (t < 0 || t >= RING) return 0; const k = Math.max(0, t - STUN) / (RING - STUN); return (1 - k) ** 1.3; }
/** Two tones that do not agree, and a thread of air. soft = the reduced setting: a third of it. */
export function ringing(s: Synth, to: AudioNode, k = 1, soft = false): void {
  const o = s.gain(0.034 * k * (soft ? 0.3 : 1), to); s.tone(o, 'sine', 5230, 5190, RING, 1, { attack: 0.06, hold: 0.8 }); s.tone(o, 'sine', 5247, 5196, RING, 0.7, { attack: 0.09, hold: 0.6 });
  s.tone(o, 'sine', 3410, 3390, RING * 0.7, 0.35, { attack: 0.05, hold: 0.4 }); s.burst(o, 'bandpass', 6400, 6000, RING * 0.8, 0.5, 6, { attack: 0.08, hold: 0.5 });
}
