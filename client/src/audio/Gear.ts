// What you carry, hide in and set off, heard: the torch that is wound and hit, flares and grenades, lockers, the keypad of the dam, and
// what the clever ones do at a door. One-shots are recipes; the hiss of flares and the buzz of a dying torch are a few voices that are
// built once and only turned up and down.
import type { BreakableInit, GameEvent, PickupSnap, PlayerSnap, ThrowKind, WorldInit } from '../../../shared/protocol';
import type { Burning } from '../fx/Flare';
import type { Sfx } from './Sfx';
import { Dial, Spot, type Synth, bed, filter, shaper } from './Synth';
import { RING, deafness, ringing } from './Tinnitus';
import type { ZoneSfx } from './Zones';

export type GearSound = 'crank' | 'smack' | 'fail' | 'strike' | 'pin' | 'tap' | 'clink' | 'blast' | 'ring' | 'locker_in' | 'locker_out' | 'knuckles' | 'torn' | 'inside' | 'handle' | 'bang' | 'key' | 'granted' | 'tick';
export const GEAR_SOUNDS: readonly GearSound[] = ['crank', 'smack', 'fail', 'strike', 'pin', 'tap', 'clink', 'blast', 'ring', 'locker_in', 'locker_out', 'knuckles', 'torn', 'inside', 'handle', 'bang', 'key', 'granted', 'tick'];
const r = Math.random;

/** One sound, built from layers. k 0..1: how hard, how far (blast), how angry (handle), how afraid (inside). */
export function gearRecipe(s: Synth, kind: GearSound, out: (vol: number, ref: number) => AudioNode, k = 0.5) {
  const f = 0.95 + r() * 0.1;
  switch (kind) {
    case 'crank': { // four teeth of a ratchet and the little dynamo behind them
      const o = out(0.85, 3.5); for (let i = 0; i < 5; i++) { const t = i * 0.105 + r() * 0.012; s.burst(o, 'bandpass', (2500 + r() * 500) * f, 1700, 0.020, 0.9, 4, { delay: t }); s.tone(o, 'triangle', 760 * f, 690, 0.022, 0.30, { delay: t }); s.burst(o, 'bandpass', 700, 480, 0.03, 0.35, 2, { delay: t + 0.012 }); }
      s.tone(o, 'sawtooth', 210 * f, 290 * f, 0.54, 0.055, { attack: 0.08, hold: 0.3 }); s.tone(o, 'triangle', 420 * f, 580 * f, 0.54, 0.07, { attack: 0.08, hold: 0.3 }); break;
    }
    case 'smack': { const o = out(0.8, 5); s.burst(o, 'lowpass', 1500, 260, 0.06, 1); s.tone(o, 'triangle', 640 * f, 600, 0.13, 0.45); s.tone(o, 'sine', 1730 * f, 1690, 0.10, 0.18); s.tone(o, 'sine', 190, 90, 0.07, 0.8); s.ticks(o, 5, 0.12, 2200, 5200, 0.55, 8, 0.03); break; } // a palm on a tin tube with loose cells in it
    case 'fail': { const o = out(0.75, 3); s.tone(o, 'sawtooth', 100, 97, 0.7, 0.10, { hold: 0.25 }); s.burst(o, 'bandpass', 3300, 2500, 0.55, 0.30, 7, { hold: 0.15 }); s.ticks(o, 9, 0.6, 2600, 6400, 0.8, 9); s.tone(o, 'sine', 1900, 260, 0.5, 0.06, { delay: 0.15 }); break; }
    case 'strike': { // the cap across the head, twice, and it catches
      const o = out(0.7, 6); s.burst(o, 'bandpass', 2400 * f, 3600, 0.09, 0.7, 1.4, { attack: 0.02 }); s.burst(o, 'bandpass', 2200 * f, 3900, 0.10, 0.9, 1.3, { delay: 0.14, attack: 0.02 }); s.burst(o, 'highpass', 1500, 3200, 0.9, 0.9, 0.7, { delay: 0.23, attack: 0.03, hold: 0.12 }); s.burst(o, 'lowpass', 900, 260, 0.45, 0.8, 0.8, { delay: 0.23, attack: 0.02 }); s.ticks(o, 12, 0.7, 2500, 6500, 0.4, 6, 0.26); break;
    }
    case 'pin': { const o = out(0.55, 4); s.burst(o, 'bandpass', 3100, 2600, 0.018, 1, 5); s.tone(o, 'sine', 3650 * f, 3600, 0.10, 0.16); s.burst(o, 'bandpass', 2100, 1500, 0.025, 1, 3, { delay: 0.12 }); s.tone(o, 'sine', 2480 * f, 2440, 0.30, 0.22, { delay: 0.12 }); s.tone(o, 'sine', 5120 * f, 5060, 0.16, 0.08, { delay: 0.12 }); break; } // the lever flies off and rings
    case 'tap': { const o = out(0.4 + 0.5 * k, 4); s.tone(o, 'triangle', 520 * f, 430, 0.05, 0.7); s.burst(o, 'bandpass', 1300, 700, 0.04, 0.8, 1.6); break; }
    case 'clink': { const o = out(0.25 + 0.5 * k, 5); s.burst(o, 'bandpass', 2700 * f, 1900, 0.022, 1, 3); s.tone(o, 'sine', 1460 * f, 1430, 0.15, 0.36); s.tone(o, 'sine', 3320 * f, 3280, 0.09, 0.15); s.tone(o, 'sine', 210, 110, 0.05, 0.7); break; }
    case 'blast': { // k 0 beside you: a crack, a blow, and what comes down afterwards. k 1 far away: the ground, and then the valley
      const o = out(1, 22), near = 1 - k; s.burst(o, 'highpass', 3000, 1500, 0.03, 1.5 * near); s.burst(o, 'lowpass', 900 + 7000 * near * near, 90, 0.75, 2.0, 0.8, { hold: 0.05, attack: 0.002 + 0.02 * k }); s.tone(o, 'sine', 118 * f, 24, 0.95, 1.7, { hold: 0.05, attack: 0.002 + 0.015 * k }); s.tone(o, 'triangle', 66, 27, 0.6, 0.7, { hold: 0.06 }); s.burst(o, 'bandpass', 520, 130, 1.5, 0.55, 0.7, { delay: 0.08, attack: 0.06, hold: 0.15 });
      if (near > 0.3) { s.ticks(o, 26, 1.7, 500, 3600, 0.42 * near, 4, 0.35); for (let i = 0; i < 4; i++) s.tone(o, 'triangle', 300 + r() * 900, 280 + r() * 500, 0.16, 0.10 * near, { delay: 0.5 + r() * 1.1 }); }
      const a = s.gain(0.34, s.valley); s.burst(a, 'lowpass', 1400, 110, 0.35, 1.3, 0.8, { hold: 0.03 }); s.tone(a, 'sine', 95, 34, 0.4, 1.2, { hold: 0.03 }); break;
    }
    case 'ring': { // two hundred litres of something, hit: it booms, and what is in it moves
      const o = out(0.95, 10); s.burst(o, 'bandpass', 2300 * f, 1200, 0.03, 0.8, 1.4); for (const [hz, v, t] of [[92, 0.7, 0.8], [147, 0.6, 1.1], [233, 0.42, 0.95], [391, 0.26, 0.7], [688, 0.15, 0.45]]) s.tone(o, 'triangle', hz * f, hz * f * 0.985, t, v); s.burst(o, 'bandpass', 330, 210, 0.55, 0.35, 3, { delay: 0.10, attack: 0.14 }); break;
    }
    case 'locker_in': { const o = out(0.6, 5); s.tone(o, 'triangle', 540 * f, 820 * f, 0.20, 0.12, { attack: 0.04 }); s.burst(o, 'bandpass', 1500, 2300, 0.18, 0.25, 6, { attack: 0.05 }); s.burst(o, 'lowpass', 1500, 180, 0.13, 1, 0.8, { delay: 0.24 }); for (const [hz, v] of [[168, 0.6], [287, 0.45], [519, 0.3], [940, 0.16]]) s.tone(o, 'triangle', hz * f, hz * 0.97, 0.36, v, { delay: 0.24 }); s.burst(o, 'bandpass', 2600, 2100, 0.02, 0.8, 5, { delay: 0.30 }); break; }
    case 'locker_out': { const o = out(0.6, 5); s.burst(o, 'bandpass', 2500, 1900, 0.022, 1, 5); s.tone(o, 'triangle', 780 * f, 470 * f, 0.30, 0.14, { delay: 0.03, attack: 0.04 }); s.burst(o, 'bandpass', 2100, 1300, 0.26, 0.25, 6, { delay: 0.03, attack: 0.05 }); s.tone(o, 'triangle', 214 * f, 205, 0.32, 0.45, { delay: 0.30 }); s.burst(o, 'lowpass', 900, 220, 0.09, 0.7, 0.8, { delay: 0.30 }); break; }
    case 'knuckles': { // three, in no hurry, on the door in front of your face. Thin steel: the bone of each, the sheet it bends, and the box around you
      const o = out(0.9, 3); for (const [t, v] of [[0, 0.72], [0.92, 0.86], [1.90, 1]]) { s.burst(o, 'bandpass', 1900 * f, 1100, 0.014, 1.0 * v, 1.8, { delay: t }); for (const [hz, g, d] of [[87, 0.75, 0.42], [171, 0.7, 0.36], [298, 0.42, 0.28], [526, 0.24, 0.2], [963, 0.10, 0.12]]) s.tone(o, 'triangle', hz * f, hz * f * 0.985, d, g * v, { delay: t }); s.burst(o, 'lowpass', 420, 120, 0.09, 0.8 * v, 0.8, { delay: t }); s.ticks(o, 2, 0.09, 2600, 4200, 0.10 * v, 8, t + 0.03); }
      s.burst(o, 'bandpass', 1500, 2100, 0.5, 0.05, 7, { delay: 2.35, attack: 0.25 }); break; // a nail, resting on the paint
    }
    case 'torn': { // both hinges at once, a sheet of steel folds, and it lands somewhere behind the thing that did it
      const o = out(1, 11); s.burst(o, 'lowpass', 4200, 170, 0.30, 1.5, 0.8, { hold: 0.02 }); s.tone(o, 'sine', 128, 38, 0.30, 1.1); s.tone(o, 'sawtooth', 340 * f, 910 * f, 0.38, 0.22, { attack: 0.03, hold: 0.1 }); s.burst(o, 'bandpass', 1300, 2900, 0.40, 0.8, 5, { attack: 0.03 }); for (const [hz, v] of [[143, 0.7], [251, 0.55], [433, 0.42], [811, 0.28], [1390, 0.16]]) { s.tone(o, 'triangle', hz * f, hz * 0.96, 0.6, v); s.tone(o, 'triangle', hz * 1.08 * f, hz, 0.4, v * 0.6, { delay: 0.62 }); } s.burst(o, 'lowpass', 2000, 200, 0.14, 0.9, 0.8, { delay: 0.62 }); s.ticks(o, 12, 0.6, 1600, 5200, 0.6, 7, 0.1); break;
    }
    case 'inside': { // you try to breathe through your nose. Close, small, off the steel in front of your face
      const o = out(0.26 + 0.16 * k, 1), q = 1 - 0.4 * k; s.burst(o, 'bandpass', 1100, 1900, 0.62 * q, 0.55, 1.6, { attack: 0.28 * q }); s.burst(o, 'bandpass', 860, 520, 0.85 * q, 0.95, 1.4, { delay: 0.80 * q, attack: 0.16 * q, hold: 0.1 }); s.burst(o, 'bandpass', 330, 290, 0.5 * q, 0.25, 6, { delay: 0.84 * q, attack: 0.1 }); break;
    }
    case 'handle': { // k 0: it is tried. k 0.5: it is tried again, and the door moves. k 1: whoever is out there has stopped being polite
      const o = out(0.35 + 0.65 * k, 5 + 3 * k), n = 2 + Math.round(5 * k); let t = 0; for (let i = 0; i < n; i++) { s.burst(o, 'bandpass', (1700 + r() * 900) * f, 1300, 0.03, 0.7 + 0.4 * k, 4, { delay: t }); s.tone(o, 'triangle', (410 + r() * 90) * f, 380, 0.05, 0.4, { delay: t }); if (k > 0.3) { s.tone(o, 'triangle', 176 * f, 150, 0.13, 0.75 * k, { delay: t + 0.02 }); s.burst(o, 'lowpass', 720, 140, 0.10, 0.9 * k, 0.8, { delay: t + 0.02 }); } t += (0.21 - 0.12 * k) * (0.7 + 0.6 * r()); }
      if (k < 0.3) s.tone(o, 'triangle', 330 * f, 452 * f, 0.45, 0.10, { delay: 0.10, attack: 0.12 }); // slowly down, and slowly back
      if (k > 0.8) { s.tone(o, 'sine', 88, 36, 0.35, 1.2, { delay: t + 0.05 }); s.burst(o, 'lowpass', 1300, 110, 0.20, 1.2, 0.8, { delay: t + 0.05 }); s.ticks(o, 8, 0.25, 900, 3000, 0.7, 6, t + 0.06); } break;
    }
    case 'bang': { // on whatever stands about: look here
      const o = out(1, 13); for (const [t, v] of [[0, 1], [0.19 + r() * 0.05, 0.8], [0.45 + r() * 0.08, 1]]) { s.burst(o, 'lowpass', 2300, 150, 0.12, 1.1 * v, 0.8, { delay: t }); s.tone(o, 'sine', 122 * f, 46, 0.22, 1.0 * v, { delay: t }); for (const [hz, g] of [[196, 0.5], [331, 0.36], [577, 0.24]]) s.tone(o, 'triangle', hz * f, hz * 0.95, 0.24, g * v, { delay: t }); s.ticks(o, 3, 0.08, 1200, 3800, 0.5, 5, t + 0.01); } break;
    }
    case 'key': { const o = out(0.8, 2.5); s.tone(o, 'square', 1240, 1240, 0.060, 0.40, { hold: 0.045 }); s.burst(o, 'bandpass', 2600, 2000, 0.012, 0.7, 4); break; }
    case 'granted': { const o = out(0.55, 3); s.tone(o, 'square', 1240, 1240, 0.09, 0.36, { hold: 0.07 }); s.tone(o, 'square', 1660, 1660, 0.20, 0.36, { delay: 0.11, hold: 0.16 }); s.burst(o, 'lowpass', 1500, 260, 0.07, 1.6, 0.9, { delay: 0.34 }); break; }
    case 'tick': { const o = out(1, 2.6); s.ticks(o, 2 + Math.round(r() * 3), 0.16, 2800, 6200, 0.9, 9); s.burst(o, 'bandpass', 2900, 2700, 0.10 + 0.2 * r(), 0.16, 9); break; } // a torch that lies there and should have gone out by now
  }
}

const MAX = 12, HISS = 3, /** How near a lying torch has to be. */ BAIT = 11, SOUND = 343;
/** A blast rings within this many of its radii, a shriek within this many metres. A knock keeps everything else down for so long. */
const CLOSE = 1.7, SHRIEK = 8, HUSH = 5.5;

export class Gear {
  /** For scripts/verify: the same sound on an OfflineAudioContext. */
  static readonly bench = { gearRecipe, GEAR_SOUNDS, deafness, ringing, RING };
  private ends: number[] = []; private hiss: { spot: Spot; dial: Dial; on: boolean }[] = []; private buzz: Dial; private things = new Map<number, BreakableInit>(); private lockers = new Map<number, readonly number[]>();
  /** The reduced setting: the world still goes under, but slower, less deep, and the tone is a third as loud. */
  gentle = false;
  private rung = RING; private hit = 0; private hushed = 0; private inside = 0; private breathT = 0; private baitT = 1; private out = 0;

  constructor(private sfx: Sfx, private zones: ZoneSfx) {
    const c = sfx.ctx, to = sfx.listener.getInput(), burn = c.createGain(); bed(c, 1.31).connect(filter(c, 'highpass', 1700, 0.5)).connect(burn); bed(c, 0.62).connect(filter(c, 'bandpass', 420, 0.8)).connect(c.createGain()).connect(burn); burn.gain.value = 0.8;
    for (let i = 0; i < HISS; i++) { const spot = new Spot(c, to, 2.4, 1.25, 70), g = c.createGain(); g.gain.value = 0; burn.connect(g).connect(spot.panner); this.hiss.push({ spot, dial: new Dial(c, g.gain, 0.12, 0.008), on: false }); }
    const g = c.createGain(), o = c.createOscillator(), sharp = filter(c, 'bandpass', 2350, 3); g.gain.value = 0; o.type = 'sawtooth'; o.frequency.value = 100; o.connect(shaper(c, 0.6)).connect(sharp).connect(g).connect(to); o.start(); this.buzz = new Dial(c, g.gain, 0.08, 0.002);
  }
  /** With every WorldInit. */
  build(w: Pick<WorldInit, 'breakables' | 'interacts'>): void { this.clear(); this.things.clear(); this.lockers.clear(); for (const b of w.breakables) this.things.set(b.id, b); for (const t of w.interacts) if (t.kind === 'locker') this.lockers.set(t.id, t.p); }

  /** `torch`, `explosion`, `rattle`, `decoy`, a locker's `interact` and the blow that opens it, a drum that is hit. at = whoever it concerns, where the event has no place. */
  event(e: GameEvent, at: { x: number; y: number; z: number }, mine = false): void {
    switch (e.kind) {
      case 'torch': this.play(e.what, mine ? null : [at.x, at.y + 1.2, at.z], 0.5, 'near'); break;
      case 'explosion': { const m = this.sfx.listener.matrixWorld.elements, d = Math.hypot(e.p[0] - m[12], e.p[1] - m[13], e.p[2] - m[14]), k = Math.min(1, d / 60), now = this.sfx.ctx.currentTime; this.sfx.lead(now, 1.6); setTimeout(() => this.play('blast', e.p, k, 'loud'), d / SOUND * 1000);
        if (d < e.radius * CLOSE) this.deafen(); break; }
      case 'shriek': { const m = this.sfx.listener.matrixWorld.elements, d = Math.hypot(e.p[0] - m[12], e.p[1] + 1.6 - m[13], e.p[2] - m[14]); if (d < SHRIEK) this.deafen(1 - 0.4 * d / SHRIEK, 0.7); break; } // it is heard first
      case 'rattle': { const b = this.things.get(e.door); if (b) this.play('handle', [b.p[0], b.p[1] + 1, b.p[2]], (e.beat - 1) / 2, 'near'); break; }
      case 'decoy': this.play('bang', [e.p[0], e.p[1] + 0.7, e.p[2]]); break;
      case 'interact': if (e.what === 'locker') { const p = this.lockers.get(e.id) ?? [at.x, at.y + 1, at.z], now = this.sfx.ctx.currentTime;
        if (e.key === 'knock') { this.sfx.lead(now, HUSH); this.play('knuckles', p, 0.5, 'near'); if (mine) { this.hushed = HUSH; this.breathT = 2.6; } break; } // and then nothing. For as long as it likes
        if (e.key === 'found') { this.found = now; this.hushed = 0; this.sfx.lead(now, 1.8); this.play('torn', p, 1, 'loud'); break; }
        if (e.key === 'out' && now - this.found < 0.3) break; // nobody opened that door from the inside
        this.out = e.key === 'out' ? now : 0; this.play(e.key === 'out' ? 'locker_out' : 'locker_in', [p[0], p[1], p[2]], 0.5, 'near'); } break;
      case 'hit_impulse': if (e.by === 0 && this.out > 0 && this.sfx.ctx.currentTime - this.out < 0.12) { this.out = 0; this.sfx.lead(this.sfx.ctx.currentTime, 1.4); this.play('torn', e.p, 1, 'loud'); } break;
      case 'breakable_hit': if (this.things.get(e.id)?.kind === 'drum') this.play('ring', e.p); break;
    }
  }
  private found = -9;
  /** Too loud, too close: RING seconds of tinnitus. k = how bad, 0..1; late = seconds until it hits. One that is running is only ever made worse. */
  deafen(k = 1, late = 0): void {
    if (this.gentle) k *= 0.6; if (this.rung < 1 && this.hit >= k) return; this.rung = -late; this.hit = k; if (this.sfx.running) { if (late) setTimeout(() => ringing(this.sfx.synth, this.sfx.bus.mix, k, this.gentle), late * 1000); else ringing(this.sfx.synth, this.sfx.bus.mix, k, this.gentle); }
  }
  /** 0..1: how deaf you are right now. The picture may use it too. */
  get deaf() { return this.hit * deafness(this.rung); }
  /** From fx/Flare.ts. */
  thrown(kind: ThrowKind, p: { x: number; y: number; z: number }) { this.play(kind === 'flare' ? 'strike' : 'pin', [p.x, p.y, p.z], 0.5, 'near'); }
  bounce(kind: ThrowKind, p: { x: number; y: number; z: number }, speed: number) { this.play(kind === 'flare' ? 'tap' : 'clink', [p.x, p.y, p.z], Math.min(1, speed / 12)); }
  /** From ui/Keypad.ts. */
  key(last: boolean) { this.play(last ? 'granted' : 'key', null, 0.5, 'near'); }

  /** Every frame of a match, before `ZoneSfx.update`. beam = what the own torch gives right now. */
  update(me: PlayerSnap, beam: number, burning: readonly Burning[], pickups: readonly PickupSnap[], ear: { x: number; y: number; z: number }, dt: number): void {
    this.rung = Math.min(RING, this.rung + dt); this.hushed = Math.max(0, this.hushed - dt); const hid = me.locker !== 0, quiet = me.holding;
    // Your own breath fills the box. Stop it, and you hear what is standing outside.
    this.inside += ((hid ? quiet ? 0.45 : 1 : 0) - this.inside) * (1 - Math.exp(-(quiet ? 2.5 : 9) * dt)); this.zones.dull = Math.max(this.deaf, this.inside * 0.42);
    for (let i = 0; i < HISS; i++) { const h = this.hiss[i], b = burning[i]; if (b && b.k > 0.02) { h.spot.move(b.x, b.y, b.z, !h.on); h.on = true; h.dial.to(0.42 * b.k); } else if (h.on) { h.on = false; h.dial.to(0, 0.05); } }
    const sick = me.light && !me.dead && !me.downed && (me.fault !== 'none' || (me.charge < 0.16 && me.charge > 0)); this.buzz.to(sick ? 0.010 + 0.020 * (1 - beam) : 0);
    if (quiet) this.breathT = 1.4; else if (hid && me.breath < 0.95 && (this.breathT -= dt) <= 0) { const k = this.hushed > 0 ? 1 : me.fear; this.breathT = 3.3 - 1.5 * k + r() * 0.5; this.play('inside', null, k); }
    if ((this.baitT -= dt) <= 0) { let best: PickupSnap | null = null, d = BAIT; for (const p of pickups) if (p.kind === 'torch') { const x = Math.hypot(p.p[0] - ear.x, p.p[1] - ear.y, p.p[2] - ear.z); if (x < d) { d = x; best = p; } } this.baitT = best ? 0.7 + r() * 2.1 : 0.8; if (best) this.play('tick', best.p); }
  }

  private play(kind: GearSound, p: readonly number[] | null, k = 0.5, how: 'free' | 'near' | 'loud' = 'free') {
    if (!this.sfx.running) return; const c = this.sfx.ctx, now = c.currentTime; for (let i = this.ends.length - 1; i >= 0; i--) if (this.ends[i] <= now) this.ends.splice(i, 1);
    if (how === 'free' && this.ends.length >= MAX) return; this.ends.push(now + 0.7); const to = how === 'loud' && kind === 'blast' ? this.sfx.synth.loud : this.sfx.listener.getInput();
    gearRecipe(this.sfx.synth, kind, (vol, ref) => { if (!p) return this.sfx.synth.gain(vol, to); const s = new Spot(c, to, ref, kind === 'blast' ? 0.9 : 1.1, 220); s.move(p[0], p[1], p[2]); return this.sfx.synth.gain(vol, s.panner); }, k);
  }
  clear(): void { for (const h of this.hiss) { h.dial.to(0, 0.05); h.on = false; } this.buzz.to(0); this.ends.length = 0; this.inside = this.out = this.hushed = this.hit = 0; this.rung = RING; this.found = -9; this.zones.dull = 0; }
}
