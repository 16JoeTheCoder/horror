// The hosts, heard. At most 8 sounds at once, nearest first, and quiet by default: while a scream or a slam carries
// the scene, the small noises wait.
import type * as THREE from 'three';
import type { EnemyKind, EnemyState, GameEvent } from '../../../shared/protocol';
import { isArchetype } from '../../../shared/monsters';
import type { MonsterPose } from '../net/MonsterPose';
import type { Sfx } from './Sfx';
import { Spot } from './Synth';
import * as throat from './Throat';

const MAX = 8, AMBIENT = 3, STEPS = 2;
/** Ambient sounds give way to tells, tells to blows, blows to the one sound that carries the scene. */
const enum P { ambient, tell, blow, lead }
interface Voice { id: number; g: GainNode; spot: Spot | null; pan: StereoPannerNode | null; vol: number; end: number; prio: P; d: number; step: boolean }
interface Mind { kind: EnemyKind; state: EnemyState; stride: number; next: number; quiet: number; run: number; x: number; y: number; z: number; masked: boolean }
/** Metres at which each host's own small noises stop being worth a voice. */
/** The haunters of CS15 are heard through horror/Haunters.ts. */
const EARSHOT: Partial<Record<EnemyKind, number>> = { shrieker: 0, lurker: 13, mimic: 12, crawler: 18, brute: 42, matriarch: 50, abomination: 50 };
const STRIDE: Partial<Record<EnemyKind, number>> = { crawler: 0.95, brute: 1.55 };
/** Boss.ts speaks for these two. Here they only flinch. */
const mute = (k: EnemyKind | undefined) => k === 'matriarch' || k === 'abomination' || (!!k && isArchetype(k));

export class MonsterSfx {
  private voices: Voice[] = []; private minds = new Map<number, Mind>();
  private ear = { x: 0, y: 0, z: 0 }; private run = 0; private leadEnd = 0; private whisperEnd = 0;
  constructor(private sfx: Sfx) {}
  /** Sounds playing now, for tests. */
  get playing() { return this.voices.length; }

  /** Every frame, after the camera is final. listener = the camera's position. */
  update(poses: readonly MonsterPose[], listener: THREE.Vector3, dt: number): void {
    const now = this.sfx.ctx.currentTime, on = this.sfx.running; this.ear.x = listener.x; this.ear.y = listener.y; this.ear.z = listener.z; this.run++; this.reap(now);
    let best: Mind | null = null, bestId = 0, bestD = Infinity;
    for (let i = 0; i < poses.length; i++) {
      const p = poses[i]; let m = this.minds.get(p.id);
      if (!m) { m = { kind: p.kind, state: p.state, stride: 0, next: 1 + Math.random() * 5, quiet: 0, run: 0, x: 0, y: 0, z: 0, masked: false }; this.minds.set(p.id, m); }
      m.kind = p.kind; m.run = this.run; m.x = p.x; m.y = p.y; m.z = p.z; m.masked = p.kind === 'mimic' && (p.phase === 1 || p.phase === 6); m.quiet -= dt;
      const d = this.dist(p.x, p.y, p.z);
      for (const v of this.voices) if (v.id === p.id) { v.d = d; v.spot?.move(p.x, p.y + 1, p.z); }
      if (p.state !== m.state) { m.state = p.state; if (on && !m.masked && !mute(p.kind)) this.turn(p, d); }
      if (m.masked || mute(p.kind) || p.state === 'dead' || d > (EARSHOT[p.kind] ?? 0)) { m.stride = 0; continue; }
      const step = STRIDE[p.kind]; if (step) m.stride += p.speed * dt; m.next -= dt;
      if (((step && m.stride > step) || m.next <= 0) && d < bestD) { best = m; bestId = p.id; bestD = d; }
      if (step && m.stride > step * 2) m.stride = step; // had to wait for a nearer one: keep the beat, do not hoard steps
    }
    if (best && on && !this.sfx.drowned) this.murmur(best, bestId, bestD, now);
    if ((this.run & 63) === 0) this.minds.forEach(this.forget);
  }
  private forget = (m: Mind, id: number) => { if (m.run !== this.run) this.minds.delete(id); };

  /** One ambient sound for the nearest host that has something to say. One per frame at most. */
  private murmur(m: Mind, id: number, d: number, now: number) {
    const s = this.sfx.synth, step = STRIDE[m.kind], walked = !!step && m.stride > step; if (walked) m.stride = 0; else m.next = this.pause(m.kind);
    let n = 0, steps = 0; for (const v of this.voices) { if (v.prio === P.ambient) n++; if (v.step) steps++; }
    const heavy = walked && m.kind !== 'crawler'; // a warning, so it may join the small noises, but a crowd of brutes is not a drum roll
    if ((heavy ? steps >= STEPS : n >= AMBIENT) || (now < this.leadEnd && d > 4)) return;
    switch (m.kind) {
      case 'crawler': { const o = this.open(id, m, d, walked ? 0.42 : 0.6, 3, P.ambient); if (o) this.close(o, walked ? throat.claws(s, o.g) : throat.clicks(s, o.g)); break; }
      case 'lurker': {
        if ((m.state !== 'stalk' && m.state !== 'idle') || now < this.whisperEnd) break;
        // Not at the monster: at your ear, on the side it is on.
        const e = this.sfx.listener.matrixWorld.elements, side = (m.x - this.ear.x) * e[0] + (m.z - this.ear.z) * e[2] >= 0 ? 1 : -1;
        const o = this.open(id, m, d, 0.14 + 0.32 * (1 - d / EARSHOT.lurker!), 0, P.ambient, side * 0.88); if (o) { this.close(o, throat.whisper(s, o.g, 0.7)); this.whisperEnd = o.end + 1.5; } break;
      }
      case 'mimic': { const o = this.open(id, m, d, 0.4, 3, P.ambient); if (o) this.close(o, throat.radio(s, o.g)); break; }
      case 'shrieker': break;
      default: { const o = this.open(id, m, d, walked ? 0.36 : 0.32, walked ? 7 : 6, walked ? P.tell : P.ambient); if (o) { o.step = walked; this.close(o, walked ? throat.stomp(s, o.g) : throat.timber(s, o.g, false)); } }
    }
  }
  private pause(k: EnemyKind) { const r = Math.random(); return k === 'lurker' ? 5 + r * 7 : k === 'mimic' ? 4 + r * 5 : k === 'crawler' ? 1.6 + r * 4 : 2.5 + r * 5; }
  /** A host changed what it is doing: some of those moments are warnings. */
  private turn(p: MonsterPose, d: number) {
    const s = this.sfx.synth;
    if (p.state === 'windup' && d < 40) { const o = this.open(p.id, p, d, p.kind === 'shrieker' ? 0.9 : 0.6, p.kind === 'shrieker' ? 8 : 4, P.tell); if (o) this.close(o, throat.windup(s, o.g, p.kind)); }
    else if (p.state === 'smash' && d < 60) { const o = this.open(p.id, p, d, 0.6, 9, P.blow); if (o) this.close(o, throat.timber(s, o.g, true)); }
  }

  /** at = where it happened, or the monster's head if the event has no place. */
  event(e: GameEvent, at: THREE.Vector3): void {
    if (!this.sfx.running) return; const s = this.sfx.synth, d = this.dist(at.x, at.y, at.z);
    switch (e.kind) {
      case 'shriek': { this.hush(e.id); const o = this.open(e.id, at, d, 0.95, 16, P.lead); if (o) { this.close(o, throat.scream(s, o.g)); this.leadEnd = o.end; this.duck(); } break; }
      case 'enemy_attack': { const m = this.minds.get(e.id), k = m?.kind ?? 'crawler', big = k === 'brute'; if (mute(k)) break; if (m) m.masked = false;
        const o = this.open(e.id, at, d, big ? 0.85 : 0.8, big ? 10 : 5, big ? P.lead : P.blow); if (o) { this.close(o, throat.strike(s, o.g, k)); if (big) { this.leadEnd = o.end; this.duck(); } } break; }
      case 'enemy_hit': { const m = this.minds.get(e.id); if (!m || (m.quiet > 0 && !e.weak)) break; m.quiet = 0.35; const o = this.open(e.id, at, d, e.weak ? 0.6 : 0.34, 6, P.blow); if (o) this.close(o, throat.flinch(s, o.g, m.kind, e.weak)); break; }
      case 'enemy_sever': { if (mute(this.minds.get(e.id)?.kind)) break; const o = this.open(e.id, at, d, 0.55, 7, P.blow); if (o) this.close(o, throat.tear(s, o.g, this.minds.get(e.id)?.kind ?? 'crawler')); break; }
      case 'enemy_died': { this.hush(e.id); if (mute(e.enemy)) break; const o = this.open(e.id, at, d, 0.55, 8, P.blow); if (o) this.close(o, throat.die(s, o.g, e.enemy)); break; }
    }
  }
  clear(): void { for (const v of this.voices) this.drop(v); this.voices.length = 0; this.minds.clear(); this.leadEnd = this.whisperEnd = 0; }

  private dist(x: number, y: number, z: number) { return Math.hypot(x - this.ear.x, y - this.ear.y, z - this.ear.z); }
  /** A free voice, or the one that matters least. null = this sound matters less than everything already playing. */
  private open(id: number, at: { x: number; y: number; z: number }, d: number, vol: number, ref: number, prio: P, pan?: number): Voice | null {
    const c = this.sfx.ctx, out = this.sfx.listener.getInput();
    if (this.voices.length >= MAX) {
      let w = 0; for (let i = 1; i < this.voices.length; i++) { const a = this.voices[i], b = this.voices[w]; if (a.prio < b.prio || (a.prio === b.prio && a.d > b.d)) w = i; }
      const v = this.voices[w]; if (v.prio > prio || (v.prio === prio && v.d <= d)) return null; this.drop(v); this.voices.splice(w, 1);
    }
    const g = c.createGain(); g.gain.value = vol; let spot: Spot | null = null, ear: StereoPannerNode | null = null;
    if (pan === undefined) { spot = new Spot(c, out, ref, 1.15); spot.move(at.x, at.y + 1, at.z); g.connect(spot.panner); } else { ear = c.createStereoPanner(); ear.pan.value = pan; g.connect(ear).connect(out); }
    const v: Voice = { id, g, spot, pan: ear, vol, end: c.currentTime + 9, prio, d, step: false }; this.voices.push(v); return v;
  }
  private close(v: Voice, sec: number) { v.end = this.sfx.ctx.currentTime + sec + 0.05; }
  private reap(now: number) { for (let i = this.voices.length - 1; i >= 0; i--) if (this.voices[i].end <= now) { const v = this.voices[i]; this.voices.splice(i, 1); v.g.disconnect(); v.spot?.panner.disconnect(); v.pan?.disconnect(); } }
  /** Fades out in 20 ms instead of cutting the wave. */
  private drop(v: Voice) { const t = this.sfx.ctx.currentTime; v.g.gain.cancelScheduledValues(t); v.g.gain.setValueAtTime(v.g.gain.value, t); v.g.gain.linearRampToValueAtTime(0, t + 0.02); setTimeout(() => { v.g.disconnect(); v.spot?.panner.disconnect(); v.pan?.disconnect(); }, 60); }
  /** The same throat cannot do two things: whatever this monster was doing stops. */
  private hush(id: number) { for (let i = this.voices.length - 1; i >= 0; i--) if (this.voices[i].id === id) { this.drop(this.voices[i]); this.voices.splice(i, 1); } }
  /** Small noises sink while the lead plays. */
  private duck() { const t = this.sfx.ctx.currentTime; this.sfx.lead(t, this.leadEnd - t); for (const v of this.voices) if (v.prio < P.blow) { v.g.gain.setTargetAtTime(v.vol * 0.2, t, 0.04); v.g.gain.setTargetAtTime(v.vol, this.leadEnd, 0.3); } }
}
