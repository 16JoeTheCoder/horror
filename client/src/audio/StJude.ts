// CS14: what St. Jude sounds like. Everything here is silent on any other map. The desk has one bad loudspeaker, and what comes out of it
// is what stands near the camera you listen to: steps, and something wet that is dragged. Later you hear the same thing without the
// speaker. Whatever happens once is a recipe in one of a few pooled places; every wing has a bed that is built once and turned up and down.
import type * as THREE from 'three';
import type { BreakableSnap, GameEvent, PlayerSnap, Vec3, WatchSnap, WorldInit } from '../../../shared/protocol';
import { CUE } from '../../../shared/protocol';
import type { MonsterPose } from '../net/MonsterPose';
import { jude } from '../ui/Watch';
import { damRecipe } from './Dam';
import { Sfx, recipe } from './Sfx';
import { Dial, Spot, type Synth, bed, filter, shaper } from './Synth';
import { speak as talk, type Speaker } from './Speech';
import type { VoiceBank } from './VoiceBank';
import { handset, squelch } from './Walkie';
import type { ZoneSfx } from './Zones';

/** Seconds from cue 7 to the blow on the glass: the claws scrape first. FpsController jolts the booth then. */
export const SLAM_AFTER = 1.4;
/** When the claws stop. From there to the blow there is nothing at all. */
const CLAWS = 0.95;
/** watch.rs, TELEGRAPH: how long it rattles before it comes in, and when it stops to listen. */
const BREACH = 3.5, HUSH = 3.05;
/** Seconds between two tubes of a cascade, tubes in a wing, metres between them and to the first. */
const TUBE = 0.4, TUBES = 10, APART = 4.5, FIRST = 19.2;
const AXIS: readonly (readonly [number, number])[] = [[0, 1], [1, 0], [0, -1], [-1, 0]];
/** The glass room: half width of the glass, height of its floor. */
const GLASS = 7, CORE = 2;
/** Metres round a camera its microphone reaches, and round the glass where you hear it without one. */
const MIC = 15, RING = 13.5;

export type JudeSound = 'tube' | 'toe' | 'zip' | 'burst' | 'slam' | 'servo' | 'ratchet' | 'rip' | 'hatch' | 'vent' | 'bang' | 'claws' | 'glass' | 'scrape' | 'foot' | 'pop' | 'warn' | 'catch' | 'tick' | 'drip' | 'wave' | 'bell' | 'hook' | 'boot' | 'inhale';
/** volume, reach, seconds it holds its place, rank (a higher one takes the place of a lower one), 1 = sudden: `gentle` halves it. */
export const SPEC: Record<JudeSound, readonly [vol: number, ref: number, sec: number, rank: number, sudden: 0 | 1]> = {
  tube: [0.55, 7, 0.9, 2, 0], toe: [0.5, 2.5, 0.8, 1, 0], zip: [0.62, 2.6, 2.6, 2, 0], burst: [0.95, 8, 1.9, 4, 1], slam: [0.95, 12, 1.9, 3, 1], servo: [0.7, 9, 2.4, 2, 0], ratchet: [0.75, 8, 0.9, 2, 0],
  rip: [0.95, 9, 1.4, 4, 1], hatch: [0.85, 5, 3.3, 4, 0], vent: [0.85, 5, 3.3, 4, 0], bang: [0.9, 6, 1.1, 4, 1], claws: [0.7, 4, 1.3, 5, 0], glass: [1, 7, 2.4, 5, 1], scrape: [0.6, 4, 1.7, 2, 0], foot: [0.45, 3, 0.4, 1, 0],
  pop: [0.4, 3, 0.4, 1, 0], warn: [0.35, 3, 0.8, 1, 0], catch: [0.9, 9, 2.8, 3, 0], tick: [0.3, 4, 0.9, 0, 0], drip: [0.8, 3.5, 0.5, 0, 0],
  wave: [0.95, 11, 1.1, 5, 1], bell: [0.5, 5, 1.95, 3, 0], hook: [0.7, 2.5, 0.5, 2, 0], boot: [0.8, 3.2, 0.5, 3, 0], inhale: [0.75, 0.9, 1, 4, 0],
};
export const JUDE_SOUNDS = Object.keys(SPEC) as JudeSound[];
const r = Math.random;

/** One sound, built from layers into `o`. k 0..1 = how much of it. f = the pitch of who does it, so the same one can be known again. */
export function judeRecipe(s: Synth, kind: JudeSound, o: AudioNode, k = 0.5, f = 0.94 + r() * 0.12): void {
  switch (kind) {
    case 'tube': { // the starter ticks, the gas goes, the ballast hums on into nothing
      s.ticks(o, 5, 0.09, 2600, 5600, 0.7, 6); s.burst(o, 'highpass', 4200, 2600, 0.03, 0.9, 0.8, { delay: 0.1 }); s.tone(o, 'sine', 2300 * f, 1500, 0.10, 0.16, { delay: 0.1 }); s.tone(o, 'triangle', 176 * f, 88, 0.12, 0.8, { delay: 0.1 });
      s.tone(o, 'sawtooth', 100, 62, 0.62, 0.12, { delay: 0.11, hold: 0.1 }); s.tone(o, 'square', 200, 118, 0.45, 0.05, { delay: 0.11, hold: 0.06 }); break;
    }
    case 'toe': { s.burst(o, 'bandpass', 2900 * f, 1700, 0.13, 0.5, 1.4, { attack: 0.03 }); s.tone(o, 'triangle', 610 * f, 590, 0.09, 0.20, { delay: 0.12 }); s.burst(o, 'bandpass', 1700, 1100, 0.08, 0.35, 2, { delay: 0.22, attack: 0.02 }); s.ticks(o, 2, 0.12, 2200, 3200, 0.4, 9, 0.1); break; } // a card on a string, against steel
    case 'zip': { // tooth by tooth. It stops half way, as if it had been heard, and then it goes on
      let t = 0; for (let i = 0; i < 30; i++) { const late = i > 13; if (i === 14) t += 0.46; const hz = (1500 + i * 62) * f; s.burst(o, 'bandpass', hz, hz * 0.8, 0.018, 0.62 + 0.3 * r(), 7, { delay: t }); t += (late ? 0.034 : 0.058) * (0.7 + r() * 0.6); }
      s.burst(o, 'bandpass', 1300 * f, 2300 * f, 0.82, 0.16, 3, { attack: 0.2, hold: 0.4 }); s.burst(o, 'bandpass', 2300 * f, 3500 * f, 0.56, 0.22, 3, { delay: 1.28, attack: 0.1, hold: 0.25 }); s.burst(o, 'lowpass', 700, 260, 0.35, 0.32, 0.8, { delay: 1.75, attack: 0.1 }); break;
    }
    case 'burst': { // plastic tears from the inside, the table goes over, and lungs that were empty fill
      s.burst(o, 'highpass', 1600, 4200, 0.26, 1.1, 0.7, { attack: 0.01, hold: 0.06 }); s.ticks(o, 16, 0.4, 1800, 5200, 0.8, 4); s.burst(o, 'bandpass', 760, 1700, 0.24, 0.8, 1.2, { delay: 0.03, attack: 0.03 }); s.tone(o, 'sine', 118, 38, 0.32, 1.3, { delay: 0.05 });
      for (const [hz, v] of [[322, 0.4], [557, 0.3], [903, 0.22], [1490, 0.12]]) s.tone(o, 'triangle', hz * f, hz * f * 0.98, 0.65, v, { delay: 0.12 }); s.burst(o, 'lowpass', 1300, 160, 0.18, 1, 0.8, { delay: 0.34 });
      s.burst(o, 'bandpass', 520, 1900, 0.7, 0.75, 2.2, { delay: 0.5, attack: 0.5 }); s.tone(o, 'sawtooth', 84 * f, 148 * f, 0.7, 0.16, { delay: 0.5, attack: 0.5 }); break;
    }
    case 'slam': { // two tons of shutter that nothing holds any more
      s.burst(o, 'lowpass', 3000, 120, 0.26, 1.7, 0.8, { hold: 0.014 }); s.tone(o, 'sine', 84 * f, 27, 0.6, 1.6, { hold: 0.03 }); for (const [hz, v] of [[143, 0.7], [227, 0.5], [391, 0.35], [688, 0.2]]) s.tone(o, 'triangle', hz * f, hz * f * 0.985, 1.1, v); s.ticks(o, 9, 0.55, 900, 3600, 0.6, 6, 0.05); s.burst(o, 'bandpass', 480, 210, 1.2, 0.35, 0.8, { delay: 0.1, attack: 0.05 }); break;
    }
    case 'servo': damRecipe(s, 'shutter', () => o); break;
    case 'ratchet': { for (let i = 0; i < 5; i++) { const t = i * 0.15 + r() * 0.02; s.burst(o, 'bandpass', (1250 + r() * 300) * f, 800, 0.035, 1, 3, { delay: t }); s.tone(o, 'triangle', (260 + i * 14) * f, 220, 0.06, 0.5, { delay: t }); } s.tone(o, 'sawtooth', 66, 92, 0.75, 0.10, { attack: 0.2, hold: 0.25 }); s.tone(o, 'sawtooth', 730 * f, 890 * f, 0.4, 0.05, { delay: 0.2, attack: 0.2 }); break; }
    case 'rip': { // two hinges, one after the other, and then the door is not one any more
      for (const t of [0, 0.21]) { s.tone(o, 'sawtooth', 420 * f, 1150 * f, 0.18, 0.24, { delay: t, attack: 0.12 }); s.burst(o, 'bandpass', 1900, 700, 0.12, 1.2, 1.2, { delay: t + 0.17 }); s.tone(o, 'sine', 130, 50, 0.2, 1.1, { delay: t + 0.17 }); }
      s.ticks(o, 14, 0.5, 700, 3000, 0.7, 5, 0.3); s.burst(o, 'lowpass', 900, 110, 0.3, 1.2, 0.8, { delay: 0.72 }); s.tone(o, 'triangle', 174 * f, 168, 0.5, 0.4, { delay: 0.72 }); break;
    }
    case 'hatch': { // the dumbwaiter: a chain that pulls something heavier than linen, and a hatch that dances harder every time
      let t = 0; while (t < HUSH - 0.1) { const e = t / HUSH, v = 0.3 + 0.7 * e * e, hz = (210 + r() * 70) * f; s.tone(o, 'triangle', hz, hz * 0.92, 0.11, 0.6 * v, { delay: t }); s.burst(o, 'bandpass', 1500 + r() * 900, 900, 0.05, 1.1 * v, 2.4, { delay: t }); if (r() < 0.6) s.burst(o, 'lowpass', 420, 120, 0.09, v, 0.9, { delay: t + 0.02 }); t += (0.30 - 0.21 * e) * (0.6 + r() * 0.8); }
      s.burst(o, 'bandpass', 520, 980, HUSH, 0.34, 3.5, { attack: HUSH * 0.7, hold: HUSH * 0.2 }); s.tone(o, 'sawtooth', 48, 71, HUSH, 0.15, { attack: HUSH * 0.6, hold: HUSH * 0.3 }); break;
    }
    case 'vent': { // the ceiling: nails on tin, a weight that shifts, nearer
      let t = 0.05; while (t < HUSH - 0.35) { const e = t / HUSH, v = 0.35 + 0.65 * e, len = 0.22 + r() * 0.2, hz = (1700 + r() * 900) * f; s.burst(o, 'bandpass', hz, hz * 1.5, len, 0.9 * v, 6, { delay: t, attack: len * 0.6 }); s.tone(o, 'sawtooth', hz * 0.5, hz * 0.66, len, 0.05 * v, { delay: t, attack: len * 0.6 }); s.tone(o, 'sine', 92, 52, 0.15, 0.9 * v, { delay: t + len }); s.tone(o, 'triangle', 236 * f, 204, 0.22, 0.4 * v, { delay: t + len }); t += len + 0.1 + r() * 0.28 * (1 - e * 0.7); }
      break;
    }
    case 'bang': { s.burst(o, 'lowpass', 2600, 150, 0.18, 1.5, 0.8, { hold: 0.01 }); s.tone(o, 'sine', 112, 36, 0.3, 1.4); for (const [hz, v] of [[247, 0.6], [418, 0.4], [905, 0.25]]) s.tone(o, 'triangle', hz * f, hz * 0.97, 0.5, v); s.ticks(o, 7, 0.4, 1200, 3800, 0.6, 7, 0.12); break; } // the hatch hits the wall
    case 'claws': { // over your head, along the glass, without hurry
      for (const [t, len, hz] of [[0, 0.40, 2300], [0.46, CLAWS - 0.48, 2700]]) { for (const m of [1, 1.31, 1.73]) s.burst(o, 'bandpass', hz * m * f, hz * m * 1.22, len, 0.75 / m, 14, { delay: t, attack: len * 0.35, hold: len * 0.5 }); s.tone(o, 'sawtooth', hz * 0.42 * f, hz * 0.47, len, 0.05, { delay: t, attack: len * 0.4, hold: len * 0.45 }); s.ticks(o, 7, len, 3000, 5600, 0.45, 8, t); } break;
    }
    case 'glass': { // it holds. The whole room rings with it, and then it goes on cracking for a while
      s.burst(o, 'lowpass', 2400, 90, 0.28, 2.1, 0.8, { hold: 0.018 }); s.tone(o, 'sine', 88, 26, 0.62, 2, { hold: 0.03 }); for (const [hz, v] of [[137, 0.7], [229, 0.55], [346, 0.35], [612, 0.2]]) s.tone(o, 'triangle', hz, hz * 0.99, 1.2, v);
      s.burst(o, 'highpass', 4600, 3000, 0.07, 1, 0.8, { delay: 0.015 }); for (let i = 0; i < 9; i++) { const hz = 1900 + r() * 3900; s.tone(o, 'sine', hz, hz * 0.985, 0.12 + r() * 0.4, 0.13, { delay: 0.02 + r() * 0.10 }); } s.ticks(o, 13, 1.7, 2800, 6200, 0.5, 8, 0.3); break;
    }
    case 'scrape': { // something with weight that cannot walk properly. Wet at both ends
      const len = 0.75 + 0.35 * k; s.burst(o, 'bandpass', 640 * f, 980 * f, len, 1, 2.6, { attack: len * 0.35, hold: len * 0.35 }); s.burst(o, 'bandpass', 1850 * f, 2500 * f, len * 0.9, 0.42, 5, { delay: 0.05, attack: len * 0.4, hold: len * 0.2 }); s.burst(o, 'lowpass', 230, 130, len, 0.8, 0.9, { attack: len * 0.4, hold: len * 0.3 });
      for (let i = 0; i < 6; i++) { const t = r() * len, hz = (420 + r() * 500) * f; s.burst(o, 'bandpass', hz, hz * 2.3, 0.05, 0.75, 8, { delay: t, attack: 0.02 }); } s.burst(o, 'bandpass', 900 * f, 300, 0.09, 1.1, 1.3, { delay: len + 0.1 }); s.tone(o, 'sine', 104 * f, 58, 0.12, 0.8, { delay: len + 0.1 }); break;
    }
    case 'foot': { s.burst(o, 'lowpass', 900 * f, 180, 0.08, 1, 0.9); s.tone(o, 'sine', 96 * f, 48, 0.10, 0.8); s.burst(o, 'bandpass', 1300 * f, 2300 * f, 0.06, 0.5, 5, { delay: 0.05, attack: 0.03 }); break; } // bare, and it sticks to the tiles a little
    case 'pop': { s.burst(o, 'highpass', 1500, 2600, 0.16, 0.9, 0.7, { hold: 0.05 }); s.burst(o, 'lowpass', 900, 300, 0.03, 1); s.tone(o, 'square', 100, 98, 0.12, 0.2, { delay: 0.02 }); break; }
    case 'warn': { for (const t of [0, 0.2]) { s.tone(o, 'square', 620, 610, 0.11, 0.35, { delay: t, attack: 0.008, hold: 0.07 }); s.tone(o, 'triangle', 1240, 1236, 0.11, 0.25, { delay: t, attack: 0.008, hold: 0.07 }); } break; }
    case 'catch': { let t = 0; for (let i = 0; i < 9; i++) { const v = 0.6 + 0.4 * r(); s.burst(o, 'lowpass', 520, 95, 0.13, 1.2 * v, 0.9, { delay: t }); s.tone(o, 'sine', 78, 38, 0.13, v, { delay: t }); s.burst(o, 'bandpass', 1500, 800, 0.03, 0.4 * v, 3, { delay: t }); t += 0.34 - i * 0.029; } s.tone(o, 'sawtooth', 28, 52, 1.1, 0.4, { delay: t - 0.2, attack: 0.4, hold: 0.3 }); break; }
    case 'tick': { if (r() < 0.5) { const hz = (900 + r() * 1300) * f; s.tone(o, 'sine', hz, hz * 0.99, 0.5, 0.5); s.tone(o, 'sine', hz * 2.71, hz * 2.7, 0.22, 0.2); } else { s.burst(o, 'bandpass', 760, 420, 0.05, 1, 3); s.tone(o, 'triangle', 187 * f, 160, 0.16, 0.7); s.burst(o, 'bandpass', 700, 420, 0.05, 0.5, 3, { delay: 0.24 + r() * 0.1 }); } break; } // an instrument in a tray, or the building
    case 'drip': damRecipe(s, 'drip', () => o); break;
    case 'wave': { // a row of tubes in every hall at once, and the relay that let them go. k = how near the end
      s.tone(o, 'sine', 92, 30, 0.34 + 0.4 * k, 0.9 + 0.6 * k, { hold: 0.02 }); s.burst(o, 'lowpass', 1500, 130, 0.22, 1, 0.8, { hold: 0.01 }); s.ticks(o, 11, 0.12, 2400, 5600, 0.8, 6); s.burst(o, 'highpass', 4000, 2500, 0.05, 0.9, 0.8, { delay: 0.05 });
      for (const hz of [98, 100, 103.4]) s.tone(o, 'sawtooth', hz, hz * 0.55, 0.36, 0.11, { delay: 0.04, hold: 0.06 }); break;
    }
    case 'bell': { // two brass cups and a hammer that cannot decide. It has rung in this room since before the glass
      for (let i = 0; i < 33; i++) { const a = i % 2 === 0, hz = a ? 1165 : 1392, v = (0.7 + 0.3 * r()) * (i < 2 ? 0.7 : 1), at = i * 0.0465 + r() * 0.004; s.tone(o, 'sine', hz, hz * 0.999, 0.42, 0.24 * v, { delay: at }); s.tone(o, 'sine', hz * 2.74, hz * 2.73, 0.14, 0.13 * v, { delay: at }); if (i % 3 === 0) s.tone(o, 'triangle', hz * 0.51, hz * 0.5, 0.2, 0.09 * v, { delay: at }); s.burst(o, 'bandpass', 3600, 2600, 0.008, 0.35 * v, 3, { delay: at }); } break;
    }
    case 'boot': { // rubber on concrete, somebody heavy at the end of a night. k = how near the top: the last ones drag
      s.burst(o, 'lowpass', 620 * f, 150, 0.09, 1, 0.9); s.tone(o, 'sine', 78 * f, 44, 0.11, 0.85); s.burst(o, 'bandpass', 1500 * f, 800, 0.05, 0.4, 1.4, { delay: 0.045 }); s.burst(o, 'bandpass', 2600, 1700, 0.12 + 0.1 * k, 0.1 + 0.1 * k, 1.2, { delay: 0.11, attack: 0.05 }); break;
    }
    case 'inhale': { s.burst(o, 'bandpass', 900, 2700, 0.78, 0.8, 0.9, { attack: 0.55 }); s.burst(o, 'highpass', 4800, 7000, 0.62, 0.3, 0.7, { delay: 0.1, attack: 0.45 }); s.burst(o, 'bandpass', 2300, 3200, 0.03, 0.3, 8); break; } // about to say something
    case 'hook': { s.burst(o, 'bandpass', 1700, 900, 0.035, 1, 2.4); s.tone(o, 'triangle', 290, 240, 0.07, 0.5); s.burst(o, 'bandpass', 2600, 1900, 0.018, 0.8, 5, { delay: 0.09 }); s.tone(o, 'sine', 1165, 1163, 0.3, 0.05, { delay: 0.09 }); s.burst(o, 'bandpass', 900, 500, 0.08, 0.4, 1.6, { delay: 0.17, attack: 0.02 }); break; }
  }
}

/** Four inches of paper cone in a tin box, older than anybody who ever sat before it. */
export class DeskSpeaker {
  readonly input: GainNode; private hiss: Dial; private level: Dial;
  constructor(ctx: BaseAudioContext, out: AudioNode) {
    const gain = (to: AudioNode, v: number) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; }, end = gain(out, 0), box = gain(end, 0.55), low = filter(ctx, 'highpass', 450, 0.9);
    this.input = ctx.createGain(); this.input.gain.value = 2.4; this.input.connect(low).connect(filter(ctx, 'bandpass', 1800, 0.55)).connect(shaper(ctx, 0.55)).connect(filter(ctx, 'highpass', 420, 0.7)).connect(filter(ctx, 'lowpass', 3200, 0.8)).connect(box);
    const noise = gain(low, 0); bed(ctx, 1.07).connect(noise); this.hiss = new Dial(ctx, noise.gain, 0.03, 0.002); this.level = new Dial(ctx, end.gain, 0.04, 0.01);
  }
  /** on = somebody listens; dead = that camera sends nothing but its own noise. */
  set(on: boolean, dead: boolean) { this.level.to(on ? 1 : 0); this.hiss.to(!on ? 0 : dead ? 0.16 : 0.022); }
}

/** The man who left at six. He is tired, he is far away, and there is a lot of old copper between you. */
const DAY: Speaker = { hz: 101, size: 1, breath: 0.22, rough: 0.35, rate: 1.22, flat: 0.15 };
/** Whoever says they are the night shift, or one of you. The words are right. The tune is not, and nobody taught it when to breathe. */
const NOBODY: Speaker = { hz: 112, size: 0.97, breath: 0.42, rough: 0.12, rate: 1.12, flat: 0.72 };
/** Seconds from the event to the first word, as ui/Radio.ts shows it, and how long a line of n letters stands there. */
const FIRST_WORD = 0.7, stands = (n: number) => 0.9 + n * 0.052;
/** One call, from the first hiss to the click, seconds. An honest line is a bad one: it hisses, it crackles, it loses half a word. The
 *  other is as quiet as a cupboard, and there is breath in it, not through the wire but at your ear, while the voice goes on talking. */
export function line(s: Synth, o: AudioNode, text: string, honest: boolean, phone: boolean): number {
  const c = s.ctx, t = c.currentTime, voice = c.createGain(), wire = handset(c, o); voice.gain.value = honest ? 1.5 : 0.85; voice.connect(wire); const end = Math.max(FIRST_WORD + stands(text.length), talk(s, voice, text, honest ? DAY : NOBODY, FIRST_WORD) + 0.35);
  if (!phone) squelch(s, s.gain(0.24, o), true, 0.25); const hum = honest ? 0.06 : 0.0035; s.burst(wire, 'bandpass', 1900, 1900, end, hum, 0.6, { delay: 0.2, attack: 0.02, hold: end - 0.26 });
  if (honest) { s.tone(o, 'triangle', 100, 100, end, 0.012, { delay: 0.2, attack: 0.05, hold: end - 0.3 }); s.ticks(wire, Math.round(end * 5), end - 0.4, 1400, 3400, 0.16, 5, 0.3); for (let at = 1.4 + r() * 1.5; at < end - 0.8; at += 1.3 + r() * 2.2) { voice.gain.setTargetAtTime(0.16, t + at, 0.008); voice.gain.setTargetAtTime(1.5, t + at + 0.07 + r() * 0.12, 0.012); } }
  else { for (let at = 0.05; at < end - 1.9; at += 2.35 + r() * 0.5) breath(s, o, at, 0.8); breath(s, o, end + 0.45, 1.15); } // once more, when there is no line any more
  if (phone) { s.burst(o, 'bandpass', 1500, 800, 0.03, 0.55, 2.4, { delay: end }); s.tone(o, 'triangle', 240, 190, 0.06, 0.25, { delay: end }); } else squelch(s, s.gain(0.24, o), false, end); return end;
}
/** In through the teeth, out over the microphone. Everything a telephone cannot carry is in it. */
function breath(s: Synth, o: AudioNode, at: number, k: number) {
  s.burst(o, 'bandpass', 1100, 3200, 0.72, 0.42 * k, 0.9, { delay: at, attack: 0.5 }); s.burst(o, 'highpass', 5200, 7400, 0.6, 0.24 * k, 0.7, { delay: at + 0.08, attack: 0.42 });
  s.burst(o, 'bandpass', 760, 330, 1.05, 0.50 * k, 0.8, { delay: at + 0.92, attack: 0.16 }); s.burst(o, 'lowpass', 190, 80, 0.8, 0.45 * k, 0.8, { delay: at + 0.94, attack: 0.12 }); s.burst(o, 'bandpass', 2400, 3300, 0.03, 0.22 * k, 8, { delay: at + 0.86 }); // lips
}

type Wing = 'hub' | 'cold' | 'fire' | 'hall' | 'ward' | 'bath' | 'boiler' | 'deep' | '';
const WING: Record<string, Wing> = { hub: 'hub', autopsy: 'cold', cold: 'cold', crematorium: 'fire', isolation: 'hall', junction: 'hall', ward: 'ward', baths: 'bath', boilers: 'boiler', vault: 'boiler', freezer_stairs: 'deep', sub_morgue: 'deep', ossuary: 'deep', service_stairs: 'deep', altar: 'deep' };
/** What a place sounds like when nothing happens in it. Half of it hangs on the mains and dies with them. */
export class WardBeds {
  private d: Record<'hub' | 'cold' | 'tubes' | 'moan' | 'ward' | 'lap' | 'steam' | 'fire' | 'deep', Dial>;
  constructor(ctx: BaseAudioContext, out: AudioNode) {
    const gain = (to: AudioNode, v = 0) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; }, osc = (t: OscillatorType, hz: number, to: AudioNode | AudioParam) => { const o = ctx.createOscillator(); o.type = t; o.frequency.value = hz; o.connect(to as AudioNode); o.start(); };
    const slow = (hz: number, depth: number, to: AudioParam) => { const g = ctx.createGain(); g.gain.value = depth; g.connect(to); osc('sine', hz, g); }, air = bed(ctx, 0.61), wind = bed(ctx, 0.37), D = (g: GainNode, tau = 0.5) => new Dial(ctx, g.gain, tau, 0.002);
    const hub = gain(out), box = filter(ctx, 'lowpass', 230, 1.2); box.connect(hub); osc('triangle', 50, box); osc('sawtooth', 100.2, gain(box, 0.35));
    const cold = gain(out), pump = gain(cold, 0.8), iron = filter(ctx, 'lowpass', 150, 1.6); iron.connect(pump); osc('sawtooth', 47.4, iron); osc('sawtooth', 48.1, iron); slow(0.21, 0.2, pump.gain); air.connect(filter(ctx, 'bandpass', 520, 0.7)).connect(gain(cold, 0.5)); // compressors that never agree
    const tubes = gain(out), flick = gain(tubes, 0.86), glass = filter(ctx, 'bandpass', 1500, 0.8); glass.connect(shaper(ctx, 0.3)).connect(flick); osc('sawtooth', 100, gain(glass, 0.8)); osc('square', 200.4, gain(glass, 0.35)); slow(7.3, 0.12, flick.gain);
    const moan = gain(out), throat = filter(ctx, 'bandpass', 205, 7); wind.connect(throat).connect(gain(moan, 3)); slow(0.07, 46, throat.frequency); slow(0.19, 15, throat.frequency); // a long corridor breathes through its doors
    const ward = gain(out), dull = filter(ctx, 'lowpass', 240, 0.8); wind.connect(dull).connect(ward);
    const lap = gain(out), wash = gain(lap, 0.6), water = filter(ctx, 'bandpass', 640, 1.1); air.connect(water).connect(wash); slow(0.31, 0.35, wash.gain); slow(0.13, 190, water.frequency);
    const steam = gain(out); air.connect(filter(ctx, 'highpass', 2300, 0.6)).connect(gain(steam, 0.6)); air.connect(filter(ctx, 'bandpass', 5200, 1.2)).connect(gain(steam, 0.5));
    const fire = gain(out), roar = gain(fire, 0.9); wind.connect(filter(ctx, 'lowpass', 175, 1.4)).connect(roar); slow(0.9, 0.16, roar.gain); slow(2.3, 0.1, roar.gain); air.connect(filter(ctx, 'bandpass', 700, 0.6)).connect(gain(fire, 0.12));
    const deep = gain(out); osc('sine', 36.7, gain(deep, 0.7)); osc('sine', 38.1, gain(deep, 0.6)); wind.connect(filter(ctx, 'bandpass', 118, 5)).connect(gain(deep, 2.2));
    this.d = { hub: D(hub), cold: D(cold), tubes: D(tubes, 0.03), moan: D(moan), ward: D(ward), lap: D(lap), steam: D(steam), fire: D(fire), deep: D(deep) };
  }
  /** power: the mains are on. tubes: the lamps over you burn. steam: wing D has not been turned down. */
  set(at: Wing, power: boolean, tubes: boolean, steam: boolean) {
    const d = this.d, p = power ? 1 : 0; d.hub.to(at === 'hub' ? 0.05 * p : 0, power ? undefined : 0.06); d.cold.to(at === 'cold' ? 0.075 * p : at === 'fire' ? 0.02 * p : 0, power ? undefined : 0.12); d.tubes.to(tubes && power ? at === 'hall' ? 0.055 : at === 'cold' || at === 'ward' ? 0.016 : 0 : 0);
    d.moan.to(at === 'hall' ? 0.10 : at === 'ward' ? 0.045 : 0); d.ward.to(at === 'ward' || at === 'bath' ? 0.11 : at === 'hub' ? 0.03 : 0); d.lap.to(at === 'bath' ? 0.085 : 0); d.steam.to(at === 'boiler' ? steam ? 0.17 : 0.014 : 0); d.fire.to(at === 'fire' ? 0.5 : at === 'boiler' ? 0.34 : at === 'cold' ? 0.05 : 0); d.deep.to(at === 'deep' ? 0.13 : 0);
  }
  hush() { for (const k in this.d) this.d[k as 'hub'].to(0, 0.02); }
}
/** What moves in each place by itself, and how often at most. */
const LIFE: Partial<Record<Wing, readonly [JudeSound, number]>> = { cold: ['tick', 11], hall: ['tick', 17], ward: ['drip', 4.5], bath: ['drip', 1.4], boiler: ['tick', 7], deep: ['drip', 3.2], hub: ['tick', 24] };

interface Slot { spot: Spot; g: GainNode | null; end: number; rank: number }
interface Mind { run: number; stride: number; next: number; f: number; heard: number; near: boolean }
interface Later { at: number; kind: JudeSound; x: number; y: number; z: number; k: number; dry: boolean }
/** Places for sounds: in the rooms, and past them, straight into the ear. */
const ROOMY = 10, DRY = 5, SPOKEN = 7;

export class StJudeSfx {
  /** For scripts/verify: the same sound on an OfflineAudioContext. */
  static readonly bench = { line, judeRecipe, JUDE_SOUNDS, SPEC, DeskSpeaker, WardBeds };
  gentle = false;
  /** What everybody has said. App sets it (`voice.bank`); without it the desk never answers in your own voice. */
  bank: VoiceBank | null = null;
  private bellBox: BiquadFilterNode | null = null; private bellCut: Dial | null = null; private bellSpot: Spot | null = null; private bell: { g: GainNode; end: number } | null = null; private bellT = 0; private rings = false;
  private call: { g: GainNode; spot: Spot | null; end: number } | null = null; private picked = -9; private rang = -9; private by = 0; private mine = 0; private names = new Set<string>();
  private halls: number[] = []; private mute = 0; private begun = 0;
  /** A phrase of your own, kept back until it is old. A copy in memory like everything in VoiceBank, zeroed when it is over. */
  private said: { b: AudioBuffer; from: number } | null = null; private echoAt = 0; private echo: { g: GainNode; src: AudioBufferSourceNode; end: number } | null = null; private spent = false;
  /** How long you have sat there, when the last thing frightened you, and when your relief came up: Infinity = not yet. */
  private sat = 0; private fright = -99; private came = Infinity; private patience = 120; private deadBits = 0;
  private room: Slot[] = []; private dry: Slot[] = []; private speaker: DeskSpeaker | null = null; private beds: WardBeds | null = null; private way: GainNode | null = null; private booth: GainNode | null = null; private deskSpot: Spot | null = null; private live = false;
  private marks = new Map<string, Vec3>(); private doors = new Map<number, number>(); private uses = new Map<number, { p: Vec3; key: string }>(); private cams: Vec3[] = [];
  private queue: Later[] = []; private minds = new Map<number, Mind>(); private spoken: { g: GainNode; end: number }[] = [];
  private t = 0; private run = 0; private here = false; private s: WatchSnap | null = null; private out = false; private pct = 100; private ear = 0; private inside = false;
  private quietFrom = 0; private quietTill = 0; private clear5 = 0; private lifeT = 5; private beatT = 0; private seen = 0; private darkT: number[] = [0, 0, 0, 0]; private head = { x: 0, y: 0, z: 0 };
  constructor(readonly sfx: Sfx, readonly zones: ZoneSfx) {}
  /** Places taken now, for tests. */
  get playing() { let n = this.spoken.length + (this.bell ? 1 : 0) + (this.call ? 1 : 0) + (this.echo ? 1 : 0); for (const s of this.room) if (s.g) n++; for (const s of this.dry) if (s.g) n++; return n; }

  build(w: WorldInit): void {
    this.clear(); this.marks.clear(); this.doors.clear(); this.uses.clear(); this.cams = []; this.here = w.map_id === 'st_jude'; if (!this.here) return;
    for (const l of w.landmarks) if (!this.marks.has(l.key)) this.marks.set(l.key, l.p); for (let n = 1; n <= 16; n++) this.cams.push(this.marks.get(`cam_${String(n).padStart(2, '0')}`) ?? [0, 0, 0]);
    for (const t of w.interacts) this.uses.set(t.id, { p: t.p, key: t.key });
    ['blast_0', 'blast_1', 'blast_2', 'blast_3', 'bulkhead', 'gate'].forEach((key, bit) => { const p = this.marks.get(key); let near = 1.5, id = -1; if (p) for (const b of w.breakables) if (b.kind === 'shutter') { const d = Math.hypot(b.p[0] - p[0], b.p[2] - p[2]); if (d < near) { near = d; id = b.id; } } if (id >= 0) this.doors.set(id, bit); });
  }
  /** Leaving, or the match begins: nothing goes on. The beds stay built, but nobody pulls on them. */
  clear(): void {
    for (const s of this.room) this.free(s); for (const s of this.dry) this.free(s); for (const v of this.spoken) v.g.disconnect(); this.spoken.length = 0; this.queue.length = 0; this.minds.clear(); this.beds?.hush(); this.speaker?.set(false, false); if (this.live) { this.live = false; this.way!.disconnect(); this.booth!.disconnect(); this.bellBox!.disconnect(); }
    this.ringOff(); this.hangUp(); this.forgetMe(); this.halls.length = 0; this.rings = false; this.mute = 0; this.picked = this.rang = -9; this.begun = this.t; this.spent = false; this.echoAt = ALONE + r() * 100; this.names.clear(); this.sat = 0; this.fright = -99; this.came = Infinity; this.patience = 120 + r() * 15; this.deadBits = 0; jude.dead = [];
    this.zones.hold = false; this.quietFrom = this.quietTill = this.clear5 = this.ear = this.seen = 0; this.s = null; this.out = false; this.pct = 100; this.lifeT = 5; this.darkT.fill(0);
  }

  cue(id: number, b: Uint8Array): void {
    if (!this.here) return; if (id === CUE.cascade || id === CUE.riser || id === CUE.breach || id === CUE.slam || (id === CUE.twitch && b[1] === 1) || (id === CUE.door && b[1] === 4)) this.scared();
    switch (id) {
      case CUE.cascade: { // each one dies where it hangs, and the next is nearer, or further
        this.halls.push(b[0] & 3, Math.min(TUBES - 1, b[1]), b[2] > 127 ? -1 : 1); break; // update() knows how many there were
      }
      case CUE.twitch: { const p = this.marks.get(`body_${b[0]}`); if (p) if (b[1] === 1) this.zip(p); else this.play(b[1] ? 'scrape' : 'toe', p[0], p[1], p[2], b[1] ? 0 : 0.5, false, b[1] ? 0.35 : 1); break; }
      case CUE.riser: { const p = this.marks.get(`body_${b[0]}`); if (p) { this.sfx.lead(this.sfx.ctx.currentTime, 1.4); this.play('burst', p[0], p[1] + 0.3, p[2], 1, Math.hypot(p[0] - this.head.x, p[2] - this.head.z) < 6); } break; }
      case CUE.door: this.door(b[0], b[1]); break;
      case CUE.cam: if (b[1] === 2) this.clear5 = b[0] === this.ear ? this.t + 0.6 : this.clear5; if (b[0] === this.ear) this.speak('pop', 0.8, 1); break;
      case CUE.breach: { const p = this.marks.get(b[0] ? 'vent' : 'dumbwaiter'); if (!p) break; const y = p[1] + (b[0] ? -0.2 : 1.2); this.play(b[0] ? 'vent' : 'hatch', p[0], y, p[2], 1, true); this.later(BREACH, 'bang', p[0], y, p[2], 1, true); this.silence(HUSH, BREACH - 0.03); break; }
      case CUE.slam: { const p = this.marks.get(`pane_${b[0]}`); if (!p) break; this.play('claws', p[0], p[1] + 1.5, p[2], 1, true); this.later(SLAM_AFTER, 'glass', p[0], p[1] + 0.3, p[2], 1, true); this.silence(CLAWS, SLAM_AFTER - 0.03); this.sfx.lead(this.sfx.ctx.currentTime, SLAM_AFTER + 1.5); break; }
      case CUE.power: { const was = this.pct, now = b[0], out = (b[1] & 1) !== 0; this.pct = now; if (!out && this.inside) for (const mark of WARN) if (was > mark && now <= mark && now > 0) { const p = this.marks.get('desk'); if (p) this.play('warn', p[0], p[1] + 1.1, p[2] + 1, 0.5); break; } this.out = out; break; }
    }
  }
  /** One hall, or all four in the same moment. Then it is not four things that happen, it is one, and it comes from everywhere to you. */
  private darken() {
    const h = this.halls; if (h.length >= 12 && h[1] === TUBES - 1) {
      const e = this.sfx.listener.matrixWorld.elements, x = e[0], z = e[2], n = Math.hypot(x, z) || 1; let at = 0;
      for (let i = TUBES - 1; i >= -1; i--, at += TUBE) { const far = i < 0 ? GLASS + 0.4 : FIRST + i * APART, k = 1 - (i + 1) / TUBES; for (const side of [-1, 1]) this.later(at, 'wave', (this.inside ? this.head.x : 0) + x / n * far * side, this.inside ? this.head.y + 0.6 : 2.8, (this.inside ? this.head.z : 0) + z / n * far * side, k, this.inside && i < 0); }
      this.darkT.fill(this.t + at + 5); this.sfx.lead(this.sfx.ctx.currentTime, at + 1.5);
    } else for (let j = 0; j < h.length; j += 3) { const w = h[j], dir = h[j + 2]; let n = 0; for (let i = h[j + 1]; i >= 0 && i < TUBES; i += dir, n++) { const far = FIRST + i * APART; this.later(n * TUBE, 'tube', AXIS[w][0] * far, 2.8, AXIS[w][1] * far, 0.5); } this.darkT[w] = this.t + n * TUBE + 5; }
    h.length = 0;
  }
  private door(n: number, state: number) {
    const p = this.marks.get(n < 4 ? `blast_${n}` : n === 4 ? 'bulkhead' : 'gate'); if (!p) return; const far = Math.hypot(p[0] - this.head.x, p[2] - this.head.z);
    if (state === 3) { let at: Vec3 = p; for (const u of this.uses.values()) if (u.key === (n < 4 ? `crank_${n}` : 'lever')) at = u.p; this.play('ratchet', at[0], at[1], at[2], 0.7); }
    else if (state === 4) { this.sfx.lead(this.sfx.ctx.currentTime, 1.2); this.play('rip', p[0], 1.2, p[2], 1); }
    else if (state === 2) { this.later(far / 343 + r() * 0.12, 'slam', p[0], 1.4, p[2], 1); if (far < 30) this.sfx.lead(this.sfx.ctx.currentTime, 1); }
    else this.play('servo', p[0], 1.3, p[2], 0.5);
  }
  /** Behind your back, and nearer than the table it comes from. Whoever looks at that table hears nothing: it would be a lie. */
  private zip(p: Vec3) {
    const h = this.head, dx = p[0] - h.x, dy = p[1] - h.y, dz = p[2] - h.z, d = Math.hypot(dx, dy, dz) || 1, e = this.sfx.listener.matrixWorld.elements; if (d < 14 && (-e[8] * dx - e[9] * dy - e[10] * dz) / d > 0.35) return;
    const k = d < 9 ? Math.min(1, 1.9 / d) : 1; this.play('zip', h.x + dx * k, h.y + dy * k, h.z + dz * k, 1, d < 9);
  }
  event(e: GameEvent): void {
    if (!this.here) return;
    if (e.kind === 'scare' && e.target === this.mine) this.scared();
    if (e.kind === 'silence') { if (e.target === this.mine) { this.scared(); this.mute = e.seconds > 0 ? this.t + e.seconds : 0; if (this.mute) this.hangUp(); } }
    else if (e.kind === 'interact' && e.key === 'phone') { if (this.t - this.rang < 1) { this.picked = this.t; this.by = e.by; } }
    else if (e.kind === 'radio') this.answer(e.speaker, e.text);
    else if (e.kind === 'blackout' && !e.on) { const p = this.marks.get('generator'); if (p) this.play('catch', p[0], p[1] + 0.8, p[2], 1); }
  }

  // ---------- the telephone ----------
  /** Whoever picked it up has it at the ear. The others in the booth hear a small voice in a hand. */
  private answer(speaker: string, text: string) {
    const honest = speaker === 'Day shift'; if (!honest && speaker !== 'Night shift' && !this.names.has(speaker)) return; const phone = this.t - this.picked < 1.5, p = this.marks.get('phone'), mine = !phone || this.by === this.mine;
    this.ringOff(); this.rings = false; this.hangUp(); this.hushMe(); if (!this.live || !this.sfx.running) return; if (phone && p) this.play('hook', p[0], p[1] + 0.1, p[2], 1); if (!mine && (!p || Math.hypot(p[0] - this.head.x, p[1] - this.head.y, p[2] - this.head.z) > 9)) return;
    const c = this.sfx.ctx, g = c.createGain(), spot = mine ? null : new Spot(c, this.sfx.listener.getInput(), 0.9, 1.6, 30); g.gain.value = mine ? 0.9 : 1.3; if (spot) { spot.move(p![0], p![1] + 0.3, p![2]); g.connect(spot.panner); } else g.connect(this.sfx.bus.mix);
    this.call = { g, spot, end: c.currentTime + line(this.sfx.synth, g, text, honest, phone) + 2.6 };
  }
  private hangUp() { const l = this.call; if (l) { l.g.disconnect(); l.spot?.panner.disconnect(); this.call = null; } }
  /** In the middle of a stroke. */
  private ringOff() { if (this.bell) { this.bell.g.disconnect(); this.bell = null; } this.bellT = 0; }
  private telephone(dt: number) {
    const now = this.sfx.ctx.currentTime; if (this.call && this.call.end <= now) this.hangUp(); if (this.bell && this.bell.end <= now) { this.bell.g.disconnect(); this.bell = null; }
    if (!this.rings) { if (this.bell) this.ringOff(); return; } this.bellCut!.to(this.inside ? 9000 : 620); if ((this.bellT -= dt) > 0) return; this.bellT = 2.9; if (this.bell) this.bell.g.disconnect();
    const c = this.sfx.ctx, g = c.createGain(); g.gain.value = SPEC.bell[0] * (this.gentle ? 0.6 : 1); g.connect(this.bellBox!); this.bell = { g, end: now + SPEC.bell[2] }; judeRecipe(this.sfx.synth, 'bell', g, 1, 1);
  }

  // ---------- your relief ----------
  /** Something real happens. Whoever was on the ramp is not there any more. */
  private scared() { this.fright = this.t; this.nobody(); }
  private nobody() { if (this.t < this.came + 14) for (let i = this.queue.length - 1; i >= 0; i--) { const k = this.queue[i].kind; if (k === 'boot' || k === 'inhale') this.queue.splice(i, 1); } }
  /** Once a shift, for whoever has sat at the desk without a break: the next one comes up the ramp behind you, stops, and breathes in to say it. */
  private relief(dt: number, ear: number, me: PlayerSnap) {
    const s = this.s; if (!ear || me.dead || me.downed) { if (this.sat > 0) { this.sat = 0; this.nobody(); } return; } this.sat += dt;
    if (this.came < Infinity || this.sat < this.patience || !s || s.breach || this.out || this.rings || this.call || this.echo || this.queue.length || this.t - this.fright < APART_SEC || (jude.left > HALF - 3 && jude.left < HALF + APART_SEC + 12)) return;
    const h = this.head, e = this.sfx.listener.matrixWorld.elements, n = Math.hypot(e[8], e[10]) || 1, bx = e[8] / n, bz = e[10] / n, side = bx + bz > 0 ? 1 : -1, x1 = h.x + bx * 1.15, z1 = h.z + bz * 1.15, top = RAMP[0] * side, foot = RAMP[1] * side, floor = h.y - 1.6; let at = 0.2;
    for (let i = 0; i < 6; i++, at += 0.62 + r() * 0.05) { const k = i / 5, x = foot + (top - foot) * k; this.later(at, 'boot', x, floor * k, x, k * 0.4); }
    const far = Math.hypot(x1 - top, z1 - top), steps = Math.max(2, Math.round(far / 1.0)); for (let i = 1; i <= steps; i++, at += 0.6 + r() * 0.05) { const k = i / steps; this.later(at, 'boot', top + (x1 - top) * k, floor, top + (z1 - top) * k, 0.4 + 0.6 * k); }
    this.later(at + 0.75, 'inhale', x1, h.y + 0.05, z1, 1, true); this.came = this.t;
  }

  // ---------- your own voice ----------
  /** Once a shift, for whoever stands at the desk: what they said a while ago, out of a wing they are not in. */
  private myself(ear: number, dead: boolean, me: PlayerSnap) {
    const now = this.sfx.ctx.currentTime, on = this.t - this.begun; if (this.echo && this.echo.end <= now) this.forgetMe(); if (this.spent || !this.bank || on < ALONE - 45) return;
    if (!this.said) { if ((this.run & 31) === 0) { const b = this.bank.past(me.id, 12); if (b) this.said = { b, from: this.t }; } return; }
    if (on < this.echoAt || this.t - this.said.from < 38 || !ear || ear > 14 || dead || me.dead || me.downed || this.call || this.rings || this.queue.length || this.t < this.quietTill || Math.abs(this.t - this.came) < APART_SEC) return;
    const c = this.sfx.ctx, g = c.createGain(), src = c.createBufferSource(), far = filter(c, 'lowpass', 2300, 0.6); src.buffer = this.said.b; src.connect(far); for (const [sec, v] of [[0, 0.75], [0.071, 0.42], [0.163, 0.27], [0.291, 0.15]]) { const d = c.createDelay(0.5), a = c.createGain(); d.delayTime.value = sec; a.gain.value = v; far.connect(d).connect(a).connect(g); } // an empty hall says it again
    g.gain.value = 0.55; g.connect(this.speaker!.input); this.fright = this.t; this.speak('foot', 0.8, 1); src.start(now + 0.9); this.echo = { g, src, end: now + 1.5 + this.said.b.duration }; this.spent = true;
  }
  /** A real voice begins: this one was never there. */
  private hushMe() { if (this.echo) this.forgetMe(); }
  private forgetMe() { if (this.echo) { try { this.echo.src.stop(); } catch { /* it has not begun */ } this.echo.g.disconnect(); this.echo.src.disconnect(); this.echo = null; } if (this.said) { this.said.b.getChannelData(0).fill(0); this.said = null; } }

  sync(s: WatchSnap, broken: readonly BreakableSnap[]): void {
    if (!this.here) return; this.s = s; this.rings = s.ring && this.t - this.picked > 0.5; if (this.rings) { this.rang = this.t; this.scared(); } this.out = (s.flags & 1) !== 0; let bits = 0; for (const b of broken) { const bit = this.doors.get(b.id); if (bit !== undefined && !b.on) bits |= 1 << bit; } if (broken.length) jude.shut = bits;
  }

  /** `ear` = the camera listened to at the desk, 1 to 16, 0 = none. */
  update(dt: number, o: { camera: THREE.Vector3; ear: number; monsters: readonly MonsterPose[]; players: readonly PlayerSnap[]; me: PlayerSnap }): void {
    if (!this.here) return; this.t += dt; this.run++; const c = o.camera, h = this.head; h.x = c.x; h.y = c.y; h.z = c.z; this.inside = c.y > CORE && Math.hypot(c.x, c.z) < GLASS;
    if ((this.run & 15) === 0) this.count(o.players);
    this.zones.hold = this.inside && this.t >= this.quietFrom && this.t < this.quietTill; if (!this.sfx.running) { this.queue.length = 0; return; }
    if (!this.live) this.wake(); this.reap(); this.mine = o.me.id; if ((this.run & 63) === 1) for (const p of o.players) this.names.add(p.name); if (this.halls.length) this.darken(); this.telephone(dt);
    for (let i = this.queue.length - 1; i >= 0; i--) { const q = this.queue[i]; if (q.at <= this.t) { this.queue.splice(i, 1); this.play(q.kind, q.x, q.y, q.z, q.k, q.dry); } }
    // Three o'clock: whatever runs in this house holds still, and the desk with it.
    if (this.t < this.mute) { this.beds!.hush(); this.speaker!.set(false, false); this.hushMe(); return; }
    const s = this.s, zone = this.zones.here, at: Wing = (zone && WING[zone.key]) ?? (c.y < -1 ? 'deep' : ''), w = at === 'cold' || at === 'fire' ? 0 : at === 'hall' ? 1 : at === 'ward' || at === 'bath' ? 2 : at === 'boiler' ? 3 : -1;
    this.beds!.set(at, !this.out, w < 0 || this.t > this.darkT[w], !!s && (s.flags & 2) !== 0);
    const life = LIFE[at]; if (life && (this.lifeT -= dt) <= 0) { this.lifeT = life[1] * (0.4 + r() * 1.2); const a = r() * 6.283, d = 3 + r() * 9; this.play(life[0], c.x + Math.cos(a) * d, c.y + (life[0] === 'drip' ? -1.3 : 0.6), c.z + Math.sin(a) * d, 0.5); }
    // Somebody turns the generator, or two keys at once. Cranks and levers say so themselves (cue 4).
    if (s && s.holds.length && (this.beatT -= dt) <= 0) { this.beatT = 0.78; for (const q of s.holds) { const u = this.uses.get(q.id); if (u && (u.key === 'generator' || u.key.startsWith('key_'))) this.play('ratchet', u.p[0], u.p[1], u.p[2], q.k); } }
    this.listen(dt, o.ear, o.monsters, o.players, o.me);
  }

  /** The speaker and the glass. The same body has the same pitch in both, so the ear knows it again. */
  private listen(dt: number, ear: number, monsters: readonly MonsterPose[], players: readonly PlayerSnap[], me: PlayerSnap) {
    if (ear !== this.ear) { this.ear = ear; if (ear) this.speak('pop', 0.35, 1); }
    const s = this.s, dead = !ear || !s || this.out || (ear > 14 ? this.t > this.clear5 : (s.cams >> (ear - 1) & 1) === 1); this.speaker!.set(ear > 0 && !this.out, dead); this.myself(ear, dead, me); this.relief(dt, ear, me); const cam = ear ? this.cams[ear - 1] : null;
    for (let i = 0; i < monsters.length; i++) {
      const p = monsters[i]; if (p.state === 'dead' || (p.kind === 'mimic' && p.phase === 1)) continue; let m = this.minds.get(p.id); if (!m) { m = { run: 0, stride: 0, next: r() * 2, f: 0.84 + r() * 0.3, heard: -99, near: false }; this.minds.set(p.id, m); } m.run = this.run;
      m.stride += p.speed * dt; m.next -= dt; const d = cam && !dead ? Math.hypot(p.x - cam[0], p.z - cam[2]) : 99, step = m.stride > 0.95, drag = m.next <= 0;
      if (d < MIC && Math.abs(p.y - cam![1]) < 5) { const v = 1 / (1 + (d / 6) ** 2); if (step) this.speak('foot', v, m.f); if (drag) { this.speak('scrape', v, m.f); m.heard = this.t; } }
      // Outside the glass: no speaker, no echo, an arm's length away.
      const ring = Math.hypot(p.x, p.z), near = this.inside && p.y > -1 && ring > GLASS - 0.5 && ring < RING; if (near && (drag || (!m.near && this.t - m.heard < 40))) { const k = Math.max(0.62, (GLASS - 0.4) / ring); this.play('scrape', p.x * k, Math.max(p.y + 0.6, this.head.y - 1.1), p.z * k, 1, true, 1, m.f); m.next = 4 + r() * 5; if (!m.near) this.sfx.lead(this.sfx.ctx.currentTime, 1.6); }
      m.near = near; if (step) m.stride = 0; if (drag) m.next = Math.max(m.next, 2.6 + r() * 3.6);
    }
    if (cam && !dead && this.t > this.seen) for (const p of players) { if (p.id === me.id || p.dead || !p.connected) continue; const v = Math.hypot(p.v[0], p.v[2]); if (v > 1 && Math.hypot(p.p[0] - cam[0], p.p[2] - cam[2]) < MIC * 0.7 && Math.abs(p.p[1] - cam[1]) < 5) { this.seen = this.t + 1.9 / v; this.speak('step', 1.6, 1); break; } } // a friend, with boots on
    if ((this.run & 63) === 0) this.minds.forEach(this.forget);
  }
  /** Who lies without a tag: the register (ui/Note.ts) writes them in. */
  private count(players: readonly PlayerSnap[]) { let bits = 0; for (let i = 0; i < players.length; i++) if (players[i].dead && players[i].connected) bits |= 1 << i; if (bits !== this.deadBits) { this.deadBits = bits; jude.dead = players.filter((_, i) => bits >> i & 1).map(p => p.name); } }
  private forget = (m: Mind, id: number) => { if (m.run !== this.run) this.minds.delete(id); };

  // ---------- places ----------
  private wake() {
    const c = this.sfx.ctx, ear = this.sfx.listener.getInput();
    if (!this.beds) {
      const slot = (to: AudioNode): Slot => ({ spot: new Spot(c, to, 5), g: null, end: 0, rank: 0 }); for (let i = 0; i < ROOMY; i++) this.room.push(slot(ear)); for (let i = 0; i < DRY; i++) this.dry.push(slot(this.sfx.bus.mix));
      this.way = c.createGain(); this.way.gain.value = Sfx.CALM; this.beds = new WardBeds(c, this.way); this.booth = c.createGain(); this.speaker = new DeskSpeaker(c, this.booth); this.deskSpot = new Spot(c, ear, 1.7, 1.5, 40);
      this.bellBox = filter(c, 'lowpass', 9000, 0.5); this.bellCut = new Dial(c, this.bellBox.frequency, 0.08, 30); this.bellSpot = new Spot(c, ear, SPEC.bell[1], 1.1, 160);
    }
    const p = this.marks.get('desk') ?? [0, 2.4, 3.2]; this.deskSpot!.move(p[0] + 0.5, p[1] + 1.15, p[2] + 1.1, true); this.way!.connect(ear); this.booth!.connect(this.deskSpot!.panner);
    const q = this.marks.get('phone') ?? p; this.bellSpot!.move(q[0], q[1] + 0.1, q[2], true); this.bellBox!.connect(this.bellSpot!.panner); this.live = true;
  }
  /** From `a` to `b` seconds from now there is nothing in the booth to hear. */
  private silence(a: number, b: number) { this.quietFrom = this.t + a; this.quietTill = this.t + b; }
  private later(sec: number, kind: JudeSound, x: number, y: number, z: number, k: number, dry = false) { this.queue.push({ at: this.t + sec, kind, x, y, z, k, dry }); }
  private free(s: Slot) { if (s.g) { s.g.disconnect(); s.g = null; } s.end = s.rank = 0; }
  private reap() { const now = this.sfx.ctx.currentTime; for (const s of this.room) if (s.g && s.end <= now) this.free(s); for (const s of this.dry) if (s.g && s.end <= now) this.free(s); for (let i = this.spoken.length - 1; i >= 0; i--) if (this.spoken[i].end <= now) { this.spoken[i].g.disconnect(); this.spoken.splice(i, 1); } }
  private play(kind: JudeSound, x: number, y: number, z: number, k: number, dry = false, vol = 1, f?: number) {
    if (!this.live || !this.sfx.running) return; const [v, ref, sec, rank, sudden] = SPEC[kind]; if (Math.hypot(x - this.head.x, y - this.head.y, z - this.head.z) > ref * 14) return;
    const c = this.sfx.ctx; let s: Slot | null = null; for (const q of dry ? this.dry : this.room) { if (!q.g) { s = q; break; } if (q.rank < rank && (!s || q.rank < s.rank)) s = q; } if (!s) return; this.free(s);
    const g = s.g = c.createGain(); g.gain.value = v * vol * (sudden && this.gentle ? 0.45 : 1); g.connect(s.spot.panner); s.spot.reach(ref, 1.1, 160); s.spot.move(x, y, z, true); s.end = c.currentTime + sec + 0.15; s.rank = rank; const model = kind === 'boot' || kind === 'inhale' ? 'HRTF' : 'equalpower'; if (s.spot.panner.panningModel !== model) s.spot.panner.panningModel = model; // only ears can tell behind from in front
    judeRecipe(this.sfx.synth, kind, g, k, f);
  }
  /** Out of the box on the desk. */
  private speak(kind: JudeSound | 'step', vol: number, f: number) {
    if (!this.live || !this.sfx.running || this.spoken.length >= SPOKEN) return; const c = this.sfx.ctx, g = c.createGain(); g.gain.value = vol * (kind === 'step' ? 0.5 : SPEC[kind][0]); g.connect(this.speaker!.input); this.spoken.push({ g, end: c.currentTime + (kind === 'step' ? 0.3 : SPEC[kind][2]) + 0.1 });
    if (kind === 'step') recipe(this.sfx.synth, 'step', () => g); else judeRecipe(this.sfx.synth, kind, g, 0.5, f);
  }
}
/** Seconds of the shift before the desk may say something in your voice. */
const ALONE = 90;
/** The ramps of the booth, top and foot, on the diagonal. Seconds between what frightens you and somebody who only comes to work, and what is left of the shift at three. */
const RAMP = [4.95, 11.55], APART_SEC = 25, HALF = 180;
/** Percent at which the desk speaks up. */
const WARN = [5, 10, 25];
