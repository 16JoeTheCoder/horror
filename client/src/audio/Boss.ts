// The two that end a chapter, heard. Neither has a bar over its head: what it is about to do, and how much of it is left, is in here.
// Every move has a shape of its own that fits into the seconds the server gives before the blow, so it can be learnt with closed eyes:
//   slam    everybody in there breathes in, higher and higher, and holds it        throw  something is torn loose, then it falls, on you
//   ring    the ground drums faster and faster; then the wave runs towards your feet    charge three stamps, each sooner than the last
//   call    the chime of the camp, backwards / a tape that finds its place            vent   three bolts, steam, and at the end the valve turns
// Before it comes the woods go wrong: first the insects, then the air, then everything. The silence itself is Dread's, so there is only ever one.
import type { EnemyKind, GameEvent, Snapshot, Vec3, WorldInit } from '../../../shared/protocol';
import { WATER_HIGH, WATER_LOW } from '../../../shared/protocol';
import design from '../../../shared/game_design.json';
import type { MonsterPose } from '../net/MonsterPose';
import type { Dread } from './Dread';
import type { Sfx } from './Sfx';
import { tannoy } from './Speakers';
import { VOWELS, mouth, speak, type Speaker, type Vowel } from './Speech';
import { Dial, Spot, type Synth, bed, filter, shaper } from './Synth';
import type { ZoneSfx } from './Zones';

export type BossKind = 'matriarch' | 'abomination';
export type BossSound = 'rise' | 'slam' | 'throw' | 'fall' | 'land' | 'call' | 'ring' | 'stomp' | 'wave' | 'charge' | 'crash' | 'vent' | 'phase' | 'maim' | 'die' | 'foot' | 'count';
export const BOSS_SOUNDS: readonly BossSound[] = ['rise', 'slam', 'throw', 'fall', 'land', 'call', 'ring', 'stomp', 'wave', 'charge', 'crash', 'vent', 'phase', 'maim', 'die', 'foot', 'count'];
export const isBoss = (k: EnemyKind): k is BossKind => k === 'matriarch' || k === 'abomination';
const r = Math.random;
/** Everybody who is in there. */
const HER = [87, 104, 131, 175, 233], CHIME = [659.3, 523.3, 587.3, 392];
const NINE: readonly Speaker[] = [98, 121, 143, 109, 187, 132, 90, 205, 116].map((hz, i) => ({ hz, size: 0.92 + (i * 7 % 5) * 0.05, breath: 0.25, rough: 0.5, rate: 0.82 + (i * 5 % 4) * 0.05, flat: 0.9 })), WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

/** Several throats on one breath: from one pitch to another, from one vowel to another. swell = most of it is the way up, and then it is cut. */
function choir(s: Synth, o: AudioNode, from: Vowel, to: Vowel, f0: number, f1: number, late: number, sec: number, vol: number, swell = false, size = 0.86) {
  const m = mouth(s, s.gain(vol, o), from, to, late, sec, size, 0.2), at = { delay: late, attack: swell ? sec * 0.86 : Math.min(0.09, sec * 0.2), hold: swell ? sec * 0.09 : sec * 0.45 };
  for (const hz of HER) { const d = 0.985 + r() * 0.03; s.tone(m, 'sawtooth', hz * f0 * d, hz * f1 * d, sec, 0.24, { ...at, delay: late + r() * 0.03 }); } s.burst(m, 'bandpass', 900, swell ? 2600 : 700, sec, 0.45, 0.7, at);
}
/** The two bars over the entrance of the camp. back = as she remembers it. */
function chime(s: Synth, o: AudioNode, back: boolean, late: number, step: number, n = 3) {
  for (let i = 0; i < n; i++) { const hz = CHIME[back ? n - 1 - i : i], t = late + i * step; for (const [k, v] of [[1, 0.5], [2.76, 0.16], [5.4, 0.05]]) if (back) s.tone(o, 'sine', hz * k * 0.99, hz * k, step * 1.25, v, { delay: t, attack: step * 1.2 }); else s.tone(o, 'sine', hz * k, hz * k * 0.998, step * 3, v, { delay: t, attack: 0.004 }); }
}

/** One sound, built from layers. t = seconds until it hits. k 0..1: how badly it is hurt (foot, count), how far the wave has to run. out(vol, ref): its place in the world. */
export function bossRecipe(s: Synth, who: BossKind, kind: BossSound, out: (vol: number, ref: number) => AudioNode, t = 1, k = 0.3) {
  const f = 0.96 + r() * 0.08, her = who === 'matriarch';
  switch (kind) {
    case 'rise': { // two seconds in which something stands up that was never lying down
      const o = out(0.85, 16); s.burst(o, 'lowpass', 90, 340, t, 0.9, 1, { attack: t * 0.7 }); s.tone(o, 'sine', 31, 46, t, 0.6, { attack: t * 0.6 }); s.ticks(o, 26, t, 260, 1500, 0.55, 5, 0.1);
      if (her) { for (let i = 0; i < 4; i++) s.tone(o, 'sawtooth', (84 + r() * 50) * f, 150 + r() * 60, 0.5, 0.11, { delay: 0.2 + i * 0.4, attack: 0.3 }); chime(s, tannoy(s.ctx, s.gain(0.9, o)), true, 0.15, t * 0.27); choir(s, o, 'm', 'a', 0.7, 1.25, t * 0.62, 1.5, 0.8); }
      else { for (let i = 0; i < 7; i++) { const at = t * 0.12 * i + r() * 0.05; s.burst(o, 'bandpass', 2300 * f, 1500, 0.025, 1, 3, { delay: at }); s.tone(o, 'sine', 150, 70, 0.09, 0.7, { delay: at }); } s.tone(o, 'sawtooth', 24, 100, t * 0.9, 0.20, { delay: 0.2, attack: t * 0.6 }); s.tone(o, 'triangle', 48, 201, t * 0.9, 0.24, { delay: 0.2, attack: t * 0.6 }); s.burst(o, 'highpass', 2400, 1500, 1.1, 0.35, 0.7, { delay: t * 0.8, attack: 0.05, hold: 0.2 }); s.tone(o, 'square', 97, 96, 1.1, 0.10, { delay: t * 0.85, attack: 0.03, hold: 0.6 }); }
      break;
    }
    case 'slam': { // up, up, and then nobody breathes
      const o = out(0.85, 11), up = Math.max(0.2, t - 0.10); if (her) { choir(s, o, 'u', 'a', 0.62, 1.55, 0, up, 1, true); s.tone(o, 'sawtooth', 92 * f, 188 * f, up, 0.10, { attack: up * 0.8 }); s.ticks(o, 6, up, 400, 1700, 0.4, 7); }
      else { s.burst(o, 'bandpass', 240, 1900, up, 2.2, 1.8, { attack: up * 0.8, hold: up * 0.15 }); s.tone(o, 'sawtooth', 58, 176, up, 0.42, { attack: up * 0.7, hold: up * 0.25 }); s.tone(o, 'triangle', 117, 353, up, 0.55, { attack: up * 0.7, hold: up * 0.25 }); s.ticks(o, 9, up, 1800, 4200, 0.6, 8); } break;
    }
    case 'throw': { // it takes hold; it comes loose; it lets go
      const o = out(0.85, 11); if (her) { s.tone(o, 'sawtooth', 128 * f, 262 * f, 0.36, 0.20, { attack: 0.28 }); s.burst(o, 'bandpass', 700, 1500, 0.36, 0.40, 6, { attack: 0.3 }); }
      else { for (const at of [0, 0.13]) { s.burst(o, 'bandpass', 2100, 1300, 0.03, 1, 3, { delay: at }); s.tone(o, 'sine', 140, 66, 0.10, 0.8, { delay: at }); } s.tone(o, 'sawtooth', 118, 390, 0.38, 0.13, { attack: 0.25 }); s.tone(o, 'triangle', 236, 780, 0.38, 0.12, { attack: 0.25 }); }
      s.burst(o, 'bandpass', her ? 1900 : 1300, 500, 0.12, 1.3, her ? 1.2 : 4, { delay: 0.36 }); s.ticks(o, 11, 0.2, 700, her ? 3000 : 5200, 0.9, 6, 0.36); s.tone(o, 'sine', 118, 52, 0.18, 0.7, { delay: 0.37 }); if (her) choir(s, o, 'e', 'a', 1.2, 0.8, 0.56, 0.34, 0.75); else s.burst(o, 'highpass', 1700, 3600, 0.24, 0.5, 0.7, { delay: 0.58 });
      s.burst(o, 'bandpass', 260, 900, 0.24, 0.8, 1.1, { delay: 0.54, attack: 0.12 }); break;
    }
    case 'fall': { // where it comes down: from high to low, and louder until it is there
      const o = out(1.7, 8), at = 0.62, d = Math.max(0.2, t - at); if (her) { for (let i = 0; i < 6; i++) { const u = at + d * i / 6, hz = 1180 * (1 - i * 0.105); s.tone(o, 'triangle', hz, hz * 0.88, d / 5, 0.05 + 0.055 * i, { delay: u, attack: d / 12 }); } s.burst(o, 'bandpass', 1500, 480, d, 0.9, 2.4, { delay: at, attack: d * 0.9 }); }
      else { for (const hz of [310, 316, 468]) s.tone(o, 'sawtooth', hz, hz * 0.34, d, 0.12, { delay: at, attack: d * 0.92 }); s.burst(o, 'bandpass', 900, 260, d, 0.9, 1.6, { delay: at, attack: d * 0.9 }); s.ticks(o, 8, d, 2200, 5200, 0.25, 8, at); }
      break;
    }
    case 'land': { // k 0: what it threw. k 1: itself
      const o = out(1, 13), fist = k > 0.5; s.tone(o, 'sine', 84 * f, 23, fist ? 0.75 : 0.5, 1.5, { hold: 0.03 }); s.burst(o, 'lowpass', 2100, 90, fist ? 0.40 : 0.24, 1.6, 0.8, { hold: 0.02 }); s.burst(o, 'bandpass', 620 * f, 230, 0.20, 1, 1); s.ticks(o, 16, 0.9, 350, 2100, 0.55, 3, 0.06);
      if (her && !fist) { s.tone(o, 'triangle', 176 * f, 168, 0.45, 0.6); for (let i = 0; i < 9; i++) s.tone(o, 'triangle', (212 - i * 5) * f, 196, 0.055, 0.30 * (1 - i / 10), { delay: 0.05 + i * 0.058 }); } // the post goes on shaking
      else if (!fist) { for (const [hz, v] of [[163, 0.55], [287, 0.42], [519, 0.3], [1010, 0.18]]) s.tone(o, 'triangle', hz * f, hz * 0.96, 0.6, v); s.ticks(o, 14, 0.7, 2600, 7000, 0.5, 9, 0.03); s.tone(o, 'sawtooth', 119, 40, 0.7, 0.12, { delay: 0.1 }); }
      else if (her) s.burst(o, 'bandpass', 460, 1300, 0.12, 0.5, 5, { delay: 0.04, attack: 0.02 }); else s.tone(o, 'triangle', 231 * f, 224, 0.8, 0.4); break;
    }
    case 'call': {
      const o = out(0.75, 18); if (her) { chime(s, tannoy(s.ctx, s.gain(1.25, o)), true, 0, t * 0.29, 4); choir(s, o, 'u', 'a', 0.9, 1.5, t * 0.9, 1.7, 1); choir(s, s.gain(0.10, s.echo), 'u', 'a', 0.9, 1.5, t * 0.9, 1.5, 1); }
      else { const horn = tannoy(s.ctx, s.gain(1.15, o)); s.burst(horn, 'bandpass', 700, 3600, 0.34, 0.8, 2, { attack: 0.1 }); s.burst(horn, 'bandpass', 3400, 800, 0.30, 0.8, 2, { delay: 0.36, attack: 0.08 }); for (let i = 0; i < 5; i++) s.tone(horn, 'square', [880, 660, 880, 990, 440][i], [880, 660, 880, 990, 440][i], 0.08, 0.3, { delay: 0.68 + i * 0.1, hold: 0.06 }); for (const hz of [97, 145, 194.8]) s.tone(o, 'sawtooth', hz * 0.94, hz, 1.8, 0.20, { delay: t, attack: 0.1, hold: 1.1 }); s.tone(s.gain(0.12, s.echo), 'sawtooth', 194, 193, 1.5, 0.5, { delay: t, attack: 0.1, hold: 0.9 }); }
      break;
    }
    case 'ring': { // a drum roll under the soles, faster and faster
      const o = out(0.9, 12); let at = 0, gap = t * 0.26, i = 0; while (at < t - 0.09) { const v = 0.45 + 0.6 * at / t; s.tone(o, 'sine', (54 + 34 * at / t) * f, 36, 0.13, 1.1 * v, { delay: at }); s.burst(o, 'lowpass', 420 + 500 * at / t, 120, 0.07, 0.9 * v, 0.9, { delay: at }); if (!her) s.burst(o, 'bandpass', 2400, 1700, 0.02, 0.8 * v, 4, { delay: at }); at += gap; gap = Math.max(0.045, gap * 0.76); i++; }
      if (her) s.ticks(o, 8, t * 0.9, 300, 1400, 0.35, 6); else { s.tone(o, 'square', 88, 610, t - 0.05, 0.07, { attack: t * 0.8 }); s.tone(o, 'triangle', 176, 1220, t - 0.05, 0.10, { attack: t * 0.8 }); } break;
    }
    case 'stomp': { const o = out(1, 17); s.tone(o, 'sine', 72, 20, 1.1, 1.7, { hold: 0.05 }); s.burst(o, 'lowpass', 1500, 60, 0.55, 1.7, 0.8, { hold: 0.03 }); s.burst(o, 'bandpass', 480, 170, 0.22, 1.1, 0.9); s.ticks(o, 14, 0.5, 300, 1600, 0.6, 3, 0.03); if (!her) for (const hz of [131, 197, 338]) s.tone(o, 'triangle', hz, hz * 0.98, 0.9, 0.35); break; }
    case 'wave': { // t = when it is under you. Whoever is in the air by then only hears it pass
      const o = out(0.75, 3); s.burst(o, 'lowpass', 160, 900, t + 0.10, 1.1, 0.9, { attack: t }); s.burst(o, 'bandpass', 500, 1700, t + 0.08, 0.40, 1, { attack: t }); s.tone(o, 'sine', 34, 58, t + 0.12, 0.9, { attack: t }); s.ticks(o, 12, 0.22, 500, 2600, 0.7, 4, Math.max(0, t - 0.14)); s.burst(o, 'lowpass', 700, 120, 0.5, 0.4, 0.8, { delay: t + 0.06 }); break; }
    case 'charge': { // one. two. three, and it is not standing there any more
      const o = out(0.95, 12); for (const u of [0, 0.46, 0.76]) { const at = u * t, v = 0.7 + 0.4 * u; s.tone(o, 'sine', 78 * f, 30, 0.22, 1.2 * v, { delay: at }); s.burst(o, 'lowpass', 900, 110, 0.14, 1.2 * v, 0.8, { delay: at }); if (her) choir(s, o, 'o', 'x', 0.8 + u * 0.3, 0.7 + u * 0.3, at + 0.03, 0.15, 0.6); else { s.burst(o, 'bandpass', 2300, 1200, 0.04, 0.9 * v, 3, { delay: at }); s.tone(o, 'triangle', 205 * f, 190, 0.2, 0.4, { delay: at }); } }
      if (her) choir(s, o, 'e', 'a', 1.3, 1.95, t, 1.35, 1.05); else { s.tone(o, 'sawtooth', 34, 150, t + 1.3, 0.24, { attack: t, hold: 0.9 }); s.tone(o, 'triangle', 68, 304, t + 1.3, 0.26, { attack: t, hold: 0.9 }); for (let i = 0; i < 3; i++) s.tone(o, 'square', 392, 518, 0.42, 0.07, { delay: t + i * 0.45, attack: 0.06, hold: 0.25 }); }
      break;
    }
    case 'crash': { // t = how long it does not know where it is
      const o = out(1, 14); s.burst(o, 'lowpass', 2900, 110, 0.36, 1.6, 0.8, { hold: 0.03 }); s.tone(o, 'sine', 98, 27, 0.6, 1.4, { hold: 0.03 }); s.ticks(o, 18, 0.7, 500, her ? 2800 : 6000, 0.8, 5, 0.02); for (const hz of her ? [152, 233, 341] : [171, 302, 611, 1180]) s.tone(o, 'triangle', hz * f, hz * 0.93, her ? 0.2 : 0.6, 0.45);
      if (her) { choir(s, o, 'a', 'u', 1.15, 0.5, 0.15, 0.7, 0.8); for (let i = 0; i < 3; i++) { const at = 0.95 + i * (t - 1) * 0.36; s.burst(o, 'bandpass', 520, 1300, 0.24, 0.34, 2.2, { delay: at, attack: 0.17 }); choir(s, o, 'x', 'm', 0.62, 0.5, at + 0.25, 0.26, 0.34); } }
      else { s.tone(o, 'sawtooth', 210, 27, t * 0.9, 0.22, { delay: 0.1 }); s.tone(o, 'triangle', 422, 52, t * 0.9, 0.24, { delay: 0.1 }); for (let i = 0; i < 4; i++) { const at = 0.6 + r() * (t - 0.8); s.burst(o, 'highpass', 3000, 4600, 0.07, 0.6, 0.8, { delay: at }); s.ticks(o, 4, 0.12, 2600, 6800, 0.6, 7, at); } } break;
    }
    case 'vent': { // three bolts, and it is open. The last half second says that it will not be for much longer
      const o = out(0.85, 13); for (const at of [0, 0.14, 0.28]) { s.burst(o, 'bandpass', 1700, 900, 0.05, 1.2, 2, { delay: at }); s.tone(o, 'sine', 132, 58, 0.14, 1, { delay: at }); s.tone(o, 'triangle', 318 * f, 306, 0.3, 0.3, { delay: at }); }
      s.burst(o, 'highpass', 2600, 1500, t - 0.55, 0.62, 0.6, { delay: 0.34, attack: 0.03, hold: t * 0.55 }); s.burst(o, 'bandpass', 620, 420, t - 0.5, 0.45, 1.2, { delay: 0.34, attack: 0.05, hold: t * 0.55 });
      for (let at = 0.7; at < t - 0.7; at += 0.52) { s.tone(o, 'sine', 66, 40, 0.15, 0.9, { delay: at }); s.burst(o, 'bandpass', 380, 1050, 0.07, 0.6, 6, { delay: at + 0.03, attack: 0.03 }); s.tone(o, 'sine', 58, 36, 0.15, 0.6, { delay: at + 0.17 }); } // that is not a pump
      s.tone(o, 'sawtooth', 380, 940, 0.52, 0.11, { delay: t - 0.62, attack: 0.3 }); s.tone(o, 'triangle', 762, 1890, 0.52, 0.10, { delay: t - 0.62, attack: 0.3 }); s.burst(o, 'lowpass', 1800, 140, 0.18, 1.3, 0.8, { delay: t - 0.06 }); s.tone(o, 'sine', 104, 40, 0.25, 1.1, { delay: t - 0.06 }); break;
    }
    case 'phase': { // it loses something, and what is left is angrier for it
      const o = out(1, 17); s.burst(o, 'lowpass', 1500, 100, 0.3, 1.2); s.ticks(o, 20, 0.6, 500, 2600, 0.9, 6); if (her) { choir(s, o, 'a', 'e', 1.5, 2.3, 0.04, 0.8, 1); choir(s, o, 'i', 'a', 2.2, 1.0, 0.7, 1.1, 0.95); }
      else { for (let i = 0; i < 5; i++) s.tone(o, 'sawtooth', 130 + r() * 700, 90 + r() * 900, 0.13, 0.22, { delay: i * 0.12, hold: 0.09 }); s.tone(o, 'sawtooth', 194, 390, 1.1, 0.28, { delay: 0.6, attack: 0.3, hold: 0.4 }); s.tone(o, 'sawtooth', 197, 401, 1.1, 0.28, { delay: 0.6, attack: 0.3, hold: 0.4 }); s.burst(o, 'highpass', 2200, 1400, 1.0, 0.5, 0.7, { delay: 0.5, attack: 0.05 }); } break;
    }
    case 'maim': { const o = out(0.95, 14); s.burst(o, 'bandpass', 420, 1900, 0.2, 0.9, 4, { attack: 0.05 }); s.burst(o, 'lowpass', 1300, 120, 0.22, 1.1); s.ticks(o, 14, 0.3, 500, 2400, 0.9, 6); if (her) choir(s, o, 'a', 'i', 1.6, 2.5, 0.05, 0.62, 1.1); else { s.tone(o, 'sawtooth', 510, 1450, 0.5, 0.4, { attack: 0.03, hold: 0.2 }); s.tone(o, 'sawtooth', 523, 1390, 0.5, 0.4, { attack: 0.03, hold: 0.2 }); s.ticks(o, 14, 0.7, 2600, 7200, 0.8, 7, 0.1); } break; }
    case 'die': { // four seconds, in step with the body: reel, knees, face down
      const o = out(0.95, 18); if (her) { choir(s, o, 'a', 'a', 1.7, 1.9, 0, 0.95, 1.05); choir(s, o, 'a', 'u', 1.4, 0.42, 0.85, 1.3, 0.8); }
      else { for (let i = 0; i < 9; i++) speak(s, s.gain(0.42, o), WORDS[i], NINE[i], 0.02 + i * 0.045); s.tone(o, 'sawtooth', 101, 24, 2.3, 0.30, { hold: 0.5 }); s.tone(o, 'triangle', 203, 41, 2.3, 0.30, { hold: 0.5 }); s.burst(o, 'highpass', 2500, 700, 2.2, 0.45, 0.7, { hold: 0.4 }); }
      for (const at of her ? [1.05, 1.55] : [0.95, 1.5]) { s.tone(o, 'sine', 76, 28, 0.4, 1.2, { delay: at }); s.burst(o, 'lowpass', 700, 90, 0.3, 1.1, 0.8, { delay: at }); } const down = her ? 2.65 : 2.3; s.tone(o, 'sine', 66, 19, 1.1, 1.7, { delay: down, hold: 0.04 }); s.burst(o, 'lowpass', 1500, 70, 0.7, 1.6, 0.8, { delay: down, hold: 0.03 }); s.ticks(o, 20, 1.1, 300, her ? 2200 : 5600, 0.7, 4, down);
      // Once, at the very end, the right way round. The other one gets to the end of its count.
      if (her) chime(s, tannoy(s.ctx, s.gain(0.55, o)), false, 3.7, 0.5); else speak(s, tannoy(s.ctx, s.gain(0.8, o)), 'nine.', { ...NINE[0], rate: 0.6 }, 3.9); break;
    }
    case 'foot': { // you feel it before you know that you heard it
      const g = out(0.85, 20), o = s.gain(0.55, g); s.tone(g, 'sine', 49 * f, 22, 0.55, 1.1, { hold: 0.02 }); s.burst(g, 'lowpass', 210, 50, 0.32, 0.9); s.ticks(o, 3, 0.2, 260, 900, 0.4, 2, 0.04);
      if (her) { s.burst(o, 'bandpass', 640, 300, 0.09, 0.6, 1.6, { delay: 0.01 }); s.tone(o, 'sawtooth', (76 + r() * 30) * f, 118, 0.4, 0.05 + 0.05 * k, { delay: 0.16, attack: 0.15 }); s.burst(o, 'bandpass', 500, 1300, 0.08, 0.3, 6, { delay: 0.2, attack: 0.03 }); } else { s.tone(o, 'triangle', 214 * f, 203, 0.35, 0.4); s.burst(o, 'bandpass', 1500, 800, 0.05, 0.6, 2.4); s.burst(o, 'highpass', 2800, 1900, 0.28, 0.20 + 0.25 * k, 0.8, { delay: 0.16, attack: 0.05 }); if (r() < k) s.ticks(o, 5, 0.15, 2800, 6400, 0.7, 8, 0.2); } break;
    }
    case 'count': { const n = Math.min(8, Math.floor(k * 9)), o = tannoy(s.ctx, out(0.32, 8)); for (let i = 0; i < 3; i++) speak(s, s.gain(0.8, o), WORDS[n], NINE[(n * 4 + i * 5) % 9], i * (0.09 + r() * 0.14)); break; } // nine voices, never all at once, never quite together
  }
}

/** Her, between two blows. A handful of cords that share one throat; the more of her is gone, the more of it is open. */
export class ThroatVoice {
  private cords: { o: OscillatorNode; hz: number }[] = []; private form: BiquadFilterNode[]; private g: Dial; private wet: Dial; private cut: Dial; private hum: OscillatorNode; private humG: GainNode; private src: (OscillatorNode | AudioBufferSourceNode)[] = []; private moveT = 0; private note = -1; private noteT = 0; private vowels = Object.keys(VOWELS) as Vowel[];
  constructor(private ctx: BaseAudioContext, out: AudioNode) {
    const gain = (to: AudioNode | AudioParam, v = 0) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to as AudioNode); return g; }, osc = (t: OscillatorType, hz: number, to: AudioNode | AudioParam) => { const o = ctx.createOscillator(); o.type = t; o.frequency.value = hz; o.connect(to as AudioNode); o.start(); this.src.push(o); return o; };
    const skin = filter(ctx, 'lowpass', 500, 0.6), all = gain(skin), into = gain(all, 0.2), drive = shaper(ctx, 0.2), wet = gain(skin), flap = gain(wet, 0.5); skin.connect(out); drive.connect(filter(ctx, 'highpass', 35, 0.6)).connect(all); into.disconnect();
    this.form = VOWELS.o.map((hz, i) => { const f = filter(ctx, 'bandpass', hz * 0.8, [3, 5, 6][i]); into.connect(f).connect(gain(drive, [1.4, 1, 0.5][i])); return f; }); for (const hz of HER) this.cords.push({ o: osc('sawtooth', hz * 0.6, into), hz: hz * 0.6 });
    const b = bed(ctx, 0.7); this.src.push(b); b.connect(filter(ctx, 'bandpass', 560, 3)).connect(flap); osc('sine', 5.3, gain(flap.gain, 0.35)); osc('sine', 1.7, gain(flap.gain, 0.3)); // it never quite dries
    this.humG = gain(out); const lips = filter(ctx, 'lowpass', 430, 1.2), nose = filter(ctx, 'peaking', 250, 2, 8); lips.connect(nose).connect(this.humG); this.hum = osc('triangle', 196, lips); osc('sine', 5.1, gain(this.hum.frequency, 2.2)); const second = osc('sawtooth', 98, gain(lips, 0.16)); this.cords.push({ o: second, hz: 98 });
    this.g = new Dial(ctx, all.gain, 0.5, 0.006); this.wet = new Dial(ctx, wet.gain, 0.5, 0.006); this.cut = new Dial(ctx, skin.frequency, 0.6, 30);
  }
  /** Every frame. loud 0..1, open 0..1 = how much of the throat lies bare, sing = nobody has hurt her for a while. */
  step(dt: number, loud: number, open: number, sing: boolean): void {
    const t = this.ctx.currentTime; this.g.to(loud * (0.30 + 0.16 * open) * (sing ? 0.25 : 1)); this.wet.to(loud * (0.30 + 0.55 * open)); this.cut.to(460 + 3300 * open * open + 300 * open);
    if ((this.moveT -= dt) <= 0) { this.moveT = 0.18 + r() * 0.9; const v = VOWELS[this.vowels[Math.floor(r() * this.vowels.length)]]; for (let i = 0; i < 3; i++) this.form[i].frequency.setTargetAtTime(v[i] * 0.8, t, 0.09); const c = this.cords[Math.floor(r() * 5)]; c.o.frequency.setTargetAtTime(c.hz * (0.84 + r() * 0.4), t, 0.14); }
    if (!sing) { if (this.note >= 0) { this.note = -1; this.humG.gain.cancelScheduledValues(t); this.humG.gain.setTargetAtTime(0, t, 0.02); } return; } // in the middle of a note
    if (this.note < 0) { this.note = 0; this.noteT = 1.2; } if ((this.noteT -= dt) > 0) return; const [semi, len] = LULLABY[this.note++ % LULLABY.length], hz = 174.6 * 2 ** (semi / 12) * (0.988 + r() * 0.02), sec = len * BEAT; this.noteT = sec;
    if (semi > -90) { this.hum.frequency.setTargetAtTime(hz, t, 0.05); this.cords[5].o.frequency.setTargetAtTime(hz / 2, t, 0.09); this.humG.gain.setTargetAtTime(0.085 * loud, t, 0.09); } this.humG.gain.setTargetAtTime(semi > -90 ? 0.03 * loud : 0, t + (semi > -90 ? sec * 0.72 : 0), 0.12);
  }
  stop() { for (const s of this.src) { try { s.stop(); } catch { /* it already has */ } } }
}
/** Eleven bars nobody else ever wrote down: semitones above F and beats; -99 = she breathes. */
const LULLABY: readonly (readonly [number, number])[] = [[0, 2], [3, 1], [7, 2], [5, 1], [3, 2], [2, 1], [3, 3], [-99, 1], [0, 2], [3, 1], [8, 2], [7, 1], [5, 1], [3, 1], [2, 1], [0, 3], [-99, 2], [-2, 2], [2, 1], [5, 2], [3, 1], [-1, 3], [0, 4], [-99, 5]], BEAT = 0.58;

/** The other one: a motor that has grown a pulse. Each arm that is gone leaves a leak and a bearing that knocks. */
export class RigVoice {
  private src: (OscillatorNode | AudioBufferSourceNode)[] = []; private d: Record<'motor' | 'grind' | 'steam' | 'heart' | 'pa' | 'pb' | 'turn' | 'cut', Dial>;
  constructor(ctx: BaseAudioContext, out: AudioNode) {
    const gain = (to: AudioNode | AudioParam, v = 0) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to as AudioNode); return g; }, osc = (t: OscillatorType, hz: number, to: AudioNode | AudioParam) => { const o = ctx.createOscillator(); o.type = t; o.frequency.value = hz; o.connect(to as AudioNode); o.start(); this.src.push(o); return o; }, air = (rate: number, to: AudioNode) => { const b = bed(ctx, rate); this.src.push(b); b.connect(to); };
    const motor = gain(out), low = filter(ctx, 'lowpass', 300, 1.4), grind = gain(out), chop = gain(grind, 0.3), steam = gain(out), heart = gain(out), beat = gain(heart, 0), bite = filter(ctx, 'bandpass', 1150, 2.2), hiss = filter(ctx, 'highpass', 3000, 0.6), flesh = filter(ctx, 'lowpass', 150, 1.5); low.connect(shaper(ctx, 0.3)).connect(filter(ctx, 'highpass', 30, 0.7)).connect(motor); bite.connect(chop); hiss.connect(steam); flesh.connect(beat);
    const a = osc('sawtooth', 41, gain(low, 0.5)), b = osc('sawtooth', 41.7, gain(low, 0.5)); air(0.9, bite); air(1.2, hiss); air(0.4, flesh); const turn = osc('sawtooth', 7, gain(chop.gain, 0.3)); osc('sine', 46, gain(beat, 0.8)); const pulse = shaper(ctx, 1), pg = gain(beat.gain, 0.5); osc('sine', 1.15, pulse); pulse.connect(pg); osc('sine', 2.3, gain(beat.gain, 0.3));
    const D = (p: AudioParam, tau: number, step: number) => new Dial(ctx, p, tau, step); this.d = { motor: D(motor.gain, 0.4, 0.006), grind: D(grind.gain, 0.4, 0.004), steam: D(steam.gain, 0.3, 0.003), heart: D(heart.gain, 0.4, 0.006), pa: D(a.frequency, 0.3, 0.3), pb: D(b.frequency, 0.35, 0.3), turn: D(turn.frequency, 0.4, 0.1), cut: D(low.frequency, 0.4, 10) };
  }
  /** Every frame. loud 0..1, open 0..1 = how much of it is gone, work 0..1 = how fast it goes. */
  step(loud: number, open: number, work: number): void { const d = this.d; d.motor.to(loud * (0.12 + 0.07 * work)); d.grind.to(loud * (0.05 + 0.13 * open)); d.steam.to(loud * (0.012 + 0.05 * open)); d.heart.to(loud * (0.05 + 0.26 * open)); d.pa.to(38 + 22 * work); d.pb.to((38 + 22 * work) * (1.016 + 0.05 * open)); d.turn.to(5.5 + 7 * work - 2 * open); d.cut.to(240 + 240 * work + 260 * open); }
  stop() { for (const s of this.src) { try { s.stop(); } catch { /* it already has */ } } }
}

/** Where the two of the story wait: middle of the ground, and from how far away they get up. boss.rs, maps/{pinefall,site09}.rs. */
const LAIR: Record<string, readonly [number, number, number]> = { story1: [-98, -98, 41], story2: [104, -110, 24] };
const NIGHT = design.survival.night_sec, NIGHTS = design.survival.max_nights, EVERY = design.survival.boss_every, DRAIN = 20, PACE = 5.2;
/** Seconds before it shows itself: the insects, the pressure, and nothing at all. How long nothing may last if it is late, and how far from it all this is felt. */
const WRONG = 13, PRESS = 8.5, NOTHING = 4, LONGEST = 7.5, FELT = 110;
/** Seconds without a wound until she sings, metres from which anybody hears it, a stride by foot and at a run. */
const FORGET = 15, NEAR = 48, STRIDE = 1.9, RUN = 2.7;
const SPEED = 10, REACH = 17, STILL = 0.35;
interface Tell { g: GainNode; until: number; due: number; pan: Spot[] }
interface Beast { id: number; kind: BossKind; x: number; y: number; z: number; mv: string; tell: Tell | null; told: number; due: number; stride: number; quiet: number; arms: number; hurt: number; seen: number; dead: boolean; spot: Spot; g: GainNode; out: Dial; her: ThroatVoice | null; rig: RigVoice | null; n: number; countT: number }
const ARMS = 0b1110;

export class BossSfx {
  /** For scripts/verify: the same sound on an OfflineAudioContext. */
  static readonly bench = { bossRecipe, BOSS_SOUNDS, ThroatVoice, RigVoice };
  /** A foot came down. k 0..1: how much of it reaches you. For FpsController.jolt. */
  onFoot: ((k: number) => void) | null = null;
  private beasts: Beast[] = []; private frame = 0; private ear = { x: 0, y: 0, z: 0 }; private ends: { at: number; n: AudioNode[] }[] = [];
  private omen = 0; private void = 0; private spent = false; private came = false; private stage = ''; private press = 0; private rising: { e: Extract<GameEvent, { kind: 'boss' }>; at: number }[] = []; private hum: { g: Dial; src: OscillatorNode[] };
  constructor(private sfx: Sfx, private zones: ZoneSfx, private dread: Dread) {
    // The pressure: too low to be a note. Not under the beds, or it would leave with them.
    const c = sfx.ctx, g = c.createGain(), low = filter(c, 'lowpass', 90, 0.7), src = [31, 32.3].map(hz => { const o = c.createOscillator(); o.frequency.value = hz; o.connect(low); o.start(); return o; }); g.gain.value = 0; low.connect(g).connect(sfx.listener.getInput()); this.hum = { g: new Dial(c, g.gain, 1.6, 0.004), src };
  }
  /** 0..1: how wrong the woods are, and whether they have stopped altogether. For the checks. */
  get wrong(): number { return this.omen; } get nothing(): boolean { return this.void > 0; }
  get playing(): number { return this.ends.length; }

  /** With every WorldInit. */
  build(_w: WorldInit): void { this.clear(); }

  // The event is there a tenth of a second before the body: only the body says which of the two it is, so `rise` waits for it.
  /** `boss`, and what happens to one: `enemy_hit`, `enemy_sever`, `enemy_died`. Everything else is ignored. */
  event(e: GameEvent): void {
    if (e.kind === 'boss') this.told(e);
    else if (e.kind === 'enemy_hit') { const b = this.of(e.id); if (b) b.quiet = 0; }
    else if (e.kind === 'enemy_sever') { const b = this.of(e.id); if (b) { this.hush(b, 0.02); b.quiet = 0; b.mv = ''; this.sfx.lead(this.sfx.ctx.currentTime, 1.2); this.play(b, 'maim', this.at(b), 1.4); } }
    else if (e.kind === 'enemy_died' && isBoss(e.enemy)) { const b = this.of(e.id); if (!b || b.dead) return; this.hush(b, 0.02); b.dead = true; b.out.to(0, 0.05); this.sfx.lead(this.sfx.ctx.currentTime, 5); this.play(b, 'die', this.at(b), 7); }
  }
  private told(e: Extract<GameEvent, { kind: 'boss' }>) {
    const b = this.of(e.id), now = this.sfx.ctx.currentTime; if (!b) { if (e.what === 'rise') { this.rising.push({ e, at: now }); this.over(); } return; } if (b.dead) return; const at: Vec3 = [e.p[0], e.p[1] + 0.5, e.p[2]]; b.told = 0;
    switch (e.what) {
      case 'rise': this.over(); this.sfx.lead(now, e.t + 1.5); b.mv = 'rise'; this.tell(b, 'rise', e.t, e.t + 1.8); break;
      case 'slam': case 'call': case 'charge': case 'vent': b.mv = e.what; this.tell(b, e.what, e.t, e.t + (e.what === 'slam' ? 0.1 : e.what === 'vent' ? 0.4 : 1.9)); break;
      // One throw at several people is one sound at the hand, and one for each of them where it comes down.
      case 'throw': if (b.mv !== 'throw' || !b.tell || b.tell.due < now + e.t - 0.2) { b.mv = 'throw'; this.tell(b, 'throw', e.t, 1.2); } this.also(b, 'fall', at, e.t); break;
      case 'ring': { b.mv = 'ring'; this.tell(b, 'ring', e.t, e.t + 0.1); const d = Math.hypot(e.p[0] - this.ear.x, e.p[2] - this.ear.z); this.also(b, 'stomp', at, 0.5, e.t); if (d < REACH + 1.5) { const u = Math.max(0.08, d / SPEED), k = Math.min(1, 2 / Math.max(0.1, d)); this.also(b, 'wave', [this.ear.x + (e.p[0] - this.ear.x) * k, this.ear.y - 1.4, this.ear.z + (e.p[2] - this.ear.z) * k], u, e.t); } break; }
      case 'land': if (b.mv === 'slam') this.hush(b, 0.02); this.sfx.lead(now, 0.7); this.play(b, 'land', at, 1.3, 0, b.mv === 'slam' ? 1 : 0); break;
      case 'crash': this.hush(b, 0.02); b.mv = 'crash'; this.sfx.lead(now, 1); this.tell(b, 'crash', e.t, e.t + 0.3); break;
      case 'phase': this.sfx.lead(now, 1.8); this.play(b, 'phase', this.at(b), 2.2); break;
    }
  }

  /** Every frame of a match, after `Gear.update` and before `ZoneSfx.update`. ear = the camera. */
  update(s: Snapshot, poses: readonly MonsterPose[], ear: { x: number; y: number; z: number }, dt: number): void {
    this.ear.x = ear.x; this.ear.y = ear.y; this.ear.z = ear.z; this.frame++; const on = this.sfx.running, now = this.sfx.ctx.currentTime;
    for (let i = this.ends.length - 1; i >= 0; i--) if (this.ends[i].at <= now) { for (const n of this.ends[i].n) n.disconnect(); this.ends.splice(i, 1); }
    for (let i = 0; i < poses.length; i++) { const p = poses[i]; if (!isBoss(p.kind)) { if (p.kind === 'brute' && this.omen > 0 && s.mode === 'survival') this.over(); continue; } let b = this.of(p.id); if (!b) { if (p.state === 'dead') continue; b = this.wake(p.id, p.kind, [p.x, p.y, p.z]); this.over(); for (let k = this.rising.length - 1; k >= 0; k--) { const h = this.rising[k]; if (h.e.id === p.id) { this.rising.splice(k, 1); if (now - h.at < 1) this.told(h.e); } } } if (b.kind !== p.kind) { this.mute(b); this.voice(b, p.kind); } this.live(b, p, dt, on, now); }
    for (let i = this.beasts.length - 1; i >= 0; i--) { const b = this.beasts[i]; if (b.seen < this.frame - 60) { this.mute(b); this.beasts.splice(i, 1); } }
    this.wait(s, dt, on);
  }
  private live(b: Beast, p: MonsterPose, dt: number, on: boolean, now: number) {
    b.seen = this.frame; b.x = p.x; b.y = p.y; b.z = p.z; b.spot.move(p.x, p.y + 2.6, p.z); if (b.dead || p.state === 'dead') { b.out.to(0, 0.05); return; }
    const d = Math.hypot(p.x - this.ear.x, p.z - this.ear.z), mv = p.phase >= 16 ? p.phase & 15 : 0, lost = p.limbs & ARMS, arms = b.kind === 'matriarch' ? 2 : 3; let gone = 0; for (let m = lost; m; m &= m - 1) gone++; b.arms = gone / arms; b.hurt = 1 - p.hp; b.quiet += dt; b.told += dt; if (b.tell && now > b.tell.until) b.tell = null;
    // Broken off: it staggers, and what it had begun to say stops with it. The pose is a tenth of a second behind the event.
    if (b.tell && b.told > STILL && mv === 0 && now < b.tell.due - 0.15 && b.mv !== 'crash') { this.hush(b, 0.05); b.mv = ''; }
    const step = p.speed > 7 ? RUN : STRIDE; b.stride += p.speed * dt; if (b.stride > step) { b.stride = 0; if (on && d < 70) { this.play(b, 'foot', [p.x, p.y + 0.2, p.z], 0.8, 0, b.hurt); this.onFoot?.(Math.max(0, 1 - d / 26) ** 2 * (p.speed > 7 ? 1 : 0.6)); } }
    const busy = b.tell !== null || p.state === 'attack', near = d < NEAR ? 1 : 0, loud = near * (busy ? 0.35 : 1) * (1 - 0.95 * this.dread.hush), open = Math.min(1, 0.75 * b.arms + 0.25 * b.hurt); b.out.to(1);
    b.her?.step(dt, loud, open, near > 0 && !busy && b.quiet > FORGET && p.state !== 'stagger' && this.dread.hush < 0.1); b.rig?.step(loud, open, Math.min(1, p.speed / 6 + (busy ? 0.5 : 0)));
    if (b.rig && !busy && near && this.dread.hush < 0.1 && (b.countT -= dt) <= 0) { b.countT = 2.1 + r() * 1.6; this.play(b, 'count', this.at(b), 1.6, 0, (b.n % 8 + 0.5) / 9); if (++b.n % 8 === 0) b.countT = 7 + r() * 6; } // eight, and then it waits for somebody
  }

  /** Something is on its way, and everything that lives here has known it for a while. */
  private wait(s: Snapshot, dt: number, on: boolean) {
    const m = s.match; if (m.stage !== this.stage) { if (this.stage) this.spent = this.came = false; this.stage = m.stage; } let eta = Infinity; const lair = m.stage === 'escape' ? LAIR[s.mode] : undefined;
    if (!this.came && this.beasts.length === 0) {
      if (lair && s.mode !== 'survival') {
        if (Math.hypot(lair[0] - this.ear.x, lair[1] - this.ear.z) < lair[2] + FELT) { let d = Infinity; for (const p of s.players) if (p.connected && !p.dead && !p.downed) d = Math.min(d, Math.hypot(p.p[0] - lair[0], p.p[2] - lair[1]) - lair[2]); eta = Math.max(0, d) / PACE; if (m.stage === 'escape' && s.mode === 'story1') eta = Math.max(eta, (s.env.water - WATER_LOW) / (WATER_HIGH - WATER_LOW) * DRAIN); }
      } else if (s.mode === 'survival' && m.stage === 'night' && m.night % EVERY === 0) { const all = NIGHT[0] + (NIGHT[1] - NIGHT[0]) * Math.min(1, (m.night - 1) / (NIGHTS - 1)); eta = m.timer - all / 2; if (eta < -4) eta = Infinity; }
    }
    if (eta > WRONG + 2) this.spent = false; // they turned back: it can come again
    const want = eta < WRONG ? eta < PRESS ? 1 : 0.6 : 0; this.omen += (want - this.omen) * (1 - Math.exp(-dt / (want > this.omen ? 1.4 : 0.5))); if (this.omen < 0.004) this.omen = 0;
    this.sfx.omen = Math.min(1, this.omen * 1.7); const press = eta < PRESS && !this.spent ? 1 : 0;
    if (eta < NOTHING && !this.spent) { if (!this.void) { this.void = LONGEST; if (this.dread.hush < 0.5) this.dread.silence(LONGEST); } }
    if (this.void > 0 && (this.void -= dt) <= 0) { this.void = 0; this.spent = true; }
    // The pressure builds, and in the last seconds even that is gone.
    this.hum.g.to(on && press && !this.void ? 0.20 : 0, this.void ? 0.35 : 1.6); const p = press ? this.void ? 0.16 : 0.30 : 0; this.press += (p - this.press) * (1 - Math.exp(-dt / 1.3)); this.zones.press = this.press < 0.01 ? 0 : this.press;
  }
  /** It is here. Whatever comes back now comes back round it. */
  private over() { this.came = true; if (this.void > 0) this.dread.silence(0); this.void = 0; this.omen = this.press = 0; this.sfx.omen = 0; this.zones.press = 0; this.hum.g.to(0, 0.05); }

  private of(id: number): Beast | undefined { for (let i = 0; i < this.beasts.length; i++) if (this.beasts[i].id === id) return this.beasts[i]; return undefined; }
  private at(b: Beast): Vec3 { return [b.x, b.y + 2.4, b.z]; }
  private wake(id: number, kind: BossKind, p: Vec3): Beast {
    const c = this.sfx.ctx, spot = new Spot(c, this.sfx.listener.getInput(), 6, 1.2, 140), g = c.createGain(); g.gain.value = 0; g.connect(spot.panner); spot.move(p[0], p[1] + 2.6, p[2]);
    const b: Beast = { id, kind, x: p[0], y: p[1], z: p[2], mv: '', tell: null, told: 9, due: 0, stride: 0, quiet: 0, arms: 0, hurt: 0, seen: this.frame, dead: false, spot, g, out: new Dial(c, g.gain, 0.4, 0.01), her: null, rig: null, n: 0, countT: 5 }; this.voice(b, kind); this.beasts.push(b); return b;
  }
  private voice(b: Beast, kind: BossKind) { b.kind = kind; b.her?.stop(); b.rig?.stop(); b.her = kind === 'matriarch' ? new ThroatVoice(this.sfx.ctx, b.g) : null; b.rig = kind === 'abomination' ? new RigVoice(this.sfx.ctx, b.g) : null; }
  private mute(b: Beast) { this.hush(b, 0.05); b.out.to(0, 0.03); const { her, rig, g, spot } = b; setTimeout(() => { her?.stop(); rig?.stop(); if (this.of(b.id) !== b) { g.disconnect(); spot.panner.disconnect(); } }, 200); }

  /** What it says before a blow. Only one at a time: the next one ends the last. */
  private tell(b: Beast, kind: BossSound, t: number, sec: number) { if (b.tell && b.mv !== 'rise') this.hush(b, 0.03); const c = this.sfx.ctx, g = c.createGain(); g.connect(this.sfx.listener.getInput()); b.tell = { g, until: c.currentTime + sec, due: c.currentTime + t, pan: [] }; this.also(b, kind, this.at(b), t); this.ends.push({ at: c.currentTime + sec + 2.4, n: [g] }); }
  /** Belongs to the blow that is being announced, and is broken off with it. */
  private also(b: Beast, kind: BossSound, p: Vec3, t: number, late = 0) { this.play(b, kind, p, t + late + 1.6, late, 0.3, t, b.tell?.g); if (b.tell) b.tell.until = Math.max(b.tell.until, this.sfx.ctx.currentTime + late + t + 0.6); }
  private hush(b: Beast, sec: number) { const l = b.tell; if (!l) return; b.tell = null; const t = this.sfx.ctx.currentTime; l.g.gain.setValueAtTime(1, t); l.g.gain.linearRampToValueAtTime(0, t + sec); }
  private play(b: Beast, kind: BossSound, p: Vec3, sec: number, late = 0, k = 0.3, t = 1, to: AudioNode = this.sfx.listener.getInput()) {
    if (!this.sfx.running) return; const c = this.sfx.ctx, used: AudioNode[] = [], s = this.sfx.synth, go = () => bossRecipe(s, b.kind, kind, (vol, ref) => { const spot = new Spot(c, to, ref, kind === 'foot' ? 0.85 : 1.05, 260), g = s.gain(vol, spot.panner); spot.move(p[0], p[1], p[2]); used.push(g, spot.panner); return g; }, t, k);
    // A sound that starts later is built later, unless what it belongs to has been broken off by then.
    if (late > 0.05) { const was = b.tell; setTimeout(() => { if (this.of(b.id) === b && !b.dead && b.tell === was && this.sfx.running) go(); }, late * 1000); } else go(); this.ends.push({ at: c.currentTime + sec + 1.5, n: used });
  }
  /** Leaving the match, or a new one. */
  clear(): void { for (const b of this.beasts) this.mute(b); this.beasts.length = this.rising.length = 0; this.over(); this.came = this.spent = false; this.stage = ''; }
}
