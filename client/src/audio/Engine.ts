// The Camp Mule: batteries under the floor, so it does not roar. It whines, the gears grumble under it, the body rattles on every
// root, and it can be heard coming from exactly as far as the server says. Horn and crash are the loudest things it owns.
import type { GameEvent, VehicleSnap } from '../../../shared/protocol';
import { CART_MAX_SPEED } from '../../../shared/protocol';
import type { Sfx } from './Sfx';
import { Dial, Spot, type Synth, bed, filter, shaper } from './Synth';

const VOICES = 2, EAR = 70;
/** One cart's running gear on any context. `drive` sets it: speed 0..1, load -1..1 (pulling or braking), rough 0..1. */
export class EngineVoice {
  private a: OscillatorNode; private b: OscillatorNode; private g: OscillatorNode; private dials: Record<'pa' | 'pb' | 'pg' | 'whine' | 'gear' | 'tyre' | 'grit' | 'horn' | 'tone', Dial>;
  constructor(ctx: BaseAudioContext, out: AudioNode) {
    const gain = (to: AudioNode, v = 0) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; }, osc = (type: OscillatorType, hz: number, to: AudioNode, detune = 0) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = hz; o.detune.value = detune; o.connect(to); o.start(); return o; };
    const tone = filter(ctx, 'lowpass', 900, 1.2), whine = gain(tone), gear = gain(out), tyre = gain(out), grit = gain(out), horn = gain(out); tone.connect(out);
    this.a = osc('sawtooth', 90, whine); this.b = osc('triangle', 270, whine, 9); const teeth = filter(ctx, 'lowpass', 420, 3); teeth.connect(shaper(ctx, 0.3)).connect(gear); this.g = osc('square', 31, teeth, -6);
    bed(ctx, 0.6).connect(filter(ctx, 'bandpass', 240, 0.7)).connect(tyre); bed(ctx, 1.2).connect(filter(ctx, 'bandpass', 2600, 1.4)).connect(grit);
    const bell = filter(ctx, 'bandpass', 900, 0.8); bell.connect(shaper(ctx, 0.35)).connect(horn); const both = gain(bell, 0.5); osc('square', 349, both); osc('square', 440, both, 7); osc('sawtooth', 220, both, -5); // two trumpets, one of them out of tune
    const D = (p: AudioParam, tau: number, step: number) => new Dial(ctx, p, tau, step);
    this.dials = { pa: D(this.a.frequency, 0.07, 1.5), pb: D(this.b.frequency, 0.07, 3), pg: D(this.g.frequency, 0.07, 0.5), whine: D(whine.gain, 0.09, 0.003), gear: D(gear.gain, 0.09, 0.003), tyre: D(tyre.gain, 0.12, 0.003), grit: D(grit.gain, 0.06, 0.003), horn: D(horn.gain, 0.012, 0.01), tone: D(tone.frequency, 0.1, 25) };
  }
  drive(speed: number, load: number, rough: number, on: boolean, horn: boolean) {
    const s = Math.min(1.2, Math.abs(speed)), w = Math.abs(load), d = this.dials; d.pa.to(74 + 520 * s); d.pb.to((74 + 520 * s) * 3.01); d.pg.to(19 + 74 * s); d.tone.to(620 + 2400 * s + 900 * w);
    d.whine.to(on ? 0.05 + 0.14 * s + 0.12 * w : 0.10 * s); d.gear.to(0.20 * s + (on ? 0.09 * w : 0)); d.tyre.to(0.95 * s * s + 0.15 * s); d.grit.to(0.16 * s * rough); d.horn.to(horn ? 0.62 : 0);
  }
}
/** dv = what the crash took, m/s: a dull blow, sheet metal, glass, and everything loose in the back. */
export function crash(s: Synth, o: AudioNode, dv: number) {
  const k = Math.min(1, dv / 12), r = Math.random; s.tone(o, 'sine', 118, 30, 0.42, 2.2, { hold: 0.02 }); s.burst(o, 'lowpass', 2600, 140, 0.34, 2.8, 0.8, { hold: 0.02 });
  for (let i = 0; i < 5; i++) { const f = 210 + r() * 900; s.tone(o, i % 2 ? 'triangle' : 'square', f, f * 0.93, 0.18 + r() * 0.34, 0.15 * k + 0.04, { delay: r() * 0.05 }); } s.burst(o, 'bandpass', 2300, 900, 0.5, 0.5 * k, 1.6, { delay: 0.02 });
  s.ticks(o, 9 + Math.round(9 * k), 0.75, 1500, 5200, 0.5, 7, 0.07); s.burst(o, 'bandpass', 480, 260, 0.30, 0.35, 5, { delay: 0.38 + r() * 0.1 }); // something rolls away
}

export class EngineSfx {
  /** For scripts/verify: the same sound on an OfflineAudioContext. */
  static readonly bench = { EngineVoice, crash };
  private pool: { v: EngineVoice; spot: Spot; out: Dial; id: number; was: number; load: number }[] | null = null; private bump = 0;
  constructor(private sfx: Sfx) {}
  /** Every frame. Built with the first cart of a match; the nearest two are heard. */
  update(carts: readonly VehicleSnap[], x: number, y: number, z: number, dt: number): void {
    if (!this.pool) { if (!carts.length || !this.sfx.running) return; const c = this.sfx.ctx; this.pool = Array.from({ length: VOICES }, () => { const spot = new Spot(c, this.sfx.listener.getInput(), 5, 1.15, 140), g = c.createGain(); g.gain.value = 0; g.connect(spot.panner); return { v: new EngineVoice(c, g), spot, out: new Dial(c, g.gain, 0.12, 0.01), id: 0, was: 0, load: 0 }; }); }
    this.bump += dt; let n = 0;
    for (const p of this.pool) {
      let best: VehicleSnap | null = null, near = EAR; for (const c of carts) { const d = Math.hypot(c.p[0] - x, c.p[1] - y, c.p[2] - z); if (d < near && !this.pool.some((o, i) => i < n && o.id === c.id)) { near = d; best = c; } } n++;
      if (!best) { if (p.id) { p.id = 0; p.v.drive(0, 0, 0, false, false); } p.out.to(0); continue; }
      const fresh = p.id !== best.id; if (fresh) { p.id = best.id; p.was = best.speed; } const sp = best.speed / CART_MAX_SPEED, pull = dt > 0 ? (best.speed - p.was) / Math.max(dt, 0.01) / 6 : 0; p.was = best.speed; p.load += (Math.max(-1, Math.min(1, pull)) - p.load) * Math.min(1, dt * 6);
      p.spot.move(best.p[0], best.p[1] + 0.3, best.p[2], fresh); p.out.to(1); p.v.drive(sp, p.load, 0.55 + 0.45 * Math.sin(this.bump * 13) * Math.sin(this.bump * 5.3), best.seats[0] !== 0, best.horn);
    }
  }
  /** `vehicle_crash`, and somebody getting on or off (`interact` with what `seat`); everything else is ignored. */
  event(e: GameEvent, at: { x: number; y: number; z: number }): void {
    if (!this.sfx.running) return; const s = this.sfx.synth, open = (vol: number, ref: number, x: number, y: number, z: number) => { const p = new Spot(this.sfx.ctx, this.sfx.listener.getInput(), ref, 1, 160); p.move(x, y, z); return s.gain(vol, p.panner); };
    if (e.kind === 'vehicle_crash') { this.sfx.lead(this.sfx.ctx.currentTime, 0.8); crash(s, open(0.95, 12, ...e.p), e.dv); }
    else if (e.kind === 'interact' && e.what === 'seat') { const o = open(0.4, 3, at.x, at.y + 0.4, at.z); s.burst(o, 'lowpass', 420, 130, 0.13, 0.9); s.ticks(o, 4, 0.18, 600, 1500, 0.35, 7, 0.03); if (e.key !== 'out') s.burst(o, 'bandpass', 210, 330, 0.2, 0.3, 6, { delay: 0.05, attack: 0.05 }); } // springs
  }
  clear() { for (const p of this.pool ?? []) { p.id = 0; p.out.to(0, 0.05); p.v.drive(0, 0, 0, false, false); } }
}
