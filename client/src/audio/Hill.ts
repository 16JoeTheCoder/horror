// Gallows Hill, heard. A bell with a crack in it that says when the crypts shut, two slabs on chains, water in the trench from the third
// night on, and wind: all of it on the hill, next to nothing down in the trench, so you hear with closed eyes how much of the sky sees you.
// On late nights the bell no longer rings, and something at the foot of the hill does it instead.
import type { GameEvent, Snapshot, Vec3, WorldInit } from '../../../shared/protocol';
import type { Dread } from './Dread';
import type { Sfx } from './Sfx';
import { mouth } from './Speech';
import { Dial, Spot, type Synth, bed, filter } from './Synth';

export type HillSound = 'toll' | 'drop' | 'raise' | 'heave' | 'rattle' | 'answer' | 'lap';
export const HILL_SOUNDS: readonly HillSound[] = ['toll', 'drop', 'raise', 'heave', 'rattle', 'answer', 'lap'];
const r = Math.random, SOUND = 343, PITCH = 151;

/** One sound, built from layers. k 0..1: how hard the wind pulls, how far the gate is. */
export function hillRecipe(s: Synth, kind: HillSound, out: (vol: number, ref: number) => AudioNode, k = 0.5, late = 0) {
  const f = 0.96 + r() * 0.08, at = { delay: late };
  switch (kind) {
    case 'toll': { // the clapper; hum, prime, a minor third, and a fifth that beats, because the casting has a crack; and the crack itself
      const o = out(0.95, 60), P = PITCH; s.burst(o, 'bandpass', 2300, 1100, 0.05, 0.6, 1.4, at); s.tone(o, 'triangle', P * 5.43, P * 5.3, 0.35, 0.16, at); s.burst(o, 'lowpass', 900, 160, 0.12, 0.5, 0.8, at);
      for (const [h, v, sec] of [[0.5, 0.34, 6.5], [0.503, 0.16, 6], [1, 0.32, 4.4], [1.189, 0.26, 3.6], [1.196, 0.17, 3.2], [1.5, 0.12, 2.4], [2, 0.24, 2.6], [2.012, 0.13, 2.2], [2.67, 0.08, 1.3], [3.01, 0.07, 1]]) s.tone(o, 'sine', P * h, P * h * 0.998, sec, v, { delay: late, attack: 0.004 });
      s.burst(o, 'bandpass', P * 9.1, P * 8.8, 0.55, 0.12, 22, at); s.burst(o, 'bandpass', P * 13.7, P * 13.4, 0.35, 0.10, 26, at); break;
    }
    case 'drop': { // a pin, chain over an iron wheel, and then a ton of slab arrives
      const o = out(1, 13); s.burst(o, 'bandpass', 1900, 1200, 0.05, 1, 3); for (let i = 0; i < 13; i++) { const t = 0.08 + 0.75 * Math.sqrt(i / 13), hz = (1300 + r() * 900) * (1 + i * 0.03); s.burst(o, 'bandpass', hz, hz * 0.8, 0.035, 0.55, 5, { delay: t }); s.tone(o, 'triangle', hz * 0.42, hz * 0.4, 0.05, 0.22, { delay: t }); }
      s.burst(o, 'lowpass', 190, 420, 0.76, 0.6, 1, { delay: 0.08, attack: 0.7 }); const d = 0.86; s.tone(o, 'sine', 71, 21, 1.0, 1.7, { delay: d, hold: 0.05 }); s.burst(o, 'lowpass', 1500, 70, 0.55, 1.6, 0.8, { delay: d, hold: 0.03 }); for (const [hz, v] of [[118, 0.5], [203, 0.42], [377, 0.25]]) s.tone(o, 'triangle', hz * f, hz * 0.96, 0.7, v, { delay: d }); s.ticks(o, 14, 1.3, 400, 2300, 0.6, 3, d + 0.05); break;
    }
    case 'raise': { const o = out(0.8, 9); s.burst(o, 'bandpass', 330, 620, 1.3, 0.8, 2.4, { attack: 0.2, hold: 0.5 }); for (const hz of [83, 124.7]) s.tone(o, 'sawtooth', hz * f, hz * 1.2, 1.3, 0.14, { attack: 0.2, hold: 0.6 }); for (let i = 0; i < 8; i++) { const hz = 1300 + r() * 700; s.burst(o, 'bandpass', hz, hz * 0.8, 0.04, 0.6, 5, { delay: 0.1 + i * 0.15 }); } s.tone(o, 'sine', 96, 40, 0.3, 1.1, { delay: 1.32 }); s.burst(o, 'lowpass', 900, 120, 0.2, 1.1, 0.8, { delay: 1.32 }); break; }
    case 'heave': { // a second of somebody's back against it: breath, stone on stone, and it gives a hand's width
      const o = out(0.75, 7); s.burst(o, 'bandpass', 240 * f, 380, 0.75, 1.0, 1.6, { attack: 0.25, hold: 0.2 }); s.ticks(o, 12, 0.7, 300, 1300, 0.7, 4, 0.1); for (const hz of [146, 219]) s.tone(o, 'sawtooth', hz * f * (1 + 0.1 * k), hz * f * (1.12 + 0.1 * k), 0.6, 0.10, { delay: 0.08, attack: 0.25, hold: 0.1 }); s.burst(o, 'bandpass', 1600 * f, 1200, 0.03, 0.8, 4, { delay: 0.72 }); s.tone(o, 'sine', 104, 58, 0.16, 0.9, { delay: 0.72 }); break;
    }
    case 'rattle': { const o = out(0.5 + 0.5 * k, 5); for (let i = 0; i < 4 + Math.round(k * 5); i++) { const t = r() * 0.9, hz = 1250 + r() * 1500; s.burst(o, 'bandpass', hz * f, hz * 0.85, 0.03, 0.6, 7, { delay: t }); s.tone(o, 'triangle', 412 * f + r() * 90, 400, 0.07, 0.18, { delay: t }); } s.tone(o, 'sine', 88 * f, 62, 0.25, 0.6, { delay: 0.12 }); s.burst(o, 'bandpass', 210, 280, 0.7, 0.4, 3, { attack: 0.3 }); break; }
    case 'answer': { // three, in time, on the note it had. There are throats in it
      const o = out(0.5, 24), n = 3, step = 2.6; for (let i = 0; i < n; i++) { const t = late + i * step; for (const [h, d] of [[1, 0], [1.19, 0.06], [0.5, 0.03], [2.03, 0.1]]) { const m = mouth(s, s.gain(h === 2.03 ? 0.4 : 1, o), 'o', 'm', t + d, 1.9, 0.82 + h * 0.08, 0.12); s.tone(m, 'sawtooth', PITCH * h * (0.99 + r() * 0.02), PITCH * h * 0.965, 2.2, 0.6, { delay: t + d, attack: 0.05, hold: 0.25 }); } s.tone(s.gain(0.10, s.echo), 'triangle', PITCH, PITCH * 0.97, 1.6, 0.5, { delay: t, attack: 0.05 }); } break;
    }
    case 'lap': { const o = out(1.1, 3.5); s.burst(o, 'bandpass', 420 * f, 900, 0.22, 0.6, 2.2, { attack: 0.09 }); s.burst(o, 'bandpass', 760 * f, 380, 0.18, 0.45, 5, { delay: 0.13, attack: 0.03 }); if (r() < 0.5) s.tone(o, 'sine', 330 * f, 620, 0.08, 0.35, { delay: 0.24, attack: 0.02 }); break; }
  }
}

/** The bell: strokes, seconds between two. Trench: metres from the middle to its middle, half its width, height of its floor and of the ground beside it. */
const TOLLS = 4, STEP = 2.6, RING = 65, HALF = 1.5, FLOOR = -6.5, FOOT = -5;
/** Metres from the middle at which the hill begins to fall away, and where its foot is. */
const TOP = 50, SLOPE = 60;
/** From this night on something answers, seconds between two answers, and how far out it stands. */
const LATE = 4, GAP = [38, 85] as const, OUT = 88, MAX = 6;

/** 0..1: how much of the wind reaches somebody there. */
export function exposure(x: number, y: number, z: number): number {
  const d = Math.hypot(x, z); if (y < FOOT - 0.4) return 0.10; if (Math.abs(d - RING) < HALF && y < FOOT + 0.6) return 0.25; return d < TOP ? 1 : 1 - 0.6 * Math.min(1, (d - TOP) / (SLOPE - TOP));
}

export class HillSfx {
  /** For scripts/verify: the same sound on an OfflineAudioContext. */
  static readonly bench = { hillRecipe, HILL_SOUNDS, exposure };
  private on = false; private bellAt: Vec3 = [0, 8, 0]; private gates: { id: number; p: Vec3; shut: boolean; next: number; pulls: number }[] = []; private ends: number[] = []; private nodes: AudioNode[] = []; private src: AudioBufferSourceNode[] = [];
  private roar: Dial | null = null; private whine: Dial | null = null; private pitch: Dial | null = null; private water: { spot: Spot; g: Dial } | null = null; private gust = 0; private goal = 0.4; private gustT = 0; private lapT = 0; private answerT = 30;
  constructor(private sfx: Sfx, private dread: Dread) {}

  /** With every WorldInit. Silent on every other map. */
  build(w: WorldInit): void {
    this.clear(); for (const b of this.src) { try { b.stop(); } catch { /* it already has */ } } for (const n of this.nodes) n.disconnect(); this.nodes = []; this.src = []; this.roar = this.whine = this.pitch = this.water = null; this.on = w.map_id === 'endless'; if (!this.on) return;
    const t = w.landmarks.find(l => l.key === 'belltower'); if (t) this.bellAt = [t.p[0], t.p[1] + 7, t.p[2]]; this.gates = w.breakables.filter(b => b.kind === 'shutter').map(b => ({ id: b.id, p: [b.p[0], b.p[1] + 1.2, b.p[2]], shut: false, next: 0, pulls: 0 }));
    const c = this.sfx.ctx, gain = (to: AudioNode) => { const g = c.createGain(); g.gain.value = 0; g.connect(to); this.nodes.push(g); return g; }, air = (rate: number) => { const b = bed(c, rate); this.src.push(b); return b; };
    const low = gain(this.sfx.beds), high = gain(this.sfx.beds), whistle = filter(c, 'bandpass', 620, 9); air(0.47).connect(filter(c, 'lowpass', 430, 0.6)).connect(filter(c, 'highpass', 55, 0.7)).connect(low); air(0.89).connect(whistle).connect(high);
    this.roar = new Dial(c, low.gain, 0.7, 0.004); this.whine = new Dial(c, high.gain, 0.9, 0.003); this.pitch = new Dial(c, whistle.frequency, 0.9, 8);
    const spot = new Spot(c, this.sfx.listener.getInput(), 2.6, 1.4, 90), g = gain(spot.panner); this.nodes.push(spot.panner); air(0.62).connect(filter(c, 'bandpass', 480, 0.8)).connect(g); air(1.21).connect(filter(c, 'bandpass', 1900, 1.2)).connect(filter(c, 'lowpass', 2600, 0.6)).connect(g); this.water = { spot, g: new Dial(c, g.gain, 0.8, 0.004) };
  }

  /** `bell`, and `interact` at a gate; everything else is ignored. */
  event(e: GameEvent): void {
    if (!this.on) return;
    if (e.kind === 'bell') { const m = this.sfx.listener.matrixWorld.elements, p = this.bellAt, d = Math.hypot(p[0] - m[12], p[1] - m[13], p[2] - m[14]) / SOUND; if (this.sfx.running) this.sfx.lead(this.sfx.ctx.currentTime + d, 9); for (let i = 0; i < TOLLS; i++) this.play('toll', p, 0.5, d + i * STEP); }
    else if (e.kind === 'interact' && e.what === 'gate') { const g = this.gates.find(g => g.id === e.id); if (!g) return; if (e.key === 'heave') this.play('heave', g.p, Math.min(1, g.pulls++ / 6)); else { const shut = e.key === 'shut', was = g.shut; g.shut = shut; g.pulls = 0; if (shut || was) this.play(shut ? 'drop' : 'raise', g.p); g.next = 6; } }
  }

  /** Every frame of a match, with the ear. */
  update(s: Snapshot, ear: { x: number; y: number; z: number }, dt: number): void {
    if (!this.on || !this.roar) return; const open = this.sfx.indoors(ear.x, ear.y, ear.z) ? 0.22 : exposure(ear.x, ear.y, ear.z), wind = Math.min(1, Math.hypot(s.env.wind[0], s.env.wind[1]) / 9 + 0.35 * s.env.storm);
    if ((this.gustT -= dt) <= 0) { this.gustT = 1.6 + r() * 5; this.goal = r() * r(); } this.gust += (this.goal - this.gust) * (1 - Math.exp(-dt / 1.3)); const blow = open * (0.45 + 0.55 * wind) * (0.55 + 0.75 * this.gust);
    this.roar.to(0.085 * blow); this.whine!.to(0.11 * blow * blow); this.pitch!.to(430 + 520 * this.gust + 180 * wind);
    // The nearest water: straight out from the middle, or straight in.
    const w = this.water!, d = Math.hypot(ear.x, ear.z) || 1, wet = s.env.water > FLOOR + 0.05, near = Math.abs(d - RING); w.spot.move(ear.x / d * RING, Math.max(FLOOR, s.env.water), ear.z / d * RING); w.g.to(wet && near < 40 ? 0.10 : 0);
    if (wet && near < 9 && (this.lapT -= dt) <= 0) { this.lapT = 0.7 + r() * 2.6; const a = Math.atan2(ear.z, ear.x) + (r() - 0.5) * 0.12; this.play('lap', [Math.cos(a) * RING, s.env.water, Math.sin(a) * RING]); }
    for (const g of this.gates) if (g.shut && (g.next -= dt * (0.4 + 1.6 * this.gust)) <= 0) { g.next = 3 + r() * 7; if (Math.hypot(g.p[0] - ear.x, g.p[1] - ear.y, g.p[2] - ear.z) < 26 && this.dread.hush < 0.2) this.play('rattle', g.p, this.gust); }
    const m = s.match; if (m.stage !== 'night' || m.night < LATE) { this.answerT = 20 + r() * 25; return; } if (this.dread.hush > 0.05) return; if ((this.answerT -= dt) <= 0) { this.answerT = GAP[0] + r() * (GAP[1] - GAP[0]); const a = Math.atan2(ear.z, ear.x) + (0.5 + r()) * (r() < 0.5 ? -1 : 1) * 1.6; this.play('answer', [Math.cos(a) * OUT, FOOT + 1, Math.sin(a) * OUT]); }
  }

  private play(kind: HillSound, p: Vec3, k = 0.5, late = 0) {
    if (!this.sfx.running) return; const c = this.sfx.ctx, now = c.currentTime, big = kind === 'toll' || kind === 'drop' || kind === 'raise'; for (let i = this.ends.length - 1; i >= 0; i--) if (this.ends[i] <= now) this.ends.splice(i, 1);
    if (this.ends.length >= MAX && !big) return; this.ends.push(now + late + (big ? 2 : 1)); hillRecipe(this.sfx.synth, kind, (vol, ref) => { const spot = new Spot(c, kind === 'answer' ? this.sfx.beds : this.sfx.listener.getInput(), ref, big || kind === 'answer' ? 0.8 : 1.15, 600); spot.move(p[0], p[1], p[2]); return this.sfx.synth.gain(vol, spot.panner); }, k, late);
  }
  /** Leaving the match: wind and water stop. */
  clear(): void { this.roar?.to(0, 0.1); this.whine?.to(0, 0.1); this.water?.g.to(0, 0.1); this.ends.length = 0; this.answerT = 30; }
}
