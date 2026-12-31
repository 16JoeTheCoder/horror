// Synthesised sound effects: no audio files to load.
import { tuned } from '../net/tuned';
import * as THREE from 'three';
import type { PlayerSnap } from '../../../shared/protocol';
import { MAX_HP } from '../../../shared/protocol';
import { Insects } from './Insects';
import { type Bus, Dial, Spot, Synth, filter, master, noiseBuffer } from './Synth';

export type SoundKind = 'rifle' | 'pistol' | 'swing' | 'clang' | 'hit' | 'flesh' | 'jam' | 'clear' | 'reload' | 'step' | 'roll' | 'chop' | 'down' | 'revive' | 'dirt' | 'glass' | 'signal' | 'ammo' | 'blackout' | 'power' | 'shotgun' | 'rifle_suppressed' | 'pump' | 'shell' | 'inhale' | 'exhale' | 'gasp' | 'strain' | 'lock' | 'clatter';
/** How loud the insects are on a dry, still night. */
const NIGHT = 0.045;
/** A calm heart, and how loud it gets at worst: felt more than heard, far below speech and gunfire. */
const REST = 62, HEART = 0.2;
export const SOUNDS: readonly SoundKind[] = ['rifle', 'pistol', 'swing', 'clang', 'hit', 'flesh', 'jam', 'clear', 'reload', 'step', 'roll', 'chop', 'down', 'revive', 'dirt', 'glass', 'signal', 'ammo', 'blackout', 'power', 'shotgun', 'rifle_suppressed', 'pump', 'shell', 'inhale', 'exhale', 'gasp', 'strain', 'lock', 'clatter'];
const GUNS: ReadonlySet<SoundKind> = new Set<SoundKind>(['rifle', 'pistol', 'shotgun', 'rifle_suppressed']);
/** What a trigger sounds like: weapon slot 1..4 and the bits of `PlayerSnap.atts`. */
export const shotSound = (slot: number, atts: number): SoundKind => slot === 1 ? atts & 1 ? 'rifle_suppressed' : 'rifle' : slot === 2 ? 'pistol' : slot === 4 ? 'shotgun' : 'swing';

/** One sound, built from layers. out(volume, reach) opens its place in the world. Gunfire only: room = fired between four walls, tail = how much of the answer reaches you. */
export function recipe(s: Synth, kind: SoundKind, out: (vol: number, ref?: number) => AudioNode, room = false, tail = 1) {
  const r = Math.random;
  switch (kind) {
    case 'rifle': { // the crack, the blast behind it, the weight under it, the bolt, and then whatever stands around answers
      const o = out(1, 14), f = 0.94 + r() * 0.12;
      s.burst(o, 'highpass', 5200 * f, 2400, 0.02, 1.5); s.burst(o, 'bandpass', 2700 * f, 900, 0.055, 1.5, 0.7, { hold: 0.004 }); s.burst(o, 'lowpass', 7000 * f, 240, 0.24, 1.7, 0.8, { hold: 0.016 });
      s.tone(o, 'sine', 170 * f, 36, 0.4, 1.35, { hold: 0.035 }); s.tone(o, 'triangle', 88 * f, 33, 0.3, 0.5, { hold: 0.03 });
      s.burst(o, 'bandpass', 3700, 2600, 0.022, 0.34, 5, { delay: 0.056 }); s.burst(o, 'bandpass', 2300, 1700, 0.03, 0.30, 5, { delay: 0.088 }); s.tone(o, 'triangle', 1430 * f, 1390, 0.05, 0.07, { delay: 0.09 });
      const a = s.gain((room ? 0.30 : 0.12) * tail, room ? s.walls : s.valley); s.burst(a, 'lowpass', 3000 * f, 200, 0.16, 1.1, 0.8, { hold: 0.01 }); s.tone(a, 'sine', 150 * f, 42, 0.2, 1.1, { hold: 0.02 }); break;
    }
    case 'pistol': { // suppressed: a cough of gas with a fist behind it, then the slide, which is the sharpest thing about it
      const o = out(0.42, 4), f = 0.94 + r() * 0.12;
      s.burst(o, 'bandpass', 2700 * f, 640, 0.07, 1.2, 1.1); s.burst(o, 'highpass', 5400, 3000, 0.035, 0.4, 0.7, { delay: 0.003 }); s.burst(o, 'lowpass', 1500 * f, 150, 0.13, 1, 0.8, { hold: 0.008 }); s.tone(o, 'sine', 200 * f, 50, 0.15, 1.05, { hold: 0.012 });
      s.burst(o, 'bandpass', 3500, 2600, 0.018, 0.55, 6, { delay: 0.040 }); s.burst(o, 'bandpass', 2300, 1700, 0.026, 0.5, 6, { delay: 0.077 }); s.tone(o, 'triangle', 1900 * f, 1860, 0.04, 0.08, { delay: 0.078 });
      const a = s.gain((room ? 0.10 : 0.035) * tail, room ? s.walls : s.valley); s.burst(a, 'lowpass', 1500 * f, 180, 0.1, 1); s.tone(a, 'sine', 140 * f, 50, 0.12, 0.8); break;
    }
    case 'shotgun': { // no crack to speak of: a door slammed in your chest, a sheet of gas torn after it, and the place it was fired in
      const o = out(1, 17), f = 0.95 + r() * 0.1;
      s.burst(o, 'highpass', 3600 * f, 1700, 0.024, 1.1); s.burst(o, 'bandpass', 1450 * f, 420, 0.10, 1.7, 0.7, { hold: 0.008 }); s.burst(o, 'lowpass', 4600 * f, 110, 0.46, 2.0, 0.8, { hold: 0.024 });
      s.tone(o, 'sine', 112 * f, 25, 0.66, 1.75, { hold: 0.05 }); s.tone(o, 'triangle', 58 * f, 24, 0.5, 0.85, { hold: 0.05 }); s.burst(o, 'bandpass', 620, 180, 0.5, 0.5, 0.8, { delay: 0.05, attack: 0.03 });
      const a = s.gain((room ? 0.46 : 0.20) * tail, room ? s.walls : s.valley); s.burst(a, 'lowpass', (room ? 2600 : 1700) * f, 130, 0.24, 1.2, 0.8, { hold: 0.02 }); s.tone(a, 'sine', (room ? 128 : 92) * f, 32, 0.32, 1.35, { hold: 0.03 }); break;
    }
    case 'rifle_suppressed': { // the gas is caught, the bullet is not: a dry slap, a snap that hangs over it, and the bolt as loud as both
      const o = out(0.55, 6), f = 0.95 + r() * 0.1;
      s.burst(o, 'bandpass', 2100 * f, 520, 0.075, 1.3, 1); s.burst(o, 'highpass', 6200, 4200, 0.028, 0.42, 0.7, { delay: 0.004 }); s.burst(o, 'lowpass', 1300 * f, 130, 0.16, 1.15, 0.8, { hold: 0.010 }); s.tone(o, 'sine', 165 * f, 42, 0.19, 1.15, { hold: 0.016 });
      s.burst(o, 'bandpass', 3700, 2600, 0.022, 0.6, 5, { delay: 0.056 }); s.burst(o, 'bandpass', 2300, 1700, 0.03, 0.55, 5, { delay: 0.088 }); s.tone(o, 'triangle', 1430 * f, 1390, 0.05, 0.10, { delay: 0.09 });
      const a = s.gain((room ? 0.13 : 0.05) * tail, room ? s.walls : s.valley); s.burst(a, 'lowpass', 1700 * f, 170, 0.12, 1); s.tone(a, 'sine', 130 * f, 46, 0.14, 0.9); break;
    }
    case 'pump': { // counted from the shot, on the beats of PUMP in entities/Weapons.ts: back, the hull on the floor, forward
      const o = out(0.62, 5), f = 0.96 + r() * 0.08; for (const [t, hz, v] of [[0.25, 1500, 0.8], [0.37, 1050, 1], [0.47, 1700, 0.7], [0.61, 1250, 1.1]]) { s.burst(o, 'bandpass', hz * f, hz * 0.7, 0.034, v, 2.6, { delay: t }); s.burst(o, 'lowpass', 620, 190, 0.05, v * 0.55, 0.8, { delay: t + 0.003 }); }
      s.burst(o, 'bandpass', 1900, 1100, 0.11, 0.32, 1.6, { delay: 0.26, attack: 0.02 }); s.burst(o, 'bandpass', 1100, 2100, 0.13, 0.32, 1.6, { delay: 0.48, attack: 0.02 }); s.tone(o, 'triangle', 240 * f, 180, 0.07, 0.4, { delay: 0.61 });
      for (const t of [0.72, 0.83, 0.90]) s.tone(o, 'sine', (1050 + r() * 260) * f, 980, 0.045, 0.13, { delay: t }); break;
    }
    case 'shell': { const o = out(0.5, 3), f = 0.93 + r() * 0.14; s.burst(o, 'bandpass', 1350 * f, 900, 0.03, 0.7, 2.2); s.burst(o, 'bandpass', 2400 * f, 1700, 0.10, 0.22, 3, { delay: 0.02, attack: 0.04 }); s.burst(o, 'bandpass', 1900 * f, 1300, 0.022, 1, 4, { delay: 0.125 }); s.tone(o, 'triangle', 300 * f, 210, 0.05, 0.45, { delay: 0.125 }); break; } // laid against the gate, pushed past the spring
    case 'inhale': { const o = out(0.30, 2); s.burst(o, 'bandpass', 900, 2500, 0.34, 0.9, 1.3, { attack: 0.20 }); s.burst(o, 'bandpass', 420, 300, 0.03, 0.8, 4, { delay: 0.35 }); break; } // quick, through the mouth, and the throat shuts
    case 'exhale': { const o = out(0.22, 2); s.burst(o, 'bandpass', 1250, 520, 0.95, 0.9, 1.1, { attack: 0.10, hold: 0.12 }); s.burst(o, 'bandpass', 620, 420, 0.6, 0.35, 4, { attack: 0.08 }); break; } // let out slowly, hoping
    case 'gasp': { // there is no more air. It tears in with a voice in it, is let go of, and torn in again
      const o = out(0.85, 5), v = r() * 30; for (const [t, k] of [[0, 1], [0.86, 0.66], [1.50, 0.42]]) {
        s.burst(o, 'bandpass', 700, 2700, 0.44, 1.2 * k, 1.1, { delay: t, attack: 0.12, hold: 0.09 }); s.burst(o, 'bandpass', 1500, 2100, 0.36, 0.55 * k, 5, { delay: t + 0.02, attack: 0.14 }); s.tone(o, 'sawtooth', 205 + v, 330 + v, 0.30, 0.10 * k, { delay: t + 0.03, attack: 0.12 }); s.burst(o, 'bandpass', 950, 430, 0.36, 0.75 * k, 1.2, { delay: t + 0.47, attack: 0.05 }); }
      break;
    }
    case 'strain': { const o = out(0.20, 1.5); s.burst(o, 'bandpass', 430, 260, 0.04, 1, 5); s.tone(o, 'triangle', 124, 96, 0.09, 0.5, { delay: 0.01 }); s.burst(o, 'bandpass', 1900, 1500, 0.05, 0.25, 4, { delay: 0.05 }); break; } // a swallow, with nothing to swallow
    case 'swing': { const o = out(0.35); s.burst(o, 'bandpass', 380, 1500, 0.2, 0.8, 1.8, { attack: 0.06 }); s.burst(o, 'lowpass', 260, 500, 0.16, 0.3, 0.8, { attack: 0.05 }); break; }
    case 'lock': { const o = out(0.45, 4); s.burst(o, 'bandpass', 3400, 2600, 0.025, 1, 4); s.tone(o, 'triangle', 2150, 2080, 0.09, 0.35); s.tone(o, 'sine', 190, 110, 0.07, 0.6); break; } // active reload: home at once
    case 'clatter': { const o = out(0.9, 10); s.ticks(o, 14, 0.5, 1800, 5200, 0.8, 5); for (const hz of [640, 1130, 1790]) s.tone(o, 'triangle', hz, hz * 0.96, 0.35, 0.3, { delay: 0.05 }); s.burst(o, 'lowpass', 900, 140, 0.16, 0.9, 0.8, { delay: 0.32 }); break; } // fumbled: the magazine on the floor
    case 'clang': { const o = out(0.35, 8), f = 0.95 + r() * 0.1; for (const [h, v] of [[523, 0.45], [1187, 0.32], [2093, 0.18], [3271, 0.08]]) s.tone(o, 'sine', h * f, h * f * 0.97, 0.5 - h / 9000, v); s.burst(o, 'highpass', 3000, 2000, 0.05, 0.5); break; }
    case 'hit': { const o = out(0.4); s.tone(o, 'sine', 150, 55, 0.13, 1); s.burst(o, 'lowpass', 1200, 200, 0.08, 0.6); break; }
    case 'flesh': { // something that is mostly water: a slap, the give behind it, a wet pull
      const o = out(0.5, 7), f = 0.9 + r() * 0.2; s.burst(o, 'lowpass', 1100 * f, 150, 0.1, 0.95); s.tone(o, 'sine', 118 * f, 46, 0.13, 0.75);
      s.burst(o, 'bandpass', 2300 * f, 800, 0.035, 0.4, 1.6, { delay: 0.004 }); s.burst(o, 'bandpass', 480 * f, 1500, 0.09, 0.34, 6, { delay: 0.035, attack: 0.02 }); break;
    }
    case 'jam': { const o = out(0.45); s.burst(o, 'highpass', 2500, 3500, 0.025, 1); s.tone(o, 'square', 950, 700, 0.03, 0.25, { delay: 0.03 }); break; }
    case 'clear': { const o = out(0.45); s.burst(o, 'bandpass', 1500, 2400, 0.06, 1, 3); s.burst(o, 'bandpass', 2200, 1100, 0.07, 1, 3, { delay: 0.11 }); s.ticks(o, 3, 0.1, 2600, 4200, 0.3, 6, 0.14); break; }
    case 'reload': { const o = out(0.35); s.burst(o, 'bandpass', 1200, 900, 0.05, 0.9, 3, { delay: 0.2 }); s.burst(o, 'lowpass', 500, 260, 0.12, 0.25, 0.8, { delay: 0.45, attack: 0.04 }); s.burst(o, 'bandpass', 1700, 1300, 0.05, 1, 3, { delay: 0.85 }); s.tone(o, 'sine', 170, 90, 0.06, 0.4, { delay: 0.85 }); s.burst(o, 'bandpass', 2300, 1500, 0.06, 0.9, 3, { delay: 1.1 }); break; }
    case 'step': { const o = out(0.10 + r() * 0.04, 2); s.burst(o, 'bandpass', 380 + r() * 300, 160, 0.09, 1, 0.9); s.ticks(o, 2, 0.07, 1500, 3400, 0.22, 2, 0.015); break; }
    case 'roll': { const o = out(0.28, 3); s.burst(o, 'lowpass', 300, 900, 0.42, 0.9); s.tone(o, 'sine', 95, 50, 0.12, 0.5, { delay: 0.12 }); break; }
    case 'chop': { const o = out(0.55, 7); s.burst(o, 'lowpass', 900, 120, 0.16, 1); s.tone(o, 'sawtooth', 120, 40, 0.1, 0.4); s.burst(o, 'bandpass', 2600, 500, 0.12, 0.5, 2, { delay: 0.03 }); s.ticks(o, 4, 0.06, 900, 2200, 0.5, 5, 0.01); break; }
    case 'down': { const o = out(0.4, 9); s.tone(o, 'triangle', 420, 95, 0.55, 0.7); s.burst(o, 'lowpass', 400, 80, 0.25, 0.8, 1, { delay: 0.3 }); break; }
    case 'revive': { const o = out(0.3, 9); [392, 494, 587].forEach((f, i) => s.tone(o, 'triangle', f, f, 0.22, 0.6, { delay: i * 0.09 })); break; }
    case 'glass': {
      const o = out(0.42); s.burst(o, 'highpass', 5200, 3400, 0.045, 1); s.burst(o, 'bandpass', 3100, 1900, 0.16, 0.5, 2.2, { delay: 0.012 });
      for (let i = 0; i < 7; i++) { const f = 2300 + r() * 4200; s.tone(o, 'sine', f, f * 0.985, 0.07 + r() * 0.2, 0.16, { delay: 0.015 + i * 0.028 + r() * 0.03 }); } break;
    }
    case 'dirt': { const o = out(0.18, 5); s.burst(o, 'bandpass', 900, 260, 0.08, 1, 0.9); s.ticks(o, 3, 0.12, 700, 2600, 0.3, 2, 0.04); break; }
    case 'signal': { // the recorder loses its picture
      const o = out(0.26); s.burst(o, 'highpass', 1400, 2600, 0.24, 0.8, 0.7, { hold: 0.09 }); s.tone(o, 'square', 118, 118, 0.16, 0.22, { hold: 0.08 }); s.tone(o, 'sine', 2900, 700, 0.12, 0.16, { delay: 0.05 }); s.ticks(o, 6, 0.22, 1800, 5200, 0.5, 5); break;
    }
    case 'ammo': { // loose rounds in a tin, then a magazine pushed home
      const o = out(0.85, 4); s.burst(o, 'bandpass', 900, 600, 0.07, 0.5, 1.4); s.ticks(o, 7, 0.16, 2600, 5200, 0.55, 9, 0.02);
      for (let i = 0; i < 4; i++) { const f = 2900 + r() * 1900; s.tone(o, 'sine', f, f * 0.99, 0.06 + r() * 0.05, 0.10, { delay: 0.03 + i * 0.04 + r() * 0.02 }); }
      s.burst(o, 'bandpass', 1500, 1150, 0.05, 0.9, 3, { delay: 0.27 }); s.tone(o, 'sine', 165, 85, 0.07, 0.5, { delay: 0.27 }); break;
    }
    case 'blackout': { // a breaker lets go, the wind takes the fire, a hum runs down into nothing
      const o = out(1); s.burst(o, 'lowpass', 1500, 170, 0.09, 1); s.tone(o, 'sine', 92, 38, 0.32, 0.9); s.ticks(o, 5, 0.12, 1300, 3400, 0.5, 6, 0.01);
      s.burst(o, 'lowpass', 1500, 130, 0.95, 0.5, 0.6, { delay: 0.05, attack: 0.14 });
      s.tone(o, 'sawtooth', 118, 24, 1.7, 0.11, { delay: 0.03, hold: 0.1 }); s.tone(o, 'triangle', 238, 41, 1.5, 0.20, { delay: 0.03, hold: 0.1 }); break;
    }
    case 'power': { // the breaker goes back in, tubes stutter, the fire takes
      const o = out(0.8); s.burst(o, 'bandpass', 1500, 850, 0.05, 1, 2); s.tone(o, 'sine', 128, 66, 0.12, 0.7); s.ticks(o, 5, 0.42, 2300, 4800, 0.4, 7, 0.09);
      s.tone(o, 'triangle', 62, 120, 0.95, 0.24, { delay: 0.06, attack: 0.36, hold: 0.16 }); s.tone(o, 'sawtooth', 121, 120, 0.8, 0.035, { delay: 0.3, attack: 0.2, hold: 0.1 });
      s.burst(o, 'lowpass', 190, 720, 0.65, 0.5, 0.7, { delay: 0.32, attack: 0.16 }); break;
    }
  }
}

/** Night insects, eleven seconds of them: three crickets that chirp in their own time, and a field further off that never stops. */
function insectBuffer(c: BaseAudioContext): AudioBuffer {
  const rate = c.sampleRate, sec = 11, n = rate * sec, b = c.createBuffer(2, n, rate), L = b.getChannelData(0), R = b.getChannelData(1);
  for (const [hz, every, pulses, vol, pan] of [[4180, 0.62, 3, 0.5, 0.15], [4560, 0.81, 4, 0.34, 0.9], [3890, 1.13, 3, 0.42, 0.55]]) for (let t = Math.random() * every; t < sec - 0.3; t += every * (Math.random() < 0.1 ? 2.4 : 0.94 + Math.random() * 0.12)) {
    const v = vol * (0.7 + Math.random() * 0.3); for (let p = 0; p < pulses; p++) { const at = Math.floor((t + p * 0.036) * rate), len = Math.floor(0.021 * rate); for (let i = 0; i < len; i++) { const x = Math.sin(i / rate * hz * 6.2832) * Math.sin(Math.PI * i / len) * v; L[at + i] += x * (1 - pan); R[at + i] += x * pan; } }
  }
  // The field: whole numbers of cycles in the buffer, so the loop has no seam.
  for (const [hz, beat, v] of [[4933, 27, 0.05], [5211, 31, 0.04], [5527, 23, 0.03]]) for (let i = 0; i < n; i++) { const t = i / rate, x = Math.sin(t * hz * 6.2832) * (0.5 + 0.5 * Math.sin(t * beat * 6.2832)) * v; L[i] += x; R[(i + 977) % n] += x; }
  return b;
}

export class Sfx {
  /** For scripts/verify: the same recipes on an OfflineAudioContext. */
  static readonly bench = { recipe, master, Synth, Spot };
  readonly listener = new THREE.AudioListener();
  readonly ctx = this.listener.context as AudioContext;
  /** Shared by every other sound module, so all of them use one noise bank, one valley and one limiter. */
  readonly synth: Synth;
  /** What gives way while one sound carries the scene. The score plays into this. */
  readonly under: GainNode;
  /** The woods themselves: wind, rain, insects, fire and the score. Dread turns it down when they fall silent; nothing a player needs is in here. */
  readonly beds: GainNode;
  /** How much of the open air gets in where you stand, 1 = you are in it. Zones.ts turns it down under a roof. */
  readonly outside: GainNode;
  /** Everything out of `beds`, 70 % softer than it was made: friends, steps and monsters come first. Room beds that do not go through `beds` take the same number. */
  static readonly CALM = 0.3;
  /** The master bus. Zones.ts puts its rooms in front of it, and what drowns everything else goes straight in. */
  readonly bus: Bus;
  /** CS19. Everything the listener hears before zones: the listener gain is the sound-effects bus, voices join here. */
  readonly mixIn: GainNode;
  /** Whether a place lies between four walls. WorldSfx knows the buildings and fills it in. */
  indoors: (x: number, y: number, z: number) => boolean = () => false;
  /** Own footsteps so far. Dread's follower listens to them. */
  steps = 0; private insects: Dial;
  /** The turbines run and you stand beside them: nobody's steps are heard. Dam.ts sets it. */
  drowned = false;
  /** 0..1: something is coming and the insects know it. Boss.ts sets it. */
  omen = 0;
  /** The campfire crackles. Off while a blackout has put it out. */
  fire = true;
  /** Where it burns. Oakhaven.ts moves it to the fire of the map. */
  readonly hearth = new THREE.Vector3(0, 0.4, 0);
  /** The crickets, one patch in each direction. They fall silent where something waits. */
  readonly night: Insects; private noise: AudioBuffer;
  private readonly top: GainNode;
  /** 0..1, everything there is to hear. Behind the limiter, so nothing changes but how loud it is. */
  set volume(v: number) { this.top.gain.setTargetAtTime(Math.min(1, Math.max(0, v)), this.ctx.currentTime, 0.02); }
  private started = false; private ledTill = 0;
  constructor() {
    this.top = this.ctx.createGain(); this.top.connect(this.ctx.destination); const bus = this.bus = master(this.ctx, this.top); this.noise = noiseBuffer(this.ctx); this.synth = new Synth(this.ctx, this.listener.getInput(), bus.loud);
    this.mixIn = this.ctx.createGain(); this.listener.gain.disconnect(); this.listener.gain.connect(this.mixIn); this.mixIn.connect(bus.mix);
    this.beds = this.ctx.createGain(); this.outside = this.ctx.createGain(); const calm = this.ctx.createGain(); calm.gain.value = Sfx.CALM; this.beds.connect(this.outside); this.outside.connect(calm).connect(this.listener.getInput()); this.under = this.ctx.createGain(); this.under.connect(this.beds);
    const chirp = this.ctx.createGain(); chirp.gain.value = 0; chirp.connect(this.beds); this.night = new Insects(this.ctx, chirp); this.insects = new Dial(this.ctx, chirp.gain, 1.5, 0.002); this.insects.to(NIGHT);
  }
  /** From `at` (context time) for `sec` seconds one sound carries the scene: thunder, a shriek, a Brute's blow. */
  lead(at: number, sec: number) {
    const g = this.under.gain; this.ledTill = Math.max(this.ledTill, at + sec); g.cancelScheduledValues(at);
    g.setTargetAtTime(0.1, at, 0.05); g.setTargetAtTime(1, this.ledTill, 0.9);
  }
  /** Must run inside a user gesture. The two echoes are computed here: with the first shot they would cost a frame. */
  unlock() { void this.ctx.resume().catch(() => undefined); if (!this.started) { this.started = true; this.ambience(); void this.synth.valley; void this.synth.walls; } }
  get running() { return this.ctx.state === 'running'; }

  private out(at: THREE.Vector3 | null, vol: number, ref = 6, to: AudioNode = this.listener.getInput()): AudioNode {
    const g = this.ctx.createGain(); g.gain.value = vol;
    if (at) { const p = new Spot(this.ctx, to, ref); p.move(at.x, at.y, at.z); g.connect(p.panner); } else g.connect(to);
    return g;
  }
  play(kind: SoundKind, at: THREE.Vector3 | null = null) {
    if (kind === 'step' && !at) this.steps++; if (!this.running || (kind === 'step' && this.drowned)) return; const gun = GUNS.has(kind); if (kind === 'shotgun') this.play('pump', at);
    if (!gun) { recipe(this.synth, kind, (vol, ref) => this.out(at, vol, ref)); return; }
    // The walls that answer are the shooter's. Further away the shot itself fades faster than what the valley makes of it.
    const e = this.listener.matrixWorld.elements, x = at?.x ?? e[12], y = at?.y ?? e[13], z = at?.z ?? e[14], d = Math.hypot(x - e[12], y - e[13], z - e[14]);
    recipe(this.synth, kind, (vol, ref) => this.out(at, vol, ref, this.synth.loud), this.indoors(x, y, z), 24 / (24 + d));
  }
  /** Rain and daylight send the insects home. StormSfx passes the weather on every frame. */
  weather(rain: number, day: number) { this.insects.to(NIGHT * Math.max(0, 1 - 2.2 * rain) * Math.max(0, 1 - 2 * day) * (1 - this.omen)); }

  // The player's own chest: two looping voices built once. A beat or a breath only schedules ramps on them.
  /** Beats per minute, 0 = dead. Counts on without sound, for the monitor. */
  bpm = REST; /** 0..1, jumps to 1 with every beat and fades. */ beat = 0;
  private body: { heart: GainNode; osc: OscillatorNode; breath: GainNode; band: BiquadFilterNode } | null = null;
  private beatT = 0; private breathT = 0; private inhale = false; private effort = 0; private shock = 0; private hp = MAX_HP;
  private held = false; private swallow = 0;
  /** 0..1, how far audio/events/panting.ts has taken the breath over. */
  panting = 0;
  /** Heart and breath of `me`, moving at `speed` m/s: fear, running and wounds drive them. Every frame of a match. */
  pulse(me: Pick<PlayerSnap, 'fear' | 'hp' | 'downed' | 'dead' | 'bleedout'> & Partial<Pick<PlayerSnap, 'breath' | 'holding'>>, speed: number, dt: number) {
    const on = me.dead ? 0 : 1, run = me.downed ? 0 : speed > 5.5 ? 1 : speed > 3 ? 0.3 : 0, wound = Math.min(1, Math.max(0, 1 - me.hp / MAX_HP));
    this.effort += (run - this.effort) * (1 - Math.exp(-dt / (run > this.effort ? 4.5 : 9))); if (me.hp < this.hp - 0.5) this.shock = Math.min(1, this.shock + (this.hp - me.hp) / 35); this.hp = me.hp; this.shock *= Math.exp(-dt / 5);
    // Held: not a breath any more, and the heart has the room to itself. spent = how much air is gone.
    const held = !!me.holding && !me.dead, spent = me.dead ? 0 : me.breath ?? 0;
    if (held !== this.held) { this.held = held; if (held) { this.play('inhale'); this.swallow = 2.6; this.body?.breath.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03); } else if (!me.dead && spent > 0.12) this.play(spent > 0.95 ? 'gasp' : 'exhale'); this.breathT = held ? 0 : spent > 0.95 ? 1.9 : 0.9; this.inhale = false; }
    if (held && spent > 0.45 && (this.swallow -= dt) <= 0) { this.swallow = 2.3 - 1.7 * spent + Math.random() * 0.4; this.play('strain'); }
    // Down: it races, and then it runs out with the blood.
    const goal = me.downed ? 44 + 96 * Math.min(1, me.bleedout / tuned.bleedout) : Math.min(182, REST + 66 * me.fear + 46 * this.effort + 34 * this.shock + 26 * wound * wound + 34 * spent);
    const felt = Math.max(me.fear * 1.1 - 0.12, this.effort * 0.55 - 0.12, this.shock * 0.8, held ? 0.45 + 0.55 * spent : spent * 0.7, me.downed ? 0.8 : wound * 1.1 - 0.45);
    if (!on) { this.bpm = this.effort = this.shock = 0; this.hp = MAX_HP; } else if (!this.bpm) this.bpm = REST; else this.bpm += (goal - this.bpm) * (1 - Math.exp(-dt / (goal > this.bpm ? 1.3 : 4)));
    this.chest(on * felt, held ? 0 : on * Math.max(me.fear, this.effort * 0.75, spent * 1.1), dt);
  }
  /** Fear alone, for callers without a player. level 0..1; silent at 0. */
  fear(level: number, dt: number) { this.bpm = REST + 80 * level; this.chest(level * 1.1 - 0.05, level, dt); }
  /** How hard the heart is felt and how hard the lungs work, 0..1. */
  private chest(felt: number, air: number, dt: number) {
    this.beat *= Math.exp(-8 * dt); const x = Math.min(1, Math.max(0, felt)), on = this.running; if (!this.bpm) { this.beat = this.beatT = 0; return; }
    if (on && !this.body && (x || air > 0.1)) this.body = this.makeBody(); const b = this.body, t = this.ctx.currentTime;
    if ((this.beatT -= dt) <= 0) {
      this.beatT = Math.max(0.02, this.beatT + 60 / this.bpm); this.beat = 1;
      if (on && b && x > 0.02) { const v = HEART * (0.35 + 0.65 * x) * Math.min(1, x * 5); this.thump(t, v); this.thump(t + Math.min(0.24, 60 / this.bpm * 0.32), v * 0.6); }
    }
    if ((this.breathT -= dt) <= 0) {
      this.inhale = !this.inhale; const half = (this.inhale ? 0.85 : 1.15) * (1.75 - 1.15 * Math.min(1, air)); this.breathT = half; const v = Math.max(0, air - 0.12) * (1 - this.panting) * (this.inhale ? 0.11 : 0.15); if (!on || !b || v <= 0) return;
      const g = b.breath.gain, f = b.band.frequency; g.setTargetAtTime(v, t, half * 0.16); g.setTargetAtTime(0, t + half * 0.5, half * 0.13); f.setTargetAtTime(this.inhale ? 1500 + 500 * air : 620, t, half * 0.3);
    }
  }
  private thump(t: number, v: number) {
    const b = this.body!; b.osc.frequency.setValueAtTime(82, t); b.osc.frequency.exponentialRampToValueAtTime(42, t + 0.09);
    b.heart.gain.setTargetAtTime(v, t, 0.007); b.heart.gain.setTargetAtTime(0, t + 0.045, 0.035);
  }
  private makeBody() {
    const c = this.ctx, heart = c.createGain(), osc = c.createOscillator(), breath = c.createGain(), band = filter(c, 'bandpass', 900, 0.9), air = c.createBufferSource(), out = this.listener.getInput();
    heart.gain.value = breath.gain.value = 0; osc.type = 'sine'; osc.frequency.value = 50; air.buffer = this.noise; air.loop = true;
    osc.connect(heart).connect(filter(c, 'lowpass', 130)).connect(out); air.connect(band).connect(breath).connect(out); osc.start(); air.start();
    return { heart, osc, breath, band };
  }

  /** Wind, insects, and the fire crackling at the camp. */
  private ambience() {
    const wind = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain(), lfo = this.ctx.createOscillator(), lg = this.ctx.createGain();
    wind.buffer = this.noise; wind.loop = true; f.type = 'lowpass'; f.frequency.value = 330; g.gain.value = 0.022; lfo.frequency.value = 0.09; lg.gain.value = 0.012;
    lfo.connect(lg).connect(g.gain); wind.connect(f).connect(g).connect(this.beds); wind.start(); lfo.start();
    this.night.start(insectBuffer(this.ctx)); const tick = () => {
      if (this.running && this.fire && !document.hidden) this.synth.burst(this.out(this.hearth, 0.05 + Math.random() * 0.13, 2.5, this.beds), 'bandpass', 1800 + Math.random() * 2600, 900, 0.018 + Math.random() * 0.03, 1, 1.2);
      setTimeout(tick, 60 + Math.random() * 260);
    };
    tick();
  }
}
