// The Sunken Parish, heard. Its machines and its water run as a handful of voices that are built once and only turned up and down;
// everything that happens once is a recipe, like in World.ts. Every one of them stands where the thing itself stands.
import type { GameEvent, PickupSnap, PlayerSnap, Snapshot, Vec3, WorldInit } from '../../../shared/protocol';
import { WADE_DEEP, WADE_FROM, WATER_HIGH, WATER_LOW } from '../../../shared/protocol';
import type { MonsterPose } from '../net/MonsterPose';
import type { Sfx } from './Sfx';
import { Dial, Spot, type Synth, bed, filter, shaper } from './Synth';

export type ParishSound = 'bell' | 'rattle' | 'wade' | 'wheel' | 'snap' | 'arm' | 'take' | 'lay' | 'core_take' | 'core_drop' | 'core_seat' | 'thump' | 'mag' | 'seize' | 'cough' | 'panes';
export const PARISH_SOUNDS: readonly ParishSound[] = ['bell', 'rattle', 'wade', 'wheel', 'snap', 'arm', 'take', 'lay', 'core_take', 'core_drop', 'core_seat', 'thump', 'mag', 'seize', 'cough', 'panes'];
const r = Math.random, SOUND = 343;

/** One sound, built from layers. k 0..1: how deep the water is, how fast what passes is, how hard it falls. */
export function parishRecipe(s: Synth, kind: ParishSound, out: (vol: number, ref: number) => AudioNode, k = 0.5, late = 0) {
  const f = 0.95 + r() * 0.1, at = { delay: late };
  switch (kind) {
    case 'bell': { // a ton of bronze: the clapper, the partials of a real bell, each dying in its own time, and the beat of a casting that is not quite round
      const o = out(0.95, 75), P = 174; s.burst(o, 'bandpass', 2400, 1200, 0.05, 0.5, 1.5, at); s.tone(o, 'triangle', P * 5.4, P * 5.3, 0.4, 0.14, at);
      for (const [n, v, t] of [[0.5, 0.42, 11], [1, 0.36, 7.5], [1.19, 0.30, 6], [1.5, 0.12, 4], [2, 0.40, 5], [2.51, 0.12, 2.6], [2.66, 0.12, 2.3], [3.01, 0.13, 1.8], [4.17, 0.07, 1.1]]) { s.tone(o, 'sine', P * n, P * n * 0.9995, t, v, { delay: late, attack: 0.004 }); s.tone(o, 'sine', P * n * 1.0035, P * n * 1.003, t * 0.8, v * 0.45, { delay: late, attack: 0.004 }); }
      break;
    }
    case 'rattle': { // a sheet of roofing against a post: it flaps, buzzes on its nail, and swings back once
      const o = out(0.5 + 0.35 * k, 9), n = 3 + Math.round(3 * k); let t = 0; for (let i = 0; i < n; i++) { const v = (1 - i / (n + 1)) * (0.5 + 0.5 * r()), hz = (190 + r() * 60) * f; s.tone(o, 'triangle', hz, hz * 0.9, 0.13, 0.5 * v, { delay: t }); s.tone(o, 'square', hz * 2.76, hz * 2.6, 0.07, 0.10 * v, { delay: t }); s.burst(o, 'bandpass', 1500 * f, 800, 0.10, 0.65 * v, 2.2, { delay: t }); s.burst(o, 'highpass', 3600, 3000, 0.05, 0.25 * v, 0.8, { delay: t }); t += 0.055 + r() * 0.07 + i * 0.018; } break;
    }
    case 'wade': { // ankle: a slap and drops. Chest: hardly a splash, a body pushing water, and the pull of it closing behind
      const o = out(0.36 + 0.20 * k, 3.5), dry = 1 - k; s.burst(o, 'bandpass', (1500 - 900 * k) * f, 420 - 150 * k, 0.12 + 0.12 * k, 0.9, 0.9, { attack: 0.004 + 0.05 * k }); s.burst(o, 'lowpass', 420, 120, 0.20 + 0.22 * k, 0.35 + 0.6 * k, 0.8, { attack: 0.03 });
      for (let i = 0; i < 3 + Math.round(4 * dry); i++) { const hz = 700 + r() * 1700; s.tone(o, 'sine', hz, hz * 1.35, 0.03 + r() * 0.03, 0.10 + 0.12 * dry, { delay: 0.07 + r() * 0.24, attack: 0.004 }); } s.burst(o, 'bandpass', 620, 1250, 0.18, 0.30, 1.4, { delay: 0.16 + 0.08 * k, attack: 0.06 }); break;
    }
    case 'wheel': { // sixty years of rust give way one tooth at a time, then the gate moves
      const o = out(0.7, 12); for (let i = 0; i < 7; i++) { const t = i * 0.30 + r() * 0.05, hz = (410 + 45 * i + r() * 60) * f; s.tone(o, 'sawtooth', hz, hz * 1.34, 0.21, 0.11, { delay: t, attack: 0.05 }); s.tone(o, 'triangle', hz * 2.02, hz * 2.5, 0.18, 0.09, { delay: t + 0.02, attack: 0.05 }); s.burst(o, 'bandpass', 1300, 800, 0.03, 0.8, 4, { delay: t + 0.22 }); s.tone(o, 'sine', 120, 62, 0.08, 0.5, { delay: t + 0.22 }); }
      s.tone(o, 'sine', 62, 34, 1.7, 0.9, { delay: 2.1, attack: 0.25 }); s.burst(o, 'lowpass', 260, 90, 1.9, 0.9, 0.9, { delay: 2.05, attack: 0.3 }); break;
    }
    case 'snap': { // two jaws, one instant: the spring lets go, teeth meet, the chain follows
      const o = out(0.9, 7); s.burst(o, 'highpass', 2600, 3200, 0.018, 1); s.tone(o, 'square', 1180 * f, 990, 0.045, 0.32); s.burst(o, 'bandpass', 2900, 1500, 0.07, 1, 1.8); s.tone(o, 'triangle', 640 * f, 600, 0.26, 0.30); s.tone(o, 'sine', 2150 * f, 2120, 0.34, 0.13); s.burst(o, 'lowpass', 700, 130, 0.12, 0.9); s.ticks(o, 7, 0.36, 1900, 3800, 0.45, 8, 0.07); break;
    }
    case 'arm': { const o = out(0.42, 4); s.tone(o, 'sawtooth', 170, 330, 0.5, 0.10, { attack: 0.1 }); s.burst(o, 'bandpass', 900, 1700, 0.5, 0.25, 4, { attack: 0.15 }); s.ticks(o, 4, 0.4, 1600, 2600, 0.5, 8, 0.1); s.burst(o, 'bandpass', 2100, 1600, 0.03, 1, 4, { delay: 0.56 }); s.tone(o, 'triangle', 820, 790, 0.10, 0.25, { delay: 0.56 }); break; }
    case 'take': case 'lay': { const o = out(0.7, 4); s.ticks(o, 7, 0.28, 1700, 3400, 0.6, 8); s.burst(o, 'bandpass', 520, 300, 0.09, 0.7, 2, { delay: kind === 'lay' ? 0.24 : 0.05 }); if (kind === 'lay') s.tone(o, 'sine', 130, 70, 0.08, 0.7, { delay: 0.24 }); break; }
    case 'core_take': { const o = out(0.5, 5); s.tone(o, 'triangle', 330 * f, 322, 0.5, 0.22); s.burst(o, 'bandpass', 760, 420, 0.12, 0.8, 2); s.tone(o, 'sine', 92, 118, 0.6, 0.45, { delay: 0.06, attack: 0.2 }); break; }
    case 'core_drop': { const o = out(0.75, 6); s.tone(o, 'sine', 104, 40, 0.22, 1, { delay: late }); s.burst(o, 'lowpass', 620, 130, 0.16, 0.9, 0.8, { delay: late }); s.tone(o, 'triangle', 318 * f, 306, 0.55, 0.34, { delay: late }); s.tone(o, 'sine', 902 * f, 890, 0.4, 0.13, { delay: late }); s.ticks(o, 3, 0.2, 1400, 2600, 0.35, 8, 0.08 + late); break; }
    case 'core_seat': { // it slides home, two contactors close, and sixty years of dust begin to hum
      const o = out(0.85, 11); s.burst(o, 'bandpass', 500, 900, 0.34, 0.45, 2, { attack: 0.1 }); for (const t of [0.36, 0.52]) { s.burst(o, 'lowpass', 1700, 220, 0.09, 1, 0.8, { delay: t }); s.tone(o, 'sine', 140, 52, 0.16, 0.9, { delay: t }); s.tone(o, 'square', 1100, 980, 0.02, 0.2, { delay: t }); } s.tone(o, 'sawtooth', 50, 100, 1.6, 0.13, { delay: 0.56, attack: 0.5 }); s.tone(o, 'triangle', 100, 200, 1.6, 0.18, { delay: 0.56, attack: 0.5 }); break;
    }
    case 'thump': { // a person, flat on their back: the weight, the breath that leaves, the gear that lands after it
      const o = out(0.8, 6); s.tone(o, 'sine', 96, 34, 0.20, 1.1, { delay: 0.16 }); s.burst(o, 'lowpass', 520, 110, 0.19, 1.1, 0.8, { delay: 0.16 }); s.burst(o, 'bandpass', 760, 1500, 0.15, 0.25, 1.1, { attack: 0.05 }); s.burst(o, 'bandpass', 820 * f, 440, 0.30, 0.34, 2.4, { delay: 0.22, attack: 0.025 }); s.ticks(o, 5, 0.22, 900, 2600, 0.42, 5, 0.19); break;
    }
    case 'mag': { const o = out(0.6, 5); let t = 0.22; for (const v of [1, 0.55, 0.3, 0.16]) { const hz = (980 + r() * 260) * f; s.tone(o, 'triangle', hz, hz * 0.96, 0.07, 0.4 * v, { delay: t }); s.burst(o, 'bandpass', 2400, 1500, 0.035, 0.9 * v, 3, { delay: t }); s.burst(o, 'lowpass', 520, 200, 0.05, 0.5 * v, 0.8, { delay: t }); t += 0.055 + 0.085 * v; } s.ticks(o, 4, 0.16, 3000, 5200, 0.22, 9, 0.24); break; } // half full: the rounds move in it
    case 'seize': { const o = out(0.8, 6); s.burst(o, 'bandpass', 480, 1900, 0.15, 0.9, 1.2, { attack: 0.03 }); s.burst(o, 'lowpass', 720, 130, 0.17, 1, 0.8, { delay: 0.12 }); s.tone(o, 'sine', 132, 48, 0.2, 0.9, { delay: 0.12 }); s.ticks(o, 7, 0.4, 700, 2100, 0.5, 3, 0.16); s.tone(o, 'sawtooth', 210, 120, 0.13, 0.12, { delay: 0.15 }); break; }
    case 'cough': { const o = out(0.75, 13); for (const [t, v] of [[0, 1], [0.24, 0.7], [0.62, 0.9]]) { s.burst(o, 'lowpass', 420, 85, 0.17, v, 0.9, { delay: t }); s.tone(o, 'sine', 74, 38, 0.18, v, { delay: t }); s.burst(o, 'bandpass', 1100, 600, 0.06, 0.3 * v, 2, { delay: t + 0.05 }); } break; } // a piston that has forgotten how
    case 'panes': { const o = out(0.8, 14); for (let i = 0; i < 4; i++) { const t = 0.7 + i * 0.23 + r() * 0.14; s.burst(o, 'highpass', 4600, 3000, 0.10, 0.8, 0.8, { delay: t }); for (let j = 0; j < 5; j++) { const hz = 1900 + r() * 4300; s.tone(o, 'sine', hz, hz * 0.985, 0.10 + r() * 0.3, 0.10, { delay: t + r() * 0.22 }); } s.ticks(o, 9, 0.5, 2800, 6400, 0.4, 8, t + 0.12); } break; } // the last of the windows, once
  }
}

/** Pumps: 0 dead, 0..1 warming, 1 running. Four voices that find their pace together. */
export class PumpVoice {
  /** Everything that runs, for whoever takes the voice down again. */
  readonly src: AudioScheduledSourceNode[] = [];
  private hum: OscillatorNode; private turn: OscillatorNode; private beat: OscillatorNode; private d: Record<'hum' | 'body' | 'thud' | 'wash' | 'fh' | 'ft' | 'fb', Dial>;
  constructor(ctx: BaseAudioContext, out: AudioNode) {
    const gain = (to: AudioNode, v = 0) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; }, osc = (t: OscillatorType, hz: number, to: AudioNode | AudioParam) => { const o = ctx.createOscillator(); o.type = t; o.frequency.value = hz; o.connect(to as AudioNode); o.start(); this.src.push(o); return o; }, noise = (rate: number) => { const s = bed(ctx, rate); this.src.push(s); return s; };
    const hum = gain(out), low = filter(ctx, 'lowpass', 460, 1.4), body = gain(out), iron = filter(ctx, 'lowpass', 190, 2), thud = gain(out), chop = gain(thud), wash = gain(out), swash = gain(wash, 0.6);
    low.connect(shaper(ctx, 0.2)).connect(hum); this.hum = osc('sawtooth', 50, low); this.turn = osc('sawtooth', 24, iron); iron.connect(body);
    noise(0.5).connect(filter(ctx, 'lowpass', 125, 1.6)).connect(chop); this.beat = osc('sine', 1.2, chop.gain); const hiss = gain(swash, 0.4); this.beat.connect(hiss.gain); noise(0.9).connect(filter(ctx, 'bandpass', 620, 0.7)).connect(hiss);
    const D = (p: AudioParam, t: number, step: number) => new Dial(ctx, p, t, step); this.d = { hum: D(hum.gain, 0.6, 0.004), body: D(body.gain, 0.6, 0.004), thud: D(thud.gain, 0.6, 0.01), wash: D(wash.gain, 0.8, 0.006), fh: D(this.hum.frequency, 0.5, 0.3), ft: D(this.turn.frequency, 0.5, 0.2), fb: D(this.beat.frequency, 0.5, 0.02) };
  }
  run(k: number) { const on = k > 0 ? 1 : 0, d = this.d; d.hum.to(on * (0.05 + 0.13 * k)); d.body.to(on * (0.10 + 0.42 * k)); d.thud.to(on * (0.5 + 2.2 * k)); d.wash.to(0.85 * k * k); d.fh.to(38 + 62 * k); d.ft.to(13 + 21 * k); d.fb.to(0.7 + 2.5 * k); }
}

const MAX = 9, EARSHOT = 60, STAGES = ['arrive', 'radio', 'cores', 'pumps', 'sluice', 'cross'], WARM = 90;
/** How near a sheet somebody has to pass, metres, and how long it hangs still again afterwards. */
const BRUSH = 1.25, STILL = 1.1;
interface Loop { spot: Spot; dial: Dial; at: Vec3; cut?: Dial }

/** Camp Endless has a bell and a dry trench of its own: Hill.ts. */
export class OakhavenSfx {
  private hill = false;
  /** For scripts/verify: the same sound on an OfflineAudioContext. */
  static readonly bench = { parishRecipe, PARISH_SOUNDS, PumpVoice };
  private ends: number[] = []; private sheets: { p: Vec3; at: number }[] = []; private falls: Loop | null = null; private flood: Loop | null = null; private pump: { v: PumpVoice; out: Dial; k: number; at: Vec3 } | null = null; private core: Loop | null = null;
  private seen = new Set<number>(); private fresh = true; private rang = false; private water = WATER_HIGH; private pour = 0; private coughT = 6; private loops: AudioNode[] = []; private src: AudioScheduledSourceNode[] = []; private stage = ''; private uses = new Map<number, Vec3>();
  constructor(private sfx: Sfx) {}

  /** With every WorldInit. rattles = where sheets of metal hang; without it every length of trench has one at its middle. */
  build(w: WorldInit, rattles?: readonly Vec3[]) {
    this.clear(); for (const s of this.src) { try { s.stop(); } catch { /* it already has */ } } for (const n of this.loops) n.disconnect(); this.src = []; this.loops = []; this.falls = this.flood = this.core = null; this.pump = null; this.seen.clear(); this.fresh = true; this.rang = false; this.water = WATER_HIGH; this.stage = ''; this.uses.clear();
    this.hill = w.map_id === 'endless'; for (const t of w.interacts) this.uses.set(t.id, t.p); this.sheets = (rattles ?? w.zones.filter(z => z.kind === 'trench').map(z => z.p)).map(p => ({ p, at: -9 }));
    const fire = w.landmarks.find(l => l.key === 'campfire'); if (fire) this.sfx.hearth.set(fire.p[0], fire.p[1] + 0.4, fire.p[2]); else this.sfx.hearth.set(0, 0.4, 0);
    const c = this.sfx.ctx, gain = (to: AudioNode) => { const g = c.createGain(); g.gain.value = 0; g.connect(to); return g; }, loop = (p: Vec3, ref: number, roll: number, to: AudioNode, tau: number): Loop & { g: GainNode } => { const spot = new Spot(c, to, ref, roll, 400), g = gain(spot.panner); spot.move(...p); this.loops.push(g, spot.panner); return { g, spot, at: p, dial: new Dial(c, g.gain, tau, 0.004) }; };
    // Kept, and stopped before the next world: a looping source that is only disconnected plays on for good.
    const keep = <T extends AudioScheduledSourceNode>(s: T) => { this.src.push(s); return s; }, noise = (rate: number) => keep(bed(c, rate));
    // The falls go straight to the master bus: they are what the zone drowns everything else with. Through the hill only the low end arrives.
    const fall = w.map_id === 'st_jude' ? undefined : w.zones.find(z => z.kind === 'waterfall'); if (fall) { const l = loop([fall.p[0], fall.p[1] + 1, fall.p[2]], 6, 1.25, this.sfx.bus.mix, 0.3), cut = filter(c, 'lowpass', 300, 0.5); cut.connect(l.g); noise(0.74).connect(filter(c, 'peaking', 190, 0.8, 8)).connect(cut); noise(1.17).connect(filter(c, 'highpass', 900, 0.5)).connect(cut); this.falls = { ...l, cut: new Dial(c, cut.frequency, 0.25, 40) }; }
    const gate = w.interacts.find(t => t.key === 'sluice'); if (gate) { const l = loop([gate.p[0] - 4, gate.p[1] - 2, gate.p[2] - 4], 11, 1.1, this.sfx.listener.getInput(), 0.7); noise(0.55).connect(filter(c, 'lowpass', 900, 0.6)).connect(l.g); noise(1.05).connect(filter(c, 'bandpass', 2300, 0.5)).connect(l.g); this.flood = l; }
    const pump = w.landmarks.find(l => l.key === 'pump'); if (pump) { const l = loop([pump.p[0], pump.p[1] + 0.9, pump.p[2]], 8, 1, this.sfx.listener.getInput(), 0.5); const v = new PumpVoice(c, l.g); this.src.push(...v.src); this.pump = { v, out: l.dial, k: 0, at: l.at }; }
    if (fall || gate || pump) { const l = loop([0, 0, 0], 2.2, 1.5, this.sfx.listener.getInput(), 0.25), o = keep(c.createOscillator()), o2 = keep(c.createOscillator()), slow = keep(c.createOscillator()), depth = gain(l.g); o.frequency.value = 100; o2.frequency.value = 151.3; o.type = o2.type = 'triangle'; slow.frequency.value = 1 / 1.9; depth.gain.value = 0.7; const dip = c.createGain(); dip.gain.value = 0.3; slow.connect(dip).connect(depth.gain); o.connect(depth); o2.connect(depth); for (const x of [o, o2, slow]) x.start(); this.core = l; this.loops.push(depth, dip); }
  }

  /** `bell`, `trap`, `core`, `trip`, `grab` and the sluice's `interact`; everything else is ignored. at = the player or monster it concerns, where the event has no place. */
  event(e: GameEvent, at: { x: number; y: number; z: number }): void {
    if (e.kind === 'bell') { if (this.hill) return; const m = this.sfx.listener.matrixWorld.elements, d = Math.hypot(e.p[0] - m[12], e.p[1] - m[13], e.p[2] - m[14]); this.sfx.lead(this.sfx.ctx.currentTime + d / SOUND, 3); this.play('bell', e.p, 0.5, d / SOUND); if (!this.rang) { this.rang = true; this.play('panes', [e.p[0], e.p[1] - 4, e.p[2]]); } }
    else if (e.kind === 'trap') this.play(e.what, e.p);
    else if (e.kind === 'core') this.play(`core_${e.what}`, [e.p[0], e.p[1] + 0.3, e.p[2]]);
    else if (e.kind === 'trip') this.play('thump', [at.x, at.y + 0.1, at.z]);
    else if (e.kind === 'grab') this.play('seize', [at.x, at.y + 1, at.z]);
    else if (e.kind === 'interact' && e.what === 'gate' && e.key === 'sluice') this.play('wheel', this.uses.get(e.id) ?? [at.x, at.y, at.z]);
  }

  /** A step in the water, `depth` metres of it over the feet: call it instead of the dry one. False = that is not water yet. at null = your own. */
  wade(depth: number, at: { x: number; y: number; z: number } | null): boolean {
    if (depth < 0.04) return false; const e = this.sfx.listener.matrixWorld.elements, k = Math.min(1, Math.max(0, (depth - WADE_FROM * 0.5) / (WADE_DEEP - WADE_FROM)));
    this.play('wade', at ? [at.x, at.y + depth, at.z] : [e[12], e[13] - 1.2, e[14]], k); return true;
  }

  /** Every frame of a match, with the ear. */
  update(s: Snapshot, pickups: readonly PickupSnap[], monsters: readonly MonsterPose[], ear: { x: number; y: number; z: number }, dt: number): void {
    const now = this.sfx.ctx.currentTime, near = (p: Vec3) => Math.hypot(p[0] - ear.x, p[1] - ear.y, p[2] - ear.z); this.sfx.night.update(monsters, ear.x, ear.y, ear.z);
    for (const p of pickups) if (p.kind === 'mag' && !this.seen.has(p.id)) { this.seen.add(p.id); if (!this.fresh) this.play('mag', p.p); } this.fresh = false; // what already lay there on joining is silent
    if (this.falls) { const inside = near(this.falls.at) < 11; this.falls.dial.to(1.5); this.falls.cut!.to(inside ? 9000 : ear.y < -1 ? 1300 : 260); }
    if (this.flood) { const w = s.env.water, rate = dt > 0 ? Math.max(0, this.water - w) / dt : 0; this.water = w; this.pour += (Math.min(1, rate / ((WATER_HIGH - WATER_LOW) / 20)) - this.pour) * Math.min(1, dt * 2.5); this.flood.dial.to(this.pour < 0.02 ? 0 : 1.25 * this.pour); }
    if (this.pump) this.machine(this.pump, s, dt);
    if (this.core) this.humming(this.core, s.players, pickups, near);
    if (this.sheets.length) { for (const m of monsters) this.brush(m.x, m.y, m.z, m.speed, now, ear); for (const p of s.players) if (p.connected && !p.dead && !p.vehicle) this.brush(p.p[0], p.p[1], p.p[2], Math.hypot(p.v[0], p.v[2]), now, ear); }
  }
  private machine(m: NonNullable<typeof this.pump>, s: Snapshot, dt: number) {
    const i = STAGES.indexOf(s.match.stage), warm = s.match.stage === 'pumps' ? 0.12 + 0.88 * Math.min(1, Math.max(0, 1 - s.match.timer / WARM)) : i > 3 ? 1 : 0;
    if (s.match.stage !== this.stage) { if (s.match.stage === 'pumps') this.play('cough', m.at); this.stage = s.match.stage; }
    m.k += (warm - m.k) * Math.min(1, dt * 0.8); if (m.k < 0.004) m.k = 0; m.out.to(m.k > 0 ? 0.6 : 0); m.v.run(m.k);
    if (warm > 0 && warm < 0.55 && (this.coughT -= dt) <= 0) { this.coughT = 7 + r() * 8; this.play('cough', m.at); }
  }
  /** The nearest core hums, lying there or in somebody's arms: that is how you find it in the dark. */
  private humming(l: Loop, players: readonly PlayerSnap[], pickups: readonly PickupSnap[], near: (p: Vec3) => number) {
    let best: Vec3 | null = null, d = 14; for (const p of pickups) if (p.kind === 'core') { const x = near(p.p); if (x < d) { d = x; best = p.p; } } for (const p of players) if (p.core) { const x = near(p.p); if (x < d) { d = x; best = p.p; } }
    if (best) l.spot.move(best[0], best[1] + 0.5, best[2]); l.dial.to(best ? 0.16 : 0);
  }
  private brush(x: number, y: number, z: number, speed: number, now: number, ear: { x: number; y: number; z: number }) {
    if (speed < 0.9) return; for (const h of this.sheets) { if (now - h.at < STILL || Math.abs(x - h.p[0]) > BRUSH || Math.abs(z - h.p[2]) > BRUSH || Math.abs(y - h.p[1]) > 2.6) continue; h.at = now; if (Math.hypot(h.p[0] - ear.x, h.p[2] - ear.z) < EARSHOT) this.play('rattle', [h.p[0], h.p[1], h.p[2]], Math.min(1, speed / 6)); }
  }

  private play(kind: ParishSound, p: Vec3, k = 0.5, late = 0) {
    if (!this.sfx.running) return; const c = this.sfx.ctx, now = c.currentTime; for (let i = this.ends.length - 1; i >= 0; i--) if (this.ends[i] <= now) this.ends.splice(i, 1);
    if (this.ends.length >= MAX && kind !== 'bell' && kind !== 'snap') return; this.ends.push(now + late + (kind === 'bell' ? 6 : 0.7));
    parishRecipe(this.sfx.synth, kind, (vol, ref) => { const s = new Spot(c, this.sfx.listener.getInput(), ref, kind === 'bell' ? 0.8 : 1.1, kind === 'bell' ? 900 : 160); s.move(p[0], p[1], p[2]); return this.sfx.synth.gain(vol, s.panner); }, k, late);
  }
  /** Leaving the match: machines and water stop. */
  clear() { for (const l of [this.falls, this.flood, this.core]) l?.dial.to(0, 0.1); this.pump?.out.to(0, 0.1); this.ends.length = 0; this.pour = 0; }
}
