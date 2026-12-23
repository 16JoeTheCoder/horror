// Quiet dread, for one pair of ears: the woods fall silent, and one small thing happens behind you. Everything here has a
// place in the world, so turning the head tells where it was, and that nothing is there.
// A borrowed phrase comes from VoiceBank's memory, is played once and let go.
import type * as THREE from 'three';
import type { Vec3 } from '../../../shared/protocol';
import type { Sfx } from './Sfx';
import { Dial, Spot, filter, noiseBuffer, type Synth } from './Synth';
import type { VoiceBank } from './VoiceBank';
import { whisper } from './Throat';

export type Scare = 'twig' | 'breath' | 'knock' | 'whisper' | 'steps';

const r = Math.random, rnd = (a: number, b: number) => a + r() * (b - a);
/** Time constants of the woods going quiet and coming back, and how long they hold their breath after the scare. */
const FALL = 0.42, RETURN = 1.1, HOLD = 0.8;
/** What is left of the woods in full silence: less than anyone hears, more than a mute button. */
const LEFT = 0.025;
/** The whisper: metres from the middle of the head, and how far you may turn towards it before it is gone. */
const NEAR = 0.4, TURN = Math.PI / 2, FACING = Math.cos(Math.PI / 6);
/** The follower: metres behind, seconds behind, and how long it keeps it up. */
const TRAIL = 2.4, LATE = 0.17, FOLLOW = 9;

/** Something is being moved. Metres within which it is heard at all, seconds of it, and how fast it goes. */
const HEARD = 40, HAUL = 5.5, PACE = 1.05;

interface Line { bus: GainNode; spot: Spot; /** Ends the sound for good at this context time. */ end: number }

export class Dread {
  private level = 0; private left = 0; private hold = 0; private woods: Dial; private lines: Line[] = [];
  private pos = { x: 0, y: 1.6, z: 0 }; private fx = 0; private fz = -1; private feetY = 0;
  private near: (Line & { pan: StereoPannerNode; ox: number; oy: number; oz: number; side: number; turned: number }) | null = null;
  private tail = { on: false, left: 0, side: 1, seen: 0, n: 0, x: 0, z: 0, dx: 0, dz: 0, stop: -1 };

  private haul: { path: readonly Vec3[]; wait: number; left: number; at: number; line: Line | null } | null = null;

  constructor(private sfx: Sfx, private bank: VoiceBank) {
    this.woods = new Dial(sfx.ctx, sfx.beds.gain, 0.06, 0.008);
    const warm = sfx.ctx.createPanner(); warm.panningModel = 'HRTF'; // the browser loads its ears when the first one is made: not in the middle of a scare
  }
  /** 0..1: how silent the woods are. Ducks wind, rain, insects, fire and score; never breath, steps, voices or monsters. */
  get hush(): number { return this.level; }
  /** Sounds and followers still alive, for tests. */
  get playing(): number { return this.lines.length + (this.tail.on ? 1 : 0); }

  /** The woods fall silent for at most `seconds`; 0 lets them back in. */
  silence(seconds: number): void { this.left = seconds > 0 ? seconds : 0; this.hold = 0; }

  /** side: -1 left, 1 right. It ends the silence. */
  scare(what: Scare, side: number): void {
    if (this.left > 0 || this.level > 0.3) this.hold = HOLD; this.left = 0; if (!this.sfx.running) return;
    const s = this.sfx.synth, k = side < 0 ? -1 : 1;
    switch (what) {
      case 'twig': { const a = rnd(2.1, 2.6), d = rnd(6, 10); this.play(a * k, d, this.feetY + 0.1, 0.8, 7, o => twig(s, o)); break; }
      case 'breath': this.play(rnd(2.6, 2.95) * k, 0.75, this.pos.y - 0.05, 0.5, 0.75, o => breath(s, o)); break;
      case 'knock': this.play(rnd(1.9, 2.7) * k, rnd(17, 23), this.feetY + 1.5, 0.42, 12, o => knock(s, o)); break;
      case 'whisper': this.whisper(k); break;
      case 'steps': { const t = this.tail; t.on = true; t.left = FOLLOW; t.side = k; t.seen = this.sfx.steps; t.n = 0; t.dx = -this.fx; t.dz = -this.fz; t.stop = -1; break; }
    }
  }

  /** `perch_drop`: the branch at p takes a weight off itself. One second later something lands under it. */
  bark(p: Vec3): void {
    if (!this.sfx.running) return; const s = this.sfx.synth;
    this.open(p[0], p[1], p[2], 1, 9, o => creak(s, o));
    this.open(p[0], Math.max(p[1] - 3.4, 0.2), p[2], 0.7, 7, o => { s.ticks(o, 12, 0.62, 900, 3400, 0.75, 4, 0.3); s.burst(o, 'bandpass', 2100, 900, 0.5, 0.1, 0.8, { delay: 0.35, attack: 0.12 }); return 1.05; });
  }

  /** `hoard`: somebody who lay there is taken elsewhere. Only for those who are near, never at once, and it could be anything. */
  drag(path: readonly Vec3[]): void { if (path.length && Math.hypot(path[0][0] - this.pos.x, path[0][2] - this.pos.z) < HEARD) this.haul = { path, wait: rnd(0.3, 2.2), left: HAUL, at: 0, line: null }; }
  private pull(dt: number) {
    const h = this.haul!; if (h.wait > 0) { h.wait -= dt; return; } if (!h.line) { if (this.level > 0.15) { if ((h.left -= dt) <= 0) this.haul = null; return; } const p = h.path[0]; if (!this.sfx.running || Math.hypot(p[0] - this.pos.x, p[2] - this.pos.z) > HEARD) { this.haul = null; return; } h.line = this.open(p[0], p[1] + 0.2, p[2], 0.5, 6, o => drag(this.sfx.synth, o, HAUL)); }
    h.at += dt * PACE; let d = h.at; for (let i = 1; i < h.path.length; i++) { const a = h.path[i - 1], b = h.path[i], n = Math.hypot(b[0] - a[0], b[2] - a[2]); if (d > n && i < h.path.length - 1) { d -= n; continue; } const k = n > 0 ? Math.min(1, d / n) : 1; h.line.spot.move(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k + 0.2, a[2] + (b[2] - a[2]) * k); break; }
    if (this.level > 0.5) { this.end(h.line, 0.05); this.haul = null; } else if (h.at > HAUL * PACE) this.haul = null; // it has heard the silence too
  }

  /** Every frame, after the camera is final. */
  update(dt: number, camera: THREE.Camera, feet: THREE.Vector3, moving: boolean): void {
    const m = camera.matrixWorld.elements, now = this.sfx.ctx.currentTime, h = Math.hypot(m[8], m[10]) || 1, fx = -m[8] / h, fz = -m[10] / h, was = this.near;
    if (was) was.turned += Math.atan2(this.fx * fz - this.fz * fx, this.fx * fx + this.fz * fz); // positive = to the right
    this.pos.x = m[12]; this.pos.y = m[13]; this.pos.z = m[14]; this.fx = fx; this.fz = fz; this.feetY = feet.y;

    if (this.left > 0) { this.left -= dt; this.level += (1 - this.level) * (1 - Math.exp(-dt / FALL)); }
    else if (this.hold > 0) this.hold -= dt;
    else if (this.level > 0) { this.level *= Math.exp(-dt / RETURN); if (this.level < 0.004) this.level = 0; }
    this.woods.to(1 - (1 - LEFT) * this.level);

    if (was) {
      const lx = -fz, lz = fx, d = Math.hypot(was.ox, was.oz), ahead = (was.ox * fx + was.oz * fz) / d;
      if (was.turned * was.side > TURN || ahead > FACING) { this.end(was, 0.008); this.near = null; }
      else { was.spot.move(this.pos.x + was.ox, this.pos.y + was.oy, this.pos.z + was.oz); was.pan.pan.setTargetAtTime((was.ox * lx + was.oz * lz) / d * 0.8, now, 0.01); }
    }
    if (this.haul) this.pull(dt); if (this.tail.on) this.follow(dt, feet, moving);
    for (let i = this.lines.length - 1; i >= 0; i--) if (now >= this.lines[i].end) { const l = this.lines[i]; this.lines.splice(i, 1); l.bus.disconnect(); l.spot.panner.disconnect(); if (this.near === l) { this.near.pan.disconnect(); this.near = null; } }
  }

  /** Leaving the match, or a new stage: silent at once, and the woods are back. */
  clear(): void {
    for (const l of [...this.lines]) this.end(l, 0.008); this.near = this.haul = null; this.tail.on = false;
    this.level = this.left = this.hold = 0; this.woods.to(1, 0.2);
  }

  /** Your own steps, once more, a moment later. It needs one step longer than you to notice that you have stopped. */
  private follow(dt: number, feet: THREE.Vector3, moving: boolean) {
    const t = this.tail, x = feet.x - t.x, z = feet.z - t.z, d = Math.hypot(x, z), first = t.x === 0 && t.z === 0; t.x = feet.x; t.z = feet.z; t.left -= dt;
    if (moving && !first && d > 0.004 && d < 1) { const k = 1 - Math.exp(-6 * dt); t.dx += (-x / d - t.dx) * k; t.dz += (-z / d - t.dz) * k; }
    if (moving) t.stop = -1; else if (t.n > 1 && t.stop < 0) t.stop = 0.3; // caught out
    if (this.sfx.steps !== t.seen) { t.seen = this.sfx.steps; if (t.left > 0) { t.n++; this.tread(feet, LATE, 1); } }
    if (t.stop > 0 && (t.stop -= dt) <= 0) { this.tread(feet, 0.05, 0.8); t.on = false; }
    if (t.left < 0) t.on = false;
  }
  private tread(feet: THREE.Vector3, late: number, vol: number) {
    if (!this.sfx.running) return; const t = this.tail, s = this.sfx.synth, k = 1 / (Math.hypot(t.dx, t.dz) || 1), bx = t.dx * k, bz = t.dz * k;
    this.open(feet.x + bx * TRAIL - bz * t.side * 0.5, feet.y + 0.05, feet.z + bz * TRAIL + bx * t.side * 0.5, 0.34 * vol, 2.4, o => {
      const f = rnd(0.85, 1.1); s.burst(o, 'bandpass', 330 * f, 140, 0.11, 1, 0.9, { delay: late }); s.tone(o, 'sine', 84 * f, 48, 0.09, 0.5, { delay: late }); s.ticks(o, 3, 0.09, 1300, 3000, 0.26, 2, late + 0.02); return late + 0.25;
    });
  }

  /** a = radians off the way you look, positive to the right; d = metres. */
  private play(a: number, d: number, y: number, vol: number, ref: number, make: (o: AudioNode) => number) {
    const c = Math.cos(a), s = Math.sin(a), x = this.fx * c - this.fz * s, z = this.fz * c + this.fx * s; this.open(this.pos.x + x * d, y, this.pos.z + z * d, vol, ref, make);
  }
  private open(x: number, y: number, z: number, vol: number, ref: number, make: (o: AudioNode) => number, to: AudioNode = this.sfx.listener.getInput()): Line {
    const c = this.sfx.ctx, spot = new Spot(c, to, ref, 1.1, 60), bus = this.sfx.synth.gain(vol, spot.panner); spot.panner.panningModel = 'HRTF'; spot.move(x, y, z);
    const l = { bus, spot, end: 0 }; l.end = c.currentTime + make(bus) + 0.1; this.lines.push(l); return l;
  }
  private end(l: Line, sec: number) {
    const t = this.sfx.ctx.currentTime, g = l.bus.gain, i = this.lines.indexOf(l), pan = this.near === l ? this.near.pan : null; if (i >= 0) this.lines.splice(i, 1);
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0, t + sec); setTimeout(() => { l.bus.disconnect(); l.spot.panner.disconnect(); pan?.disconnect(); }, sec * 1000 + 60);
  }

  /** Behind one ear. It stays there while you walk, not while you turn. */
  private whisper(side: number) {
    if (this.near) { this.end(this.near, 0.01); this.near = null; }
    // A head this close shadows the far ear more than the browser's own model, which knows no distance.
    const c = this.sfx.ctx, pan = c.createStereoPanner(), s = this.sfx.synth, a = 2.25 * side, ox = (this.fx * Math.cos(a) - this.fz * Math.sin(a)) * NEAR, oz = (this.fz * Math.cos(a) + this.fx * Math.sin(a)) * NEAR; pan.pan.value = Math.sin(a) * 0.8; pan.connect(this.sfx.listener.getInput());
    const said = this.bank.any(Math.floor(r() * 1e9)), l = this.open(this.pos.x + ox, this.pos.y - 0.03, this.pos.z + oz, said ? 0.32 : 0.85, NEAR, o => said ? murmur(s, o, said) : whisper(s, o, 0.25), pan);
    this.near = Object.assign(l, { pan, ox, oy: -0.03, oz, side, turned: 0 });
  }
}

/** A dry branch under a foot: two cracks, and the litter settling. */
function twig(s: Synth, o: AudioNode): number {
  const f = rnd(0.9, 1.15), b = rnd(0.07, 0.15); s.burst(o, 'highpass', 2600 * f, 1500, 0.014, 0.9); s.burst(o, 'bandpass', 1750 * f, 620, 0.05, 1.3, 1.1); s.tone(o, 'triangle', 640 * f, 330, 0.05, 0.6); s.tone(o, 'sine', 190, 110, 0.06, 0.4);
  s.burst(o, 'bandpass', 2300 * f, 900, 0.03, 0.7, 1.4, { delay: b }); s.ticks(o, 7, 0.4, 1400, 4200, 0.28, 3, b + 0.03); return 0.7;
}
/** Somebody has been holding it. In, and slowly out. */
function breath(s: Synth, o: AudioNode): number {
  s.burst(o, 'bandpass', 900, 1500, 0.55, 0.5, 1.1, { attack: 0.35 }); s.burst(o, 'bandpass', 3200, 3900, 0.5, 0.12, 1.4, { attack: 0.35 });
  s.burst(o, 'bandpass', 760, 420, 1.5, 0.95, 1.2, { delay: 0.72, attack: 0.3, hold: 0.2 }); s.burst(o, 'bandpass', 1900, 1200, 1.3, 0.3, 1.6, { delay: 0.74, attack: 0.25, hold: 0.15 }); s.ticks(o, 5, 0.8, 500, 1100, 0.14, 8, 0.95); return 2.4;
}
/** Three, slow, on wood. Nobody lives out there. */
function knock(s: Synth, o: AudioNode): number {
  let t = 0; const f = rnd(0.92, 1.08), far = s.gain(0.09, s.echo);
  for (let i = 0; i < 3; i++) { s.burst(o, 'bandpass', 780 * f, 380, 0.045, 1.3, 1.2, { delay: t }); s.tone(o, 'triangle', 205 * f, 168, 0.17, 0.85, { delay: t }); s.tone(o, 'triangle', 418 * f, 372, 0.08, 0.4, { delay: t }); s.tone(o, 'sine', 98 * f, 74, 0.16, 0.7, { delay: t }); s.burst(far, 'bandpass', 520, 300, 0.09, 1, 1, { delay: t }); t += rnd(0.78, 0.92); }
  return t;
}
/** Cloth and leaves over the ground, a pull at a time. Not a step in it. */
function drag(s: Synth, o: AudioNode, sec: number): number {
  let t = 0.05; while (t < sec - 0.8) { const len = rnd(0.55, 0.95), v = rnd(0.6, 1); s.burst(o, 'bandpass', 420, 290, len, 0.8 * v, 0.8, { delay: t, attack: len * 0.45 }); s.burst(o, 'bandpass', 1500, 1000, len * 0.9, 0.22 * v, 0.9, { delay: t + 0.04, attack: len * 0.5 }); s.ticks(o, 3, len, 1100, 2800, 0.12 * v, 3, t); if (r() < 0.25) s.tone(o, 'sine', 96, 58, 0.12, 0.35, { delay: t + len * 0.8 }); t += len + rnd(0.12, 0.6); } return sec;
}
/** Wood that has been bent for a while, let go. */
function creak(s: Synth, o: AudioNode): number {
  const f = rnd(0.9, 1.1); for (const [hz, to, at, v] of [[232, 330, 0, 0.32], [171, 236, 0.07, 0.3], [410, 295, 0.34, 0.2]]) s.tone(o, 'sawtooth', hz * f, to * f, 0.36, v * 0.6, { delay: at, attack: 0.06, hold: 0.06 });
  s.burst(o, 'bandpass', 1350 * f, 2100, 0.42, 0.5, 6, { attack: 0.1, hold: 0.05 }); s.ticks(o, 9, 0.5, 700, 2300, 0.8, 7); s.burst(o, 'bandpass', 1200, 480, 0.06, 1.2, 1.2, { delay: 0.5 }); s.tone(o, 'sine', 118, 62, 0.14, 0.7, { delay: 0.5 }); return 1;
}

/** Bands that carry the words, Hz. */
const BANDS = [260, 420, 640, 930, 1330, 1880, 2650, 3700, 5200];
/** Their own words without their voice: noise shaped by what each band of the phrase was doing, which is what whispering is. */
function murmur(s: Synth, o: AudioNode, said: AudioBuffer): number {
  const c = s.ctx, t = c.currentTime + 0.02, rate = 0.94, sec = said.duration / rate, src = c.createBufferSource(), air = c.createBufferSource(), sum = c.createGain(); src.buffer = said; src.playbackRate.value = rate; air.buffer = noiseBuffer(c); air.loop = true;
  sum.gain.value = 1.5; sum.connect(o); const own = filter(c, 'highpass', 2100); own.connect(s.gain(0.16, sum)); src.connect(own); // the consonants are really theirs
  BANDS.forEach((hz, i) => {
    const level = c.createWaveShaper(), slow = filter(c, 'lowpass', 26, 0.5), g = c.createGain(); level.curve = RECTIFY; g.gain.value = 0;
    src.connect(filter(c, 'bandpass', hz, 3.4)).connect(level).connect(slow).connect(g.gain); air.connect(filter(c, 'bandpass', hz * 1.06, 3.2)).connect(g).connect(s.gain(0.5 + 0.35 * i, sum));
  });
  src.start(t); air.start(t, r()); src.stop(t + sec); air.stop(t + sec + 0.12); return sec + 0.2;
}
const RECTIFY = new Float32Array(257).map((_, i) => Math.min(1, Math.abs(i / 128 - 1) * 3));
