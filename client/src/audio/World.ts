// The buildings, heard: wood, glass and metal that is hit and gives way, a body lifted and set down, switches, fuses, paper
// and a radio nobody turned off. The one that matters is something outside beating on your door.
// In Camp Endless also what the squad hammers together, what takes it apart again, and the two hours the light changes.
import type * as THREE from 'three';
import type { BreakableInit, BuildKind, GameEvent, IndoorInit, InteractInit, InteractKind } from '../../../shared/protocol';
import type { Sfx } from './Sfx';
import { Spot, type Synth } from './Synth';

export type WorldSound = 'wood_hit' | 'pound' | 'wood_break' | 'glass_hit' | 'glass_break' | 'metal_hit' | 'metal_break' | 'hoist' | 'set_down' | 'switch' | 'fuse' | 'fuse_in' | 'paper' | 'radio' | 'creak' | 'shut' | 'locked'
  | 'hammer' | 'plank_hit' | 'sheet_hit' | 'bite' | 'takedown' | 'collapse_break' | 'tower_break' | 'howl' | 'birds';
export const WORLD_SOUNDS: readonly WorldSound[] = ['wood_hit', 'pound', 'wood_break', 'glass_hit', 'glass_break', 'metal_hit', 'metal_break', 'hoist', 'set_down', 'switch', 'fuse', 'fuse_in', 'paper', 'radio', 'creak', 'shut', 'locked', 'hammer', 'plank_hit', 'sheet_hit', 'bite', 'takedown', 'collapse_break', 'tower_break', 'howl', 'birds'];

/** One sound, built from layers. worn 0..1 = how much the thing has taken already; howl: 0 the call, 1 the answer; birds: which bird. room = you stand inside with it. */
export function worldRecipe(s: Synth, kind: WorldSound, out: (vol: number, ref: number) => AudioNode, worn = 0, room = false) {
  const r = Math.random, f = 0.93 + r() * 0.14;
  switch (kind) {
    case 'wood_hit': { // a bullet or the pipe: a dry crack and a few splinters
      const o = out(1, 6); s.burst(o, 'bandpass', 1500 * f, 420, 0.09, 1.25, 0.9, { hold: 0.008 }); s.tone(o, 'triangle', 265 * f, 170, 0.15, 0.75); s.tone(o, 'triangle', 540 * f, 430, 0.07, 0.4); s.tone(o, 'sine', 122 * f, 82, 0.18, 0.7); s.ticks(o, 4 + Math.round(worn * 5), 0.12, 1300, 3800, 0.5, 6, 0.015); break;
    }
    case 'pound': { // a shoulder against the door: the leaf booms, the latch jumps, and then something drags down the outside
      const o = out(0.95, 7), v = 0.85 + 0.3 * worn;
      s.burst(o, 'lowpass', 900 * f, 95, 0.13, 1.1 * v, 0.8); s.tone(o, 'sine', 104 * f, 41, 0.34, 0.95 * v, { hold: 0.015 });
      s.burst(o, 'bandpass', 820 * f, 390, 0.17, 1.15 * v, 0.9, { hold: 0.01 }); s.burst(o, 'bandpass', 2300 * f, 1100, 0.05, 0.55 * v, 0.9); // what a small speaker can play of it
      for (const [hz, vol, sec] of [[131, 0.45, 0.3], [212, 0.42, 0.24], [347, 0.36, 0.18], [563, 0.24, 0.12]]) s.tone(o, 'triangle', hz * f, hz * f * 0.93, sec, vol * v);
      for (let i = 0; i < 3; i++) { const at = 0.035 + i * (0.045 + r() * 0.02); s.burst(o, 'bandpass', 3100 * f, 2300, 0.022, 0.42 / (i + 1), 8, { delay: at }); s.tone(o, 'square', 640 * f, 590, 0.02, 0.07 / (i + 1), { delay: at }); }
      if (room) { s.burst(o, 'lowpass', 340, 90, 0.42, 0.42, 1.4, { delay: 0.022, attack: 0.012 }); s.tone(o, 'sine', 62, 47, 0.55, 0.5, { delay: 0.02, attack: 0.02 }); } // the whole cabin takes it
      if (worn > 0.3) { s.ticks(o, 3 + Math.round(worn * 7), 0.16, 900, 3000, 0.75 * worn, 7, 0.03); s.tone(o, 'sawtooth', 290 * f, 190, 0.24, 0.05 * worn, { delay: 0.1, attack: 0.06 }); }
      if (r() < 0.55) { const t = 0.24 + r() * 0.1, len = 0.28 + r() * 0.2; for (const w of [1, 1.31]) s.burst(o, 'bandpass', 1250 * w * f, 720 * w, len, 0.2, 9, { delay: t, attack: 0.07 }); s.ticks(o, 8, len, 1000, 2400, 0.22, 9, t); }
      break;
    }
    case 'wood_break': { // it gives: one long tearing crack, then planks
      const o = out(1, 11); s.burst(o, 'lowpass', 2600, 130, 0.34, 1.25, 0.8, { hold: 0.03 }); s.tone(o, 'sine', 124 * f, 33, 0.42, 1.2, { hold: 0.02 }); s.burst(o, 'bandpass', 2400 * f, 620, 0.3, 1.3, 1.1, { hold: 0.02 });
      s.ticks(o, 22, 0.42, 700, 3600, 0.9, 5, 0.01);
      for (const [at, hz] of [[0.3, 172], [0.44, 233], [0.55, 148], [0.78, 205]]) { const d = at + r() * 0.05; s.tone(o, 'triangle', hz * f, hz * 0.8, 0.1, 0.42, { delay: d }); s.burst(o, 'bandpass', 760 * f, 360, 0.06, 0.4, 1.4, { delay: d }); }
      if (room) s.burst(o, 'lowpass', 420, 80, 0.7, 0.5, 1.1, { delay: 0.03, attack: 0.02 }); break;
    }
    case 'glass_hit': { const o = out(0.8, 6); s.burst(o, 'highpass', 4600, 3300, 0.05, 0.9); s.tone(o, 'sine', 1320 * f, 1290 * f, 0.18, 0.45); s.tone(o, 'sine', 2870 * f, 2830 * f, 0.13, 0.3); s.ticks(o, 6, 0.2, 3600, 7200, 0.45, 10, 0.02); break; }
    case 'glass_break': { // the pane goes, and then every piece finds the floor
      const o = out(0.8, 9); s.burst(o, 'highpass', 3900, 2400, 0.09, 1, 0.7, { hold: 0.012 }); s.burst(o, 'bandpass', 2600, 1300, 0.24, 0.55, 1.4); s.tone(o, 'sine', 190, 90, 0.08, 0.4);
      for (let i = 0; i < 20; i++) { const hz = 2100 + r() * 5200, late = r() * r(); s.tone(o, 'sine', hz, hz * 0.985, 0.05 + r() * 0.17, 0.1 + 0.1 * (1 - late), { delay: 0.02 + late * 0.75 }); }
      s.ticks(o, 14, 0.7, 3000, 8000, 0.4, 9, 0.1); break;
    }
    case 'metal_hit': { const o = out(0.7, 7); for (const [hz, vol, sec] of [[416, 0.5, 0.3], [973, 0.34, 0.24], [1711, 0.2, 0.16]]) s.tone(o, 'sine', hz * f, hz * f * 0.98, sec, vol); s.burst(o, 'bandpass', 2700, 1500, 0.04, 0.8, 1.2); break; }
    case 'metal_break': { // a lamp or a fuse box: a crunch, a short, and the hum dies
      const o = out(0.8, 9); s.burst(o, 'lowpass', 2200, 210, 0.16, 1); for (const hz of [287, 611, 1190]) s.tone(o, 'triangle', hz * f, hz * 0.8, 0.28, 0.3); s.ticks(o, 9, 0.35, 2400, 6800, 0.7, 4, 0.02);
      s.tone(o, 'sawtooth', 122, 119, 0.5, 0.3, { delay: 0.03, hold: 0.06 }); s.tone(o, 'triangle', 236, 60, 0.7, 0.2, { delay: 0.1 }); for (const at of [0.38, 0.52]) s.burst(o, 'bandpass', 640 * f, 330, 0.07, 0.45, 2, { delay: at }); break;
    }
    case 'hoist': { // straps, cloth, a boot finding its place, and the breath it costs
      const o = out(0.5, 4); s.burst(o, 'bandpass', 620, 1500, 0.3, 0.5, 0.8, { attack: 0.1 }); s.burst(o, 'bandpass', 1900, 900, 0.16, 0.34, 1.1, { delay: 0.22, attack: 0.03 }); s.tone(o, 'sine', 108, 56, 0.16, 1, { delay: 0.33 }); s.burst(o, 'lowpass', 520, 140, 0.13, 0.9, 0.8, { delay: 0.33 });
      s.ticks(o, 3, 0.1, 2300, 3700, 0.35, 9, 0.36); s.burst(o, 'bandpass', 520, 390, 0.3, 0.3, 2.6, { delay: 0.42, attack: 0.05 }); break;
    }
    case 'set_down': { const o = out(0.5, 4); s.burst(o, 'bandpass', 1300, 520, 0.24, 0.4, 0.8, { attack: 0.06 }); s.tone(o, 'sine', 96, 46, 0.2, 1, { delay: 0.17 }); s.burst(o, 'lowpass', 460, 110, 0.18, 1, 0.8, { delay: 0.17 }); s.ticks(o, 4, 0.12, 700, 2400, 0.35, 3, 0.2); break; }
    case 'creak': { const o = out(0.5, 5); s.tone(o, 'triangle', 292 * f, 415 * f, 0.34, 0.16, { attack: 0.05 }); s.tone(o, 'triangle', 188 * f, 246 * f, 0.3, 0.14, { delay: 0.06, attack: 0.05 }); s.burst(o, 'bandpass', 1500 * f, 2300, 0.26, 0.2, 5, { attack: 0.08 }); s.burst(o, 'bandpass', 2100, 1500, 0.02, 0.7, 3); break; }
    case 'shut': { const o = out(0.7, 6); s.burst(o, 'lowpass', 620, 130, 0.12, 1); s.tone(o, 'sine', 118, 58, 0.14, 0.9); s.burst(o, 'bandpass', 2400 * f, 1700, 0.02, 0.8, 3, { delay: 0.05 }); break; }
    case 'locked': { // the handle goes down twice. Somebody has turned the key, and nobody was there
      const o = out(0.7, 5); for (const [at, v] of [[0, 1], [0.21, 0.8]]) { s.burst(o, 'bandpass', 1650 * f, 1250, 0.03, v, 3, { delay: at }); s.tone(o, 'sine', 148, 92, 0.06, 0.6 * v, { delay: at + 0.03 }); s.burst(o, 'bandpass', 2700 * f, 2100, 0.018, 0.7 * v, 6, { delay: at + 0.045 }); s.tone(o, 'triangle', 236 * f, 214, 0.07, 0.35 * v, { delay: at + 0.05 }); } break;
    }
    case 'switch': { const o = out(0.5, 4); s.burst(o, 'bandpass', 1900 * f, 1300, 0.03, 1, 3); s.tone(o, 'sine', 176, 92, 0.07, 0.8, { delay: 0.012 }); s.burst(o, 'bandpass', 2800 * f, 2200, 0.02, 0.5, 5, { delay: 0.055 }); s.tone(o, 'triangle', 100, 100, 0.5, 0.12, { delay: 0.09, attack: 0.05, hold: 0.12 }); break; }
    case 'fuse': { const o = out(0.75, 3.5); s.burst(o, 'bandpass', 2300 * f, 1500, 0.04, 0.8, 3); s.tone(o, 'sine', 1870 * f, 1850 * f, 0.15, 0.34); s.tone(o, 'sine', 2940 * f, 2920 * f, 0.1, 0.2, { delay: 0.05 }); s.burst(o, 'bandpass', 900, 1700, 0.14, 0.28, 0.9, { delay: 0.08, attack: 0.05 }); break; }
    case 'fuse_in': { // it seats, and the box remembers what it is for
      const o = out(0.5, 5); s.burst(o, 'bandpass', 1500, 2300, 0.09, 0.45, 3, { attack: 0.03 }); s.burst(o, 'bandpass', 1650 * f, 900, 0.05, 1, 2, { delay: 0.12 }); s.tone(o, 'sine', 168, 72, 0.13, 1, { delay: 0.12 }); s.ticks(o, 6, 0.16, 2600, 6200, 0.6, 5, 0.14);
      s.tone(o, 'triangle', 58, 100, 0.95, 0.42, { delay: 0.2, attack: 0.3, hold: 0.2 }); s.tone(o, 'sawtooth', 100, 100, 0.8, 0.05, { delay: 0.34, attack: 0.22, hold: 0.16 }); break;
    }
    case 'paper': { const o = out(0.6, 3); for (const at of [0, 0.09, 0.2]) s.burst(o, 'bandpass', 2600 + r() * 1500, 4300, 0.09, 0.5 + r() * 0.3, 0.9, { delay: at, attack: 0.02 }); s.ticks(o, 9, 0.28, 2600, 6400, 0.5, 5); break; }
    case 'radio': { // the band is empty. Almost: something on it hums the shape of a sentence
      const o = out(0.5, 4), len = 4.6; s.burst(o, 'bandpass', 2500, 2300, 0.05, 1, 3); s.burst(o, 'bandpass', 1900, 2500, len, 0.42, 0.5, { delay: 0.05, attack: 0.05, hold: len - 0.7 }); s.burst(o, 'highpass', 4200, 5000, len, 0.09, 0.5, { delay: 0.05, attack: 0.05, hold: len - 0.7 });
      s.tone(o, 'sine', 2650, 880, 0.5, 0.09, { delay: 0.35, attack: 0.1 }); s.tone(o, 'sine', 940, 1780, 0.7, 0.07, { delay: 3.3, attack: 0.2 });
      let at = 1.15; for (let i = 0; i < 7; i++) { const d = 0.12 + r() * 0.17, p = 128 + r() * 34 - i * 5; for (const [form, vol] of [[560 + r() * 260, 0.6], [1250 + r() * 600, 0.36]]) s.burst(o, 'bandpass', form, form * 0.86, d, vol, 11, { delay: at, attack: 0.035 }); s.tone(o, 'sawtooth', p, p * 0.9, d, 0.12, { delay: at, attack: 0.03 }); at += d + 0.03 + r() * 0.1; }
      s.ticks(o, 16, len - 0.4, 1200, 4800, 0.55, 5, 0.1); s.burst(o, 'bandpass', 2100, 1500, 0.04, 0.9, 3, { delay: len }); break;
    }
    case 'hammer': { // three blows on a nail, the last one flat on the wood
      const o = out(0.42, 5); [0, 0.17 + r() * 0.03, 0.35 + r() * 0.04].forEach((at, i) => {
        const v = 0.75 + 0.2 * i, k = f * (1 + 0.07 * i); s.burst(o, 'bandpass', 2100 * k, 760, 0.035, 0.9 * v, 1.2, { delay: at }); s.tone(o, 'triangle', 335 * k, 236 * k, 0.09, 0.7 * v, { delay: at }); s.tone(o, 'sine', 148, 92, 0.1, 0.7 * v, { delay: at });
        if (i < 2) s.tone(o, 'sine', 3150 * k, 3120 * k, 0.07, 0.13, { delay: at }); });
      s.ticks(o, 3, 0.12, 900, 2600, 0.3, 5, 0.42); break;
    }
    case 'plank_hit': { // something throws itself at the wall: a boom, and every board answers a little late
      const o = out(0.95, 7), v = 0.85 + 0.3 * worn; s.burst(o, 'lowpass', 1100 * f, 110, 0.12, 1.1 * v); s.tone(o, 'sine', 112 * f, 44, 0.28, 0.95 * v, { hold: 0.012 }); s.burst(o, 'bandpass', 980 * f, 420, 0.13, 1.1 * v, 0.9, { hold: 0.008 });
      for (const [hz, vol, at] of [[186, 0.46, 0], [262, 0.40, 0.014], [391, 0.32, 0.027], [228, 0.26, 0.05], [317, 0.2, 0.078]]) s.tone(o, 'triangle', hz * f, hz * f * 0.9, 0.13, vol * v, { delay: at + r() * 0.008 });
      s.ticks(o, 4 + Math.round(worn * 8), 0.2, 900, 3300, 0.5 + 0.4 * worn, 6, 0.03); if (worn > 0.5) s.tone(o, 'sawtooth', 270 * f, 172, 0.28, 0.05 * worn, { delay: 0.1, attack: 0.07 }); break;
    }
    case 'sheet_hit': { // a mast or a bench full of tins: a clang with no pitch to it, and a rattle
      const o = out(0.8, 7); s.burst(o, 'lowpass', 900, 120, 0.09, 0.8); s.tone(o, 'sine', 96, 52, 0.16, 0.6); for (const [hz, vol, sec] of [[233, 0.4, 0.4], [417, 0.34, 0.36], [689, 0.26, 0.3], [1123, 0.18, 0.24], [1810, 0.12, 0.16]]) s.tone(o, 'triangle', hz * f, hz * f * 0.985, sec * (0.8 + 0.4 * r()), vol);
      s.burst(o, 'bandpass', 2900 * f, 1600, 0.05, 0.7, 1.1); s.ticks(o, 5 + Math.round(worn * 5), 0.24, 1900, 5200, 0.4, 8, 0.03); break;
    }
    case 'bite': { const o = out(0.42, 4); s.burst(o, 'bandpass', 1400 * f, 520, 0.05, 0.9, 1.6); s.burst(o, 'lowpass', 700, 180, 0.11, 0.8, 1, { delay: 0.015 }); s.tone(o, 'triangle', 212 * f, 160, 0.08, 0.3); break; } // a stake, and what stands on it
    case 'takedown': { // your own hands: nails drawn, boards laid down
      const o = out(0.55, 5); s.tone(o, 'sawtooth', 640 * f, 980 * f, 0.11, 0.07, { attack: 0.03 }); s.burst(o, 'bandpass', 1900 * f, 2600, 0.11, 0.4, 5, { attack: 0.03 }); for (const [at, hz] of [[0.13, 241], [0.25, 196], [0.4, 163]]) { const d = at + r() * 0.03; s.tone(o, 'triangle', hz * f, hz * 0.8, 0.11, 0.55, { delay: d }); s.burst(o, 'bandpass', 820 * f, 380, 0.06, 0.55, 1.3, { delay: d }); } break;
    }
    case 'collapse_break': { // the wall is gone: a crack you feel, everything it was made of, and then a hole where it stood
      const o = out(1, 13); s.burst(o, 'lowpass', 2400, 110, 0.4, 1.3, 0.8, { hold: 0.035 }); s.tone(o, 'sine', 98 * f, 28, 0.55, 1.25, { hold: 0.03 }); s.burst(o, 'bandpass', 1900 * f, 520, 0.34, 1.2, 1, { hold: 0.02 }); s.ticks(o, 20, 0.5, 600, 3200, 0.9, 5, 0.01);
      for (const [at, hz] of [[0.22, 158], [0.34, 214], [0.47, 131], [0.6, 187], [0.86, 149]]) { const d = at + r() * 0.05; s.tone(o, 'triangle', hz * f, hz * 0.78, 0.13, 0.5, { delay: d }); s.burst(o, 'bandpass', 680 * f, 300, 0.08, 0.5, 1.3, { delay: d }); }
      s.tone(o, 'triangle', 402 * f, 388 * f, 0.4, 0.14, { delay: 0.42 }); s.burst(o, 'lowpass', 460, 70, 0.8, 0.5, 1, { delay: 0.05, attack: 0.03 }); break;
    }
    case 'tower_break': { // steel lets go slowly, then all at once
      const o = out(0.58, 13); s.tone(o, 'sawtooth', 214 * f, 92, 0.5, 0.09, { attack: 0.06 }); s.burst(o, 'bandpass', 900 * f, 420, 0.45, 0.5, 4, { attack: 0.05 }); s.burst(o, 'lowpass', 2000, 120, 0.3, 1.2, 0.8, { delay: 0.36, hold: 0.02 }); s.tone(o, 'sine', 104, 34, 0.42, 1.1, { delay: 0.36 });
      for (const [hz, vol] of [[187, 0.42], [331, 0.36], [547, 0.28], [911, 0.2], [1490, 0.12]]) s.tone(o, 'triangle', hz * f, hz * f * 0.97, 0.5, vol, { delay: 0.36 }); s.tone(o, 'sine', 2400, 2360, 0.16, 0.18, { delay: 0.5 }); s.ticks(o, 14, 0.5, 2100, 6800, 0.6, 7, 0.38); break;
    }
    case 'howl': { // dusk. One of them calls. Further off, on the other side, something lower has heard it
      const late = worn ? 3.1 : 0, k = worn ? 0.71 : 1, o = out(0.85, 16), air = s.gain(worn ? 0.07 : 0.05, s.echo);
      for (const dst of [o, air]) { for (const [m, vol] of [[1, 0.42], [1.504, 0.16], [2.02, 0.1]]) { s.tone(dst, 'triangle', 148 * k * m * f, 232 * k * m * f, 1.0, vol, { delay: late, attack: 0.55, hold: 0.2 }); s.tone(dst, 'triangle', 233 * k * m * f, 117 * k * m * f, 2.3, vol, { delay: late + 0.62, attack: 0.3, hold: 0.7 }); }
        s.burst(dst, 'bandpass', 520 * k, 760 * k, 2.7, 0.34, 5, { delay: late + 0.1, attack: 0.7, hold: 0.8 }); }
      break;
    }
    case 'birds': { // dawn: three of them, each with its own two or three notes, none of them in a hurry
      const o = out(0.34, 11), base = [3300, 4350, 2650][Math.round(worn * 2)] * f; let at = 0.4 + worn * 1.7;
      for (let p = 0; p < 4; p++) { const n = 2 + Math.floor(r() * 3); for (let i = 0; i < n; i++) { const hz = base * [1, 1.19, 0.89, 1.33][(i + p) % 4]; s.tone(o, 'sine', hz * 0.92, hz * 1.06, 0.075 + r() * 0.05, 0.5, { delay: at, attack: 0.014, hold: 0.02 }); s.tone(o, 'sine', hz * 2.01, hz * 1.92, 0.05, 0.07, { delay: at, attack: 0.01 }); at += 0.12 + r() * 0.05; } at += 0.75 + r() * 0.9; }
      break;
    }
  }
}

const USE: Partial<Record<InteractKind, WorldSound>> = { note: 'paper', fuse: 'fuse', keycard: 'fuse', flare_box: 'fuse', fuse_slot: 'fuse_in', switch: 'switch', gate: 'switch', terminal: 'switch', radio: 'radio' };
/** What is mostly steel; the rest is boards. */
const STEEL: Partial<Record<BuildKind, true>> = { floodlight: true, bench: true };
/** Monsters strike a door with exactly this impulse (enemies.rs). The pipe's is 9 or more, a bullet's under 2. */
const FIST = 6;
/** Blows to a door that make it sound as worn as it can. */
const WORN = 7, MAX = 10, RADIO = 4.8;

export class WorldSfx {
  private things = new Map<number, BreakableInit>(); private uses = new Map<number, InteractInit>(); private indoors: readonly IndoorInit[] = [];
  private blows = new Map<number, { n: number; at: number }>(); private ends: number[] = []; private radioTill = 0;
  constructor(private sfx: Sfx) { sfx.indoors = (x, y, z) => this.inside(x, y, z); }

  /** With every WorldInit: an event only carries an id, this knows what it is and where it stands. */
  build(w: { breakables: readonly BreakableInit[]; interacts: readonly InteractInit[]; indoors: readonly IndoorInit[] }): void {
    this.things.clear(); this.uses.clear(); this.blows.clear(); this.ends.length = 0; this.radioTill = 0; this.indoors = w.indoors;
    for (const b of w.breakables) this.things.set(b.id, b); for (const t of w.interacts) this.uses.set(t.id, t);
  }

  /** `breakable_hit`, `carry`, `interact`, `structure_built`, `structure_hit` and `wave`; everything else is ignored. at = where it happened, for `carry` the carrier. */
  event(e: GameEvent, at: THREE.Vector3): void {
    if (!this.sfx.running) return;
    if (e.kind === 'structure_built') this.play('hammer', e.p[0], e.p[1] + 0.8, e.p[2]);
    else if (e.kind === 'structure_hit') this.structure(e);
    else if (e.kind === 'wave') this.turn(e.day);
    else if (e.kind === 'carry') this.play(e.on ? 'hoist' : 'set_down', at.x, at.y + 0.6, at.z);
    else if (e.kind === 'interact') {
      if (e.what === 'door') { const d = this.things.get(e.id); if (d) this.play(e.key === 'open' ? 'creak' : e.key === 'locked' ? 'locked' : 'shut', d.p[0], d.p[1] + 1, d.p[2]); return; }
      if (e.what === 'gate' && (e.key === 'heave' || e.key === 'open' || e.key === 'shut')) return; // the crypts on the hill: Hill.ts
      const k = USE[e.what], t = this.uses.get(e.id), now = this.sfx.ctx.currentTime; if (!k || (k === 'radio' && now < this.radioTill)) return;
      if (k === 'radio') this.radioTill = now + RADIO; if (t) this.play(k, ...t.p); else this.play(k, at.x, at.y, at.z);
    } else if (e.kind === 'breakable_hit') {
      const b = this.things.get(e.id), kind = b?.kind ?? 'door', now = this.sfx.ctx.currentTime, was = this.blows.get(e.id), [x, y, z] = e.p;
      if (!e.broken && was && now - was.at < 0.05) return; // a pack arriving together is one blow, not a buzz
      const blow = was ?? { n: 0, at: 0 }; blow.at = now; blow.n = e.broken ? 0 : blow.n + 1; this.blows.set(e.id, blow); const worn = Math.min(1, blow.n / WORN);
      if (kind === 'drum') return; // it rings, and then it goes off: Gear.ts
      if (kind === 'support') { if (e.broken) { this.sfx.lead(now, 0.9); this.play('wood_break', x, y, z); } else this.play('wood_hit', x, y, z, worn); return; }
      if (kind === 'window') this.play(e.broken ? 'glass_break' : 'glass_hit', x, y, z);
      else if (kind !== 'door') this.play(e.broken ? 'metal_break' : 'metal_hit', x, y, z);
      else if (e.broken) { this.sfx.lead(now, 0.9); this.play('wood_break', x, y, z); }
      else if (Math.abs(Math.hypot(...e.impulse) - FIST) < 0.05) this.play('pound', x, y, z, worn); else this.play('wood_hit', x, y, z, worn);
    }
  }

  private structure(e: Extract<GameEvent, { kind: 'structure_hit' }>) {
    const [x, y, z] = e.p, now = this.sfx.ctx.currentTime, key = -e.id, was = this.blows.get(key), own = Math.hypot(...e.impulse) < 0.01; // nobody struck it: spikes wear out, and friends take things down
    if (e.destroyed) { this.blows.delete(key); if (own) { this.play('takedown', x, y, z); return; } this.sfx.lead(now, 0.7); this.play(e.build === 'floodlight' ? 'tower_break' : 'collapse_break', x, y, z); return; }
    if (was && now - was.at < (own ? 0.4 : 0.07)) return;
    const blow = was ?? { n: 0, at: 0 }; blow.at = now; blow.n++; this.blows.set(key, blow); this.play(own ? 'bite' : STEEL[e.build] ? 'sheet_hit' : 'plank_hit', x, y, z, Math.min(1, blow.n / WORN));
  }
  /** Dusk: a call from one side of the woods and an answer from the other. Dawn: birds, all round. */
  private turn(day: boolean) {
    const m = this.sfx.listener.matrixWorld.elements, a = Math.random() * 6.283; if (!day) this.sfx.lead(this.sfx.ctx.currentTime, 4.5);
    for (let i = 0; i < (day ? 3 : 2); i++) { const w = a + (day ? i * 2.1 : i * 2.5), d = day ? 13 + i * 5 : 42 + i * 14; this.play(day ? 'birds' : 'howl', m[12] + Math.sin(w) * d, m[13] + (day ? 7 : 2), m[14] + Math.cos(w) * d, day ? i / 2 : i); }
  }

  private inside(x: number, y: number, z: number): boolean {
    for (const r of this.indoors) { const c = Math.cos(r.yaw), s = Math.sin(r.yaw), dx = x - r.p[0], dz = z - r.p[2]; if (Math.abs(dx * c - dz * s) < r.half[0] && Math.abs(y - r.p[1]) < r.half[1] && Math.abs(dx * s + dz * c) < r.half[2]) return true; }
    return false;
  }
  private play(kind: WorldSound, x: number, y: number, z: number, worn = 0) {
    const c = this.sfx.ctx, now = c.currentTime, ear = this.sfx.listener.matrixWorld.elements; for (let i = this.ends.length - 1; i >= 0; i--) if (this.ends[i] <= now) this.ends.splice(i, 1);
    if (this.ends.length >= MAX && !kind.endsWith('break') && kind !== 'howl') return; this.ends.push(now + (kind === 'radio' ? RADIO : 0.8));
    worldRecipe(this.sfx.synth, kind, (vol, ref) => { const p = new Spot(c, this.sfx.listener.getInput(), ref); p.move(x, y, z); return this.sfx.synth.gain(vol, p.panner); }, worn, this.inside(ear[12], ear[13], ear[14]));
  }
}
