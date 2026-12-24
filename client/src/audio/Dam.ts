// Blackwater, heard. The turbine hall is so loud that nobody hears a step in it; then somebody throws the breaker, for three seconds
// there is nothing at all, and after that you hear everything. Machines are a handful of voices that are built once and only turned
// up and down; whatever happens once is a recipe. Everything stands where the thing itself stands.
import type { BreakableSnap, GameEvent, PlayerSnap, Snapshot, Vec3, WorldInit } from '../../../shared/protocol';
import type { Sfx } from './Sfx';
import { Dial, Spot, type Synth, bed, filter, shaper } from './Synth';
import type { ZoneSfx } from './Zones';

export type DamSound = 'breaker' | 'alarm' | 'drip' | 'timber' | 'crack' | 'roar' | 'hit' | 'jolt' | 'stop' | 'shutter' | 'knock' | 'thud' | 'gust';
export const DAM_SOUNDS: readonly DamSound[] = ['breaker', 'alarm', 'drip', 'timber', 'crack', 'roar', 'hit', 'jolt', 'stop', 'shutter', 'knock', 'thud', 'gust'];
const r = Math.random;

/** One sound, built from layers. k 0..1: how fast what hits you is, how much the timbers already carry. */
export function damRecipe(s: Synth, kind: DamSound, out: (vol: number, ref: number) => AudioNode, k = 0.5) {
  const f = 0.94 + r() * 0.12;
  switch (kind) {
    case 'breaker': { const o = out(1, 16); s.burst(o, 'lowpass', 3200, 130, 0.17, 1.5, 0.8, { hold: 0.01 }); s.tone(o, 'sine', 104, 34, 0.30, 1.4); s.burst(o, 'bandpass', 2500, 1500, 0.03, 1, 3); s.tone(o, 'square', 100, 98, 0.10, 0.25); break; } // a hand's length of copper lets go
    case 'alarm': { // it was put there for people who are not here any more: one tired horn, and again
      const o = out(0.085, 14); for (const [t, hz] of [[0, 349], [0.62, 277]]) { s.tone(o, 'sawtooth', hz, hz * 0.992, 0.56, 0.42, { delay: t, attack: 0.05, hold: 0.36 }); s.tone(o, 'square', hz * 1.004, hz * 0.99, 0.56, 0.20, { delay: t, attack: 0.05, hold: 0.36 }); s.tone(o, 'triangle', hz * 2.01, hz * 2, 0.50, 0.24, { delay: t, attack: 0.05, hold: 0.3 }); } break;
    }
    case 'drip': { const o = out(0.45 + r() * 0.3, 3.5), hz = 900 + r() * 1100; s.tone(o, 'sine', hz, hz * 1.7, 0.05, 1, { attack: 0.004 }); s.burst(o, 'bandpass', hz * 2.4, hz * 2, 0.02, 0.4, 4); if (r() < 0.4) s.tone(o, 'sine', hz * 1.25, hz * 1.9, 0.04, 0.5, { delay: 0.11 + r() * 0.05, attack: 0.004 }); break; }
    case 'timber': { // sixty years of standing still, and it moved
      const o = out(0.34 + 0.5 * k, 7), n = 2 + Math.round(3 * k); let t = 0; for (let i = 0; i < n; i++) { const hz = (120 + r() * 90) * f, len = 0.22 + r() * 0.4; s.tone(o, 'sawtooth', hz, hz * (1.12 + r() * 0.3), len, 0.17, { delay: t, attack: len * 0.4 }); s.tone(o, 'triangle', hz * 2.43, hz * 2.9, len, 0.13, { delay: t, attack: len * 0.4 }); s.burst(o, 'bandpass', 900 * f, 1500, len, 0.30, 7, { delay: t, attack: len * 0.4 }); t += len * (0.7 + r() * 0.5); }
      s.burst(o, 'bandpass', 1400, 480, 0.07, 0.9 * (0.4 + k), 1.2, { delay: t }); s.tone(o, 'sine', 108, 58, 0.15, 0.7 * (0.4 + k), { delay: t }); s.ticks(o, 3 + Math.round(9 * k), 0.8, 1500, 4200, 0.28, 4, t); break; // and dirt runs out from under it
    }
    case 'crack': { const o = out(1, 13); let t = 0; for (let i = 0; i < 6; i++) { s.burst(o, 'bandpass', (1900 + r() * 900) * f, 520, 0.11, 1.2, 1, { delay: t }); s.tone(o, 'triangle', 190 + r() * 120, 120, 0.12, 0.8, { delay: t }); s.tone(o, 'sine', 96, 48, 0.17, 0.8, { delay: t }); s.ticks(o, 4, 0.12, 900, 3500, 0.7, 6, t); t += 0.24 - i * 0.022 + r() * 0.06; } s.burst(o, 'lowpass', 220, 420, 1.25, 0.9, 0.8, { attack: 0.8 }); break; }
    case 'roar': { // the hill comes in
      const o = out(1, 24); s.burst(o, 'lowpass', 2600, 120, 1.5, 1.8, 0.8, { hold: 0.25 }); s.burst(o, 'lowpass', 340, 60, 3.4, 1.7, 0.9, { hold: 0.7 }); s.tone(o, 'sine', 74, 24, 2.4, 1.5, { hold: 0.4 }); for (let i = 0; i < 13; i++) { const t = r() * 1.9, v = 1 - t * 0.4; s.burst(o, 'lowpass', 1500, 150, 0.14, v, 0.9, { delay: t }); s.tone(o, 'sine', 80 + r() * 60, 40, 0.16, 0.8 * v, { delay: t }); } s.ticks(o, 34, 3.4, 600, 3600, 0.45, 4, 0.5); s.burst(o, 'bandpass', 1900, 900, 3.0, 0.20, 0.6, { delay: 0.6, attack: 0.5, hold: 0.8 }); break;
    }
    case 'hit': { // k: how fast. Half a ton of trolley, and whatever stopped it
      const o = out(0.6 + 0.4 * k, 12); s.burst(o, 'lowpass', 2600, 150, 0.20, 1.4, 0.8, { hold: 0.01 }); s.tone(o, 'sine', 108, 36, 0.32, 1.3); for (const [hz, v] of [[214, 0.6], [371, 0.45], [598, 0.34], [1180, 0.2]]) s.tone(o, 'triangle', hz * f, hz * 0.97, 0.5 + 0.3 * k, v); s.ticks(o, 8, 0.4, 1500, 4600, 0.6, 7, 0.05); s.burst(o, 'bandpass', 1050, 480, 0.09, 0.8, 1.2, { delay: 0.16 }); break;
    }
    case 'jolt': { const o = out(0.55, 5); s.burst(o, 'bandpass', 900 * f, 420, 0.09, 1, 1.2); s.tone(o, 'sine', 86, 44, 0.20, 1); s.tone(o, 'triangle', 233 * f, 221, 0.35, 0.32); if (r() < 0.5) s.tone(o, 'sawtooth', 1180 * f, 1520 * f, 0.5, 0.05, { delay: 0.08, attack: 0.15 }); break; }
    case 'stop': { // the brake, the floor, and two bolts
      const o = out(0.95, 10); s.burst(o, 'bandpass', 2200, 1500, 0.5, 0.45, 4, { attack: 0.08, hold: 0.2 }); s.tone(o, 'sawtooth', 640, 300, 0.5, 0.10, { attack: 0.1 }); for (const [t, v] of [[0.46, 1], [0.92, 0.6], [1.10, 0.6]]) { s.burst(o, 'lowpass', 1700, 130, 0.17, 1.3 * v, 0.8, { delay: t }); s.tone(o, 'sine', 92, 34, 0.30, 1.3 * v, { delay: t }); s.tone(o, 'triangle', 187 * f, 178, 0.5, 0.45 * v, { delay: t }); } break;
    }
    case 'shutter': { // slats on a drum: a motor, forty joints going past, and the end of the way
      const o = out(0.7, 9); s.tone(o, 'sawtooth', 62, 74, 1.7, 0.18, { attack: 0.15, hold: 1.2 }); s.burst(o, 'bandpass', 520, 700, 1.7, 0.35, 1.5, { attack: 0.1, hold: 1.2 }); for (let i = 0; i < 21; i++) { const t = 0.08 + i * 0.076; s.burst(o, 'bandpass', (1500 + r() * 700) * f, 900, 0.035, 0.55, 2.4, { delay: t }); s.tone(o, 'triangle', 290 * f, 270, 0.04, 0.22, { delay: t }); } s.burst(o, 'lowpass', 1500, 140, 0.16, 1.3, 0.8, { delay: 1.72 }); s.tone(o, 'sine', 98, 40, 0.25, 1.1, { delay: 1.72 }); break;
    }
    case 'knock': { // from inside. Two, a pause, and one
      const o = out(0.42, 5); for (const [t, v] of [[0, 1], [0.34, 0.85], [1.25, 0.6]]) { s.burst(o, 'lowpass', 1100, 230, 0.06, 0.9 * v, 0.9, { delay: t }); for (const [hz, g] of [[158, 0.7], [263, 0.5], [447, 0.28]]) s.tone(o, 'triangle', hz * f, hz * 0.97, 0.22, g * v, { delay: t }); } break;
    }
    case 'thud': { const o = out(0.7, 12); s.tone(o, 'sine', 84, 30, 0.22, 1.1); s.burst(o, 'lowpass', 460, 90, 0.18, 1, 0.8); s.burst(o, 'bandpass', 1700, 500, 0.30, 0.25, 0.8, { delay: 0.05, attack: 0.02 }); break; }
    case 'gust': { const o = out(0.30, 1); s.burst(o, 'bandpass', 240, 520, 2.8, 1, 1.1, { attack: 1.1, hold: 0.4 }); s.burst(o, 'bandpass', 640, 980, 2.4, 0.22, 5, { delay: 0.3, attack: 1.0, hold: 0.3 }); break; } // it finds the railing and whistles on it
  }
}

/** The three machines: 0 still, 1 what they have run at since 1961. */
export class TurbineVoice {
  /** Everything that runs, for whoever takes the voice down again. */
  readonly src: AudioScheduledSourceNode[] = [];
  private d: Dial[]; private at: number[] = [0.50, 0.34, 0.075, 1.0, 0.24];
  constructor(ctx: BaseAudioContext, out: AudioNode) {
    const gain = (to: AudioNode, v = 0) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; }, osc = (t: OscillatorType, hz: number, to: AudioNode) => { const o = ctx.createOscillator(); o.type = t; o.frequency.value = hz; o.connect(to); o.start(); this.src.push(o); return o; }, noise = (rate: number) => { const s = bed(ctx, rate); this.src.push(s); return s; };
    const hum = gain(out), beat = gain(out), whine = gain(out), rush = gain(out), hiss = gain(out), low = filter(ctx, 'lowpass', 420, 1.1), iron = filter(ctx, 'lowpass', 150, 1.8), swell = gain(beat, 0.7);
    low.connect(shaper(ctx, 0.25)).connect(filter(ctx, 'highpass', 28, 0.7)).connect(hum); for (const hz of [49.3, 50.0, 50.9, 99.4]) osc('sawtooth', hz, gain(low, 0.42)); osc('sawtooth', 24.6, iron); osc('sawtooth', 25.1, iron); iron.connect(swell); osc('sine', 0.83, gain(swell.gain as unknown as AudioNode, 0.3)); // three rotors that never quite agree
    for (const [hz, v] of [[611, 1], [617, 0.8], [1228, 0.35], [1833, 0.18]]) osc('sine', hz, gain(whine, v)); noise(0.7).connect(filter(ctx, 'lowpass', 700, 0.6)).connect(filter(ctx, 'peaking', 210, 0.9, 7)).connect(rush); noise(1.21).connect(filter(ctx, 'bandpass', 2600, 0.5)).connect(hiss);
    this.d = [hum, beat, whine, rush, hiss].map(g => new Dial(ctx, g.gain, 0.4, 0.004));
  }
  run(k: number, tau?: number) { this.d.forEach((d, i) => d.to(this.at[i] * k, tau)); }
}

const MAX = 10, /** Nothing at all, and then how often the horn. */ NOTHING = 3, HORN = 4.6, /** How far from the hall that holds. */ ROUND = 45, /** Falling faster than this has only one end. */ FALLING = -10.5, LIFT = 35;
interface Loop { spot: Spot; dial: Dial; at: Vec3 }

export class DamSfx {
  /** For scripts/verify: the same sound on an OfflineAudioContext. */
  static readonly bench = { damRecipe, DAM_SOUNDS, TurbineVoice };
  private ends: number[] = []; private nodes: AudioNode[] = []; private src: AudioScheduledSourceNode[] = []; private hall: { v: TurbineVoice; dial: Dial; cut: Dial; at: Vec3; half: Vec3 } | null = null; private carts: { rumble: Loop; clank: Dial; pace: Dial; cut: Dial }[] = []; private cage: Loop | null = null; private wind: Dial | null = null;
  private ran = false; private gone = -1; private hornT = 0; private dripT = 2; private creakT = 9; private knockT = 14; private gustT = 3; private joltT = 1; private rising = false;
  private kinds = new Map<number, { kind: string; p: Vec3 }>(); private shut = new Map<number, boolean>(); private lost: Vec3[] = []; private props: Vec3[] = []; private bunks: { id: number; p: Vec3 }[] = []; private falls = new Map<number, { g: GainNode; spot: Spot; stop(at: number): void }>();
  constructor(private sfx: Sfx, private zones: ZoneSfx) {}

  /** With every WorldInit. */
  build(w: WorldInit): void {
    this.clear(); for (const s of this.src) { try { s.stop(); } catch { /* it already has */ } } for (const n of this.nodes) n.disconnect(); this.src = []; this.nodes = []; this.hall = this.cage = this.wind = null; this.carts = []; this.ran = false; this.gone = -1; this.kinds.clear(); this.shut.clear(); this.lost = []; this.props = []; this.bunks = [];
    const c = this.sfx.ctx, ear = this.sfx.listener.getInput(), gain = (to: AudioNode, v = 0) => { const g = c.createGain(); g.gain.value = v; g.connect(to); this.nodes.push(g); return g; }, loop = (p: Vec3, ref: number, roll: number, to: AudioNode, tau: number): Loop & { g: GainNode } => { const spot = new Spot(c, to, ref, roll, 260), g = gain(spot.panner); spot.move(...p); this.nodes.push(spot.panner); return { g, spot, at: p, dial: new Dial(c, g.gain, tau, 0.004) }; };
    // Kept, and stopped before the next world: a looping source that is only disconnected plays on for good.
    const keep = <T extends AudioScheduledSourceNode>(s: T) => { this.src.push(s); return s; }, noise = (rate: number) => keep(bed(c, rate)), lfo = () => keep(c.createOscillator());
    const own = w.map_id === 'st_jude'; // StJude.ts speaks for its doors and its boilers
    if (w.map_id !== 'endless' && !own) for (const b of w.breakables) { this.kinds.set(b.id, { kind: b.kind, p: b.p }); if (b.kind === 'support') this.props.push(b.p); } const morgue = w.zones.find(z => z.key === 'morgue');
    if (morgue) for (const t of w.interacts) if (t.kind === 'locker' && Math.abs(t.p[0] - morgue.p[0]) < morgue.half[0] && Math.abs(t.p[2] - morgue.p[2]) < morgue.half[2]) this.bunks.push({ id: t.id, p: t.p });
    // Straight to the master bus, past the rooms: it is what the hall drowns everything else with. Through a wall only its floor arrives.
    const hall = own ? undefined : w.zones.find(z => z.kind === 'turbine'), machines = w.landmarks.filter(l => l.key === 'turbine'); if (hall) {
      const cut = filter(c, 'lowpass', 240, 0.5), g = gain(cut); this.nodes.push(cut); for (const m of machines.length ? machines : [{ p: hall.p }]) { const s = new Spot(c, this.sfx.bus.mix, 7, 1.15, 260); s.move(m.p[0], m.p[1] + 1.4, m.p[2]); cut.connect(s.panner); this.nodes.push(s.panner); }
      const v = new TurbineVoice(c, g); this.src.push(...v.src); this.hall = { v, dial: new Dial(c, g.gain, 0.4, 0.004), cut: new Dial(c, cut.frequency, 0.25, 30), at: hall.p, half: hall.half };
    }
    if (w.zones.some(z => z.kind === 'dam')) { const g = gain(ear), swell = gain(g, 0.7), slow = lfo(), slow2 = lfo(); slow.frequency.value = 0.11; slow2.frequency.value = 0.27; slow.connect(gain(swell.gain as unknown as AudioNode, 0.25)); slow2.connect(gain(swell.gain as unknown as AudioNode, 0.14)); slow.start(); slow2.start(); noise(0.46).connect(filter(c, 'bandpass', 310, 0.6)).connect(swell); noise(0.9).connect(filter(c, 'bandpass', 880, 3)).connect(gain(swell, 0.35)); this.wind = new Dial(c, g.gain, 0.8, 0.005); }
    for (const line of w.rails) { const l = loop(line[0], 5, 1.1, ear, 0.15), body = filter(c, 'lowpass', 190, 1.2), clank = gain(l.g), knock = gain(clank, 0), pace = lfo(); noise(0.5).connect(body).connect(gain(l.g, 1.3)); noise(0.8).connect(filter(c, 'bandpass', 1250, 1.6)).connect(knock); pace.type = 'sawtooth'; pace.frequency.value = 1; const sharp = shaper(c, 0.8); pace.connect(sharp).connect(gain(knock.gain as unknown as AudioNode, 0.5)); pace.start(); this.carts.push({ rumble: l, clank: new Dial(c, clank.gain, 0.15, 0.01), pace: new Dial(c, pace.frequency, 0.12, 0.05), cut: new Dial(c, body.frequency, 0.2, 8) }); }
    const lift = w.landmarks.find(l => l.key === 'lift'); if (lift) { const l = loop([lift.p[0], lift.p[1] + 2.6, lift.p[2]], 5, 1.05, ear, 0.5), grind = gain(l.g, 0.55), sway = lfo(), motor = filter(c, 'lowpass', 260, 1.2), squeal = gain(l.g, 0.02), whee = filter(c, 'bandpass', 1650, 9); noise(0.66).connect(filter(c, 'bandpass', 420, 0.7)).connect(grind); noise(1.1).connect(whee).connect(gain(squeal, 5)); sway.frequency.value = 0.31; sway.connect(gain(whee.frequency as unknown as AudioNode, 340)); sway.connect(gain(grind.gain as unknown as AudioNode, 0.2)); sway.start(); for (const hz of [36.5, 73.4]) { const o = lfo(); o.type = 'sawtooth'; o.frequency.value = hz; o.connect(motor); o.start(); } motor.connect(gain(l.g, 0.30)); this.cage = l; }
  }

  /** `collapse`, `trolley_hit`, `player_downed`, `player_died`, and timbers that break; everything else is ignored. */
  event(e: GameEvent): void {
    if (e.kind === 'collapse') { this.sfx.lead(this.sfx.ctx.currentTime, e.done ? 3.2 : 1.3); this.play(e.done ? 'roar' : 'crack', [e.p[0], e.p[1] + 1.5, e.p[2]], 1, true); }
    else if (e.kind === 'trolley_hit') { this.play('hit', e.p, Math.min(1, e.v / 9), true); if (e.target) this.play('thud', e.p, 1, true); }
    else if (e.kind === 'breakable_hit' && e.broken && this.kinds.get(e.id)?.kind === 'support') { this.lost.push(this.kinds.get(e.id)!.p); this.creakT = Math.min(this.creakT, 0.9); }
    else if (e.kind === 'player_downed' || e.kind === 'player_died') this.land(e.target);
  }
  /** The full list, whenever the server sends one: shutters say so when they move. */
  sync(list: readonly BreakableSnap[]): void { for (const b of list) { const k = this.kinds.get(b.id); if (k?.kind !== 'shutter') continue; const was = this.shut.get(b.id); this.shut.set(b.id, b.on); if (was !== undefined && was !== b.on) this.play('shutter', [k.p[0], k.p[1] + 1.3, k.p[2]], 0.5, true); } }

  /** Every frame of a match, before `ZoneSfx.update`: that one learns here whether the hall stands still. */
  update(s: Snapshot, ear: { x: number; y: number; z: number }, dt: number): void {
    const here = this.zones.here, on = s.env.turbines; if (this.hall) this.machines(this.hall, on, s, ear, dt);
    if (this.wind) { const out = here?.kind === 'dam' && here.key === 'crest'; this.wind.to(out ? 0.30 : 0); if (out && (this.gustT -= dt) <= 0) { this.gustT = 4 + r() * 6; const a = r() * 6.283; this.play('gust', [ear.x + Math.cos(a) * 3, ear.y + 1, ear.z + Math.sin(a) * 3]); } }
    if (here?.kind === 'mine') this.below(ear, dt);
    if (this.bunks.length && here?.key === 'morgue' && (this.knockT -= dt) <= 0) { this.knockT = 17 + r() * 24; const b = this.bunks[Math.floor(r() * this.bunks.length)]; if (!s.players.some(p => p.locker === b.id)) this.play('knock', b.p); }
    for (let i = 0; i < this.carts.length; i++) { const c = this.carts[i], t = s.trolleys[i]; if (!t) continue; const v = Math.abs(t.v), k = Math.min(1, v / 9); if (v > 0.05) c.rumble.spot.move(t.p[0], t.p[1] + 0.3, t.p[2]); c.rumble.dial.to(v < 0.12 ? 0 : 0.35 + 1.1 * k); c.clank.to(0.25 + 0.9 * k); c.pace.to(Math.max(0.6, v / 1.3)); c.cut.to(130 + 340 * k); }
    if (this.cage) this.lift(this.cage, s.env.lift, dt);
    for (const p of s.players) this.fall(p); for (const [id, f] of this.falls) if (!s.players.some(p => p.id === id)) { f.stop(0.1); this.falls.delete(id); }
  }
  private machines(h: NonNullable<typeof this.hall>, on: boolean, s: Snapshot, ear: { x: number; y: number; z: number }, dt: number) {
    const inside = Math.abs(ear.x - h.at[0]) < h.half[0] && Math.abs(ear.z - h.at[2]) < h.half[2] && Math.abs(ear.y - h.at[1]) < h.half[1] + 1, far = Math.hypot(ear.x - h.at[0], ear.z - h.at[2]);
    h.v.run(on ? 1 : 0, on ? 1.2 : 0.015); h.dial.to(on ? 0.46 : 0, on ? 0.4 : 0.015); h.cut.to(inside ? 7000 : far < 16 ? 900 : 220); this.sfx.drowned = on && inside; this.zones.still = !on;
    if (this.ran && !on && this.gone < 0) { this.gone = 0; this.hornT = 0; if (far < ROUND && this.sfx.running) damRecipe(this.sfx.synth, 'breaker', vol => this.sfx.synth.gain(vol * 0.8, this.sfx.bus.mix)); } if (on) this.gone = -1; this.ran = on; if (this.gone < 0) { this.zones.mute = false; return; }
    this.gone += dt; this.zones.mute = far < ROUND && this.gone > 0.22 && this.gone < 0.22 + NOTHING; // the blow itself is still heard
    if (this.gone > 0.4 + NOTHING && s.match.stage === 'mine' && far < 90 && (this.hornT -= dt) <= 0) { this.hornT = HORN; this.play('alarm', [h.at[0], h.at[1] + 2, h.at[2] - h.half[2]], 0.5, true); }
  }
  /** Water finds its way, and the timbers say how they are. Each one that is gone leaves more to those that still stand. */
  private below(ear: { x: number; y: number; z: number }, dt: number) {
    if ((this.dripT -= dt) <= 0) { this.dripT = 0.9 + r() * 4.2; const a = r() * 6.283, d = 2 + r() * 9; this.play('drip', [ear.x + Math.cos(a) * d, ear.y - 1.4, ear.z + Math.sin(a) * d]); }
    if ((this.creakT -= dt) > 0) return; let gone = 0; for (const p of this.lost) if (Math.hypot(p[0] - ear.x, p[2] - ear.z) < 26) gone++; this.creakT = (9 + r() * 15) / (1 + 1.8 * gone); let at: Vec3 | null = null, d = 24; for (const p of this.props) { const x = Math.hypot(p[0] - ear.x, p[2] - ear.z) * (0.6 + r() * 0.8); if (x < d) { d = x; at = p; } }
    const a = r() * 6.283; this.play('timber', at ? [at[0], at[1] + 2.4, at[2]] : [ear.x + Math.cos(a) * 5, ear.y + 1, ear.z + Math.sin(a) * 5], Math.min(1, 0.15 + 0.35 * gone));
  }
  private lift(l: Loop, left: number, dt: number) {
    const up = left >= 0; if (up !== this.rising) { this.rising = up; this.joltT = 0.6; l.dial.to(up ? 0.9 : 0, up ? 0.5 : 0.05); this.play(up ? 'jolt' : 'stop', l.at, 1, true); } if (!up || (this.joltT -= dt) > 0) return;
    this.joltT = (1.6 + r() * 3.2) * (0.6 + 0.4 * left / LIFT); this.play('jolt', [l.at[0] + (r() - 0.5) * 3, l.at[1] - r() * 2, l.at[2] + (r() - 0.5) * 3]); // rougher the nearer it gets
  }
  /** Somebody goes over the edge. It gets smaller, and then it stops. */
  private fall(p: PlayerSnap) {
    const f = this.falls.get(p.id); if (p.v[1] > -2) this.fell.delete(p.id); if (f) { f.spot.move(p.p[0], p.p[1] + 1.4, p.p[2]); if (p.dead || p.downed) this.land(p.id); else if (p.v[1] > -2 || !p.connected) { f.stop(0.12); this.falls.delete(p.id); } return; }
    if (!(p.v[1] < FALLING) || this.fell.has(p.id) || p.dead || p.downed || p.vehicle || p.grabbed_by || !p.connected || !this.sfx.running) return;
    const c = this.sfx.ctx, t = c.currentTime, spot = new Spot(c, this.sfx.listener.getInput(), 7, 1.0, 220), g = c.createGain(), voice = c.createOscillator(), rough = c.createOscillator(), depth = c.createGain(), hz = 330 + (p.char_id % 5) * 42, src: OscillatorNode[] = [voice, rough]; spot.move(p.p[0], p.p[1] + 1.4, p.p[2]);
    voice.type = 'sawtooth'; voice.frequency.setValueAtTime(hz * 0.8, t); voice.frequency.exponentialRampToValueAtTime(hz * 1.55, t + 0.16); voice.frequency.exponentialRampToValueAtTime(hz * 0.95, t + 2.6); rough.frequency.value = 31; depth.gain.value = hz * 0.05; rough.connect(depth).connect(voice.frequency);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.75, t + 0.07); const mouth = c.createGain(); mouth.gain.value = 0.8; for (const [form, q, v] of [[860, 5, 1], [1350, 6, 0.7], [2900, 7, 0.4]]) { const b = c.createGain(); b.gain.value = v; voice.connect(filter(c, 'bandpass', form, q)).connect(b).connect(mouth); } mouth.connect(shaper(c, 0.3)).connect(g).connect(spot.panner); for (const o of src) o.start(t);
    this.falls.set(p.id, { g, spot, stop: sec => { const now = c.currentTime; g.gain.cancelScheduledValues(now); g.gain.setValueAtTime(g.gain.value, now); g.gain.linearRampToValueAtTime(0, now + sec); for (const o of src) o.stop(now + sec + 0.02); voice.onended = () => { g.disconnect(); spot.panner.disconnect(); }; } });
  }

  /** Cut off in the middle, and a moment later the ground. Not again before they stand somewhere. */
  private land(id: number) { const f = this.falls.get(id); if (!f) return; f.stop(0.012); this.falls.delete(id); this.fell.add(id); const p = f.spot.panner; this.play('thud', [p.positionX.value, p.positionY.value, p.positionZ.value], 1, true, 0.1); }
  private fell = new Set<number>();

  private play(kind: DamSound, p: Vec3 | number[], k = 0.5, must = false, late = 0) {
    if (!this.sfx.running) return; const c = this.sfx.ctx, now = c.currentTime; for (let i = this.ends.length - 1; i >= 0; i--) if (this.ends[i] <= now) this.ends.splice(i, 1); if (!must && this.ends.length >= MAX) return; this.ends.push(now + 1);
    const go = () => damRecipe(this.sfx.synth, kind, (vol, ref) => { const s = new Spot(c, this.sfx.listener.getInput(), ref, kind === 'alarm' ? 0.8 : 1.1, 260); s.move(p[0], p[1], p[2]); return this.sfx.synth.gain(vol, s.panner); }, k); if (late) setTimeout(go, late * 1000); else go();
  }
  /** Leaving the match: the machines stop. */
  clear(): void {
    if (this.hall) { this.hall.v.run(0, 0.05); this.hall.dial.to(0, 0.05); } this.wind?.to(0, 0.1); this.cage?.dial.to(0, 0.05); for (const c of this.carts) c.rumble.dial.to(0, 0.05); for (const f of this.falls.values()) f.stop(0.03); this.falls.clear(); this.fell.clear();
    this.ends.length = 0; this.ran = this.rising = false; this.gone = -1; this.sfx.drowned = false; this.zones.still = this.zones.mute = false; this.knockT = 14; this.creakT = 9;
  }
}
