// What the Matriarch and the Abomination do, move by move. boss.rs announces every blow with a `boss` event, and the pose runs on that event's own clock: monsters are drawn
// a tenth of a second late, the blow is not. EnemySnap.phase says the same (16 + 16 for each phase + the move) for whoever missed the event.
import * as THREE from 'three';
import type { GameEvent } from '../../../shared/protocol';
import type { MonsterPose } from '../net/MonsterPose';
import { BACK, BF, BT, BU, BW, DX, DY, DZ, FX, HRX, HRY, HRZ, HX, HY, HZ, JAW, L, NX, NY, NZ, OPEN, p, R, SINK, STOMP, SWING, SX, SY, SZ, TWITCH, UX, UY, UZ, WIDE, WL, WR, WX } from './MonsterAnim';

export type BossKind = 'matriarch' | 'abomination';
type Told = Extract<GameEvent, { kind: 'boss' }>;
/** Numbers of `Move` in boss.rs. */
export const MOVE = { none: 0, slam: 1, throw: 2, call: 3, ring: 4, charge: 5, vent: 6, rise: 7 } as const;
const BY_NAME: Partial<Record<Told['what'], number>> = { slam: 1, throw: 2, call: 3, ring: 4, charge: 5, vent: 6, rise: 7 };
/** Seconds until the blow, before `hurry`, and how long the move goes on after it. */
const DUE = [0, 1.1, 1.5, 1.2, 0.9, 0.8, 4.5, 2.0], AFTER = [0, 0.6, 0.6, 0.6, 1.7, 1.4, 0, 0];
/** When a thing leaves the hand, from the start of the throw. BossShots flies it from here. */
export const RELEASE = 0.62, GRIP = 0.34;
export const DEATH_SEC = 4;
const clamp = THREE.MathUtils.clamp, mix = THREE.MathUtils.lerp, ease = (x: number) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); }, span = (a: number, b: number, x: number) => ease((x - a) / (b - a));

export class BossMind {
  mv = 0; /** Seconds since it began, and when it lands. */ t = 0; due = 1; held = false;
  /** How bright it burns inside, how open it wants to be. */
  glow = 0; open = 0;
  /** Arms left, by JSON bit order; seconds since death, since a phase began, since it threw somebody down. */
  left = true; right = true; boom = true; dead = 0; shed = 9; slam = 9;
  /** Where the blow lands, in its own frame (left, forward). */
  readonly at = new THREE.Vector2(); private world = new THREE.Vector3(); private told = 9;
  constructor(readonly kind: BossKind) {}
  get arms() { return +this.left + +this.right + (this.kind === 'abomination' ? +this.boom : 0); }

  tell(e: Told) {
    if (e.what === 'phase') { this.shed = 0; return; } const mv = BY_NAME[e.what]; if (!mv) return;
    // One throw at several people is several events.
    if (mv === MOVE.throw && this.mv === mv && this.t < 0.1) return; this.mv = mv; this.t = 0; this.told = 0; this.due = Math.max(0.1, e.t); this.world.fromArray(e.p);
  }
  step(m: MonsterPose, dt: number) {
    this.t += dt; this.told += dt; this.shed += dt; this.slam += dt; const lost = m.limbs; this.left = !(lost & 2); this.right = !(lost & 4); this.boom = !(lost & 8);
    const mv = m.phase >= 16 ? m.phase & 15 : 0, hurry = 1 - 0.12 * Math.max(0, (m.phase >> 4) - 1);
    if (mv === this.mv) { if (mv) this.told = 9; }
    else if (this.told > 0.35 && !(mv && this.t < DUE[mv] && this.told < 0.5)) {
      this.mv = mv; this.due = mv === MOVE.throw || mv > 5 || mv === MOVE.call ? DUE[mv] : DUE[mv] * hurry; const struck = m.state === 'attack' && mv !== MOVE.none && mv < 6;
      this.t = struck ? this.due + m.state_t : m.state_t; this.world.set(m.x + Math.sin(m.yaw) * 3.2, m.y, m.z + Math.cos(m.yaw) * 3.2);
    } else if (this.mv && this.t > this.due + AFTER[this.mv] + 0.2 && !mv) this.mv = 0;
    const c = Math.cos(m.yaw), n = Math.sin(m.yaw), x = this.world.x - m.x, z = this.world.z - m.z; this.at.set(x * c - z * n, x * n + z * c);
    this.dead = m.state === 'dead' ? this.dead + dt : 0;
  }
}

const hips = (y: number, lean: number, z = 0) => { p[HY] = y; p[HRX] = lean; p[HZ] = z; };
const arm = (side: 1 | -1, ux: number, uz: number, fx: number, uy = 0, wx = 0) => { const o = side > 0 ? L : R; p[o + UX] = ux; p[o + UY] = uy * side; p[o + UZ] = uz * side; p[o + FX] = fx; p[o + WX] = wx; };
const both = (ux: number, uz: number, fx: number, uy = 0, wx = 0) => { arm(1, ux, uz, fx, uy, wx); arm(-1, ux, uz, fx, uy, wx); };
const wrist = (side: 1 | -1, x: number, y: number, z: number, k: number) => { const o = side > 0 ? WL : WR; p[o] = x; p[o + 1] = y; p[o + 2] = z; p[o + 3] = k; };
const boom = (upper: number, fore: number, hook: number, turn = 0) => { p[BU] = upper; p[BF] = fore; p[BW] = hook; p[BT] = turn; };

/** Fills p for this frame and says how fast the body follows it. */
export function poseBoss(b: BossMind, m: MonsterPose, t: number, cur: Float32Array): number {
  // A wrist that nobody holds stays where it was, or it would cross the body on its way to nowhere.
  for (const o of [WL, WR]) for (let i = 0; i < 3; i++) p[o + i] = cur[o + i];
  b.glow = 0; b.open = 0; const rate = b.kind === 'matriarch' ? matriarch(b, m, t) : abomination(b, m, t);
  if (b.shed < 1 && !b.dead) { const k = 1 - ease(b.shed); p[SY] += 0.16 * k * Math.sin(t * 38); p[HRZ] += 0.07 * k * Math.sin(t * 31); p[JAW] = Math.max(p[JAW], 1.2 * k); p[DX] -= 0.4 * k; }
  p[OPEN] = b.open; return rate;
}

function matriarch(b: BossMind, m: MonsterPose, t: number): number {
  const breath = Math.sin(t * 1.1), u = b.t, due = b.due, bare = b.arms === 0, left = due - u;
  // She stoops to be on your level. The head is on one side, then on the other: how lovely.
  hips(1.60 + 0.012 * breath, 0.07, -0.10); p[SX] = 0.24 + 0.02 * breath; p[NX] = 0.20; p[DX] = 0.12; p[DZ] = 0.24 * Math.sin(t * 0.37) + 0.05 * Math.sin(t * 1.3); p[NZ] = 0.08 * Math.sin(t * 0.31); p[JAW] = 0.10 + 0.06 * breath; both(0.02, 0.30 + 0.02 * breath, -0.22, 0.1, -0.05); p[SWING] = 0.16; p[TWITCH] = 0.5; b.open = bare ? 1 : 0; b.glow = bare ? 1.05 + 0.40 * Math.sin(t * 4.1) : 0.18;
  if (bare) { p[NX] = -0.02; p[SX] = 0.14; p[DX] = -0.12; p[SZ] = 0.06 * Math.sin(t * 1.9); }
  if (b.dead) {
    // Back, as if she were laughing; onto her knees; and slowly forward, crown first. The light goes last.
    const d = b.dead, reel = span(0, 0.35, d) * (1 - span(1.0, 1.5, d)), knees = span(0.9, 1.7, d), fall = span(1.9, 2.75, d), shake = (1 - span(2.6, 3.4, d)) * Math.sin(t * 29);
    hips(mix(mix(1.58, 0.92, knees), 0.33, fall), mix(-0.10 * reel + 0.05 * knees, 1.40, fall), -0.10 - 0.30 * reel + 0.35 * fall); p[BACK] = 0.55 * knees + 0.95 * fall; p[WIDE] = 1 + 0.3 * knees; p[SX] = mix(0.18 - 0.45 * reel + 0.30 * knees, 0.06, fall); p[NX] = mix(-0.55 * reel + 0.35 * knees, 1.42, fall); p[NZ] = 0.16 * fall; p[DX] = mix(-0.75 * reel + 0.30 * knees, 1.30, fall); p[DY] = 0.55 * fall; p[DZ] = 0.35 * fall; p[JAW] = 1.5 * reel + 0.5; p[SY] = 0.05 * shake; p[TWITCH] = 0;
    both(mix(-0.4, 0.15, fall), 1.0 * reel + 0.5, -0.4); b.open = 1; const flick = Math.sin(d * 47) * Math.sin(d * 31) > -0.2 ? 1 : 0.25; b.glow = (1.0 + 1.3 * reel) * (1 - span(2.4, 3.9, d)) * (d > 1.4 ? flick : 1); return d < 0.4 ? 9 : 14;
  }
  if (b.held) {
    // Down to your eyes. She wants to see whether you are smiling.
    const s = 0.02 * Math.sin(t * 33); hips(1.52, 0.16, -0.06); p[SX] = 0.42 + s; p[NX] = 0.95; p[DX] = 0.42; p[DZ] = 0.30 * Math.sin(t * 3.1); p[JAW] = 0.9 + 0.3 * Math.sin(t * 19); both(-1.3, 0.35, -0.5); p[SWING] = 0; return 12;
  }
  if (b.slam < 0.75) { const k = ease(b.slam / 0.14), up = span(0.40, 0.75, b.slam); hips(mix(1.55, 1.08, k * (1 - up)), 0.45 * (1 - up) + 0.1, 0.35 * (1 - up)); p[SX] = 0.62 - 0.35 * up; p[NX] = 1.0 - 0.7 * up; p[DX] = 0.5; p[JAW] = 1.1; both(-1.1, 0.25, -0.2); wrist(1, 0.22, 0.42, 1.75, 1 - up); wrist(-1, -0.22, 0.42, 1.75, 1 - up); return b.slam < 0.2 ? 34 : 9; }
  switch (b.mv) {
    case MOVE.rise: {
      // The signposts come up first. Then two hands, on the edge of nothing. Then all of her, arms out: welcome.
      const up = span(0.10, 1.30, u), hello = span(1.25, 1.65, u); p[SINK] = 3.9 * (1 - up); hips(1.58 - p[SINK], mix(0.55, -0.02, up), mix(0.15, -0.05, up)); p[SX] = mix(0.45, -0.05, up); p[NX] = mix(0.8, -0.15, hello); p[DX] = mix(0.6, -0.12, hello); p[DZ] = 0.10 * Math.sin(t * 23) * (1 - hello) + 0.28 * hello; p[JAW] = 0.3 + 1.0 * hello; p[SWING] = 0;
      both(mix(-1.4, -0.55, hello), mix(0.5, 1.30, hello), mix(-1.0, -0.35, hello)); const grip = 1 - span(1.05, 1.35, u); wrist(1, 0.95, 0.10, 0.85, grip); wrist(-1, -0.95, 0.10, 0.80, grip); return 26;
    }
    case MOVE.slam: {
      const up = span(0, due * 0.55, u), hold = 0.02 * Math.sin(t * 44) * up, down = left < 0.085;
      if (!down) { hips(mix(1.56, 1.67, up), -0.04 * up, -0.22 * up); p[SX] = 0.15 - 0.32 * up + hold; p[NX] = 0.55; p[DX] = 0.50; p[DZ] = 0.12; p[JAW] = 0.3 + 0.8 * up; both(-2.95 * up, 0.30, -0.42 + hold); return u < 0.15 ? 9 : 11; }
      const back = span(due + 0.30, due + 0.60, u), a = b.at, d = Math.max(0.5, a.length()), f = Math.min(d, 3.1) / d, x = a.x * f, z = a.y * f; hips(mix(1.12, 1.5, back), mix(0.62, 0.12, back), mix(0.55, 0, back)); p[SX] = mix(0.62, 0.25, back); p[SY] = clamp(x * 0.12, -0.3, 0.3); p[NX] = 1.05; p[DX] = 0.45; p[JAW] = 1.2; both(-1.0, 0.2, -0.15); p[BACK] = 0.10; wrist(1, x + 0.26, 0.34, z - 0.30, 1 - back); wrist(-1, x - 0.26, 0.34, z - 0.30, 1 - back); return back > 0 ? 8 : 46;
    }
    case MOVE.throw: {
      // Up into her own crown with both hands, a jerk that turns her head with it, and out over the shoulder.
      const go = u > RELEASE - 0.12, tear = span(GRIP, GRIP + 0.10, u), rest = span(RELEASE + 0.25, RELEASE + 0.8, u);
      if (!go) { hips(1.60, 0, -0.12); p[SX] = 0.05 - 0.22 * tear; p[SY] = -0.42 * tear; p[NX] = 0.30; p[DX] = 0.35 - 0.3 * tear; p[DZ] = -0.45 * tear + 0.25 * (1 - tear); p[JAW] = 0.4 + 0.8 * tear; both(-2.6, 0.35, -0.7); wrist(-1, -0.52 - 0.35 * tear, 3.72 + 0.1 * tear, 0.24 - 0.55 * tear, 1); wrist(1, 0.50 - 0.2 * tear, 3.70 - 0.2 * tear, 0.30, 1 - 0.6 * tear); return 17; }
      hips(1.48, mix(0.30, 0.10, rest), mix(0.32, 0, rest)); p[SX] = mix(0.48, 0.24, rest); p[SY] = mix(0.50, 0, rest); p[NX] = 0.5; p[DX] = 0.15; p[JAW] = 1.1 * (1 - rest) + 0.2; arm(-1, mix(-1.25, 0, rest), 0.15 + 0.12 * rest, -0.15); arm(1, 0.45 * (1 - rest), 0.55, -0.5); return rest > 0 ? 7 : 40;
    }
    case MOVE.call: {
      // Arms wide, face to the sky, and the chime comes out of her whole length.
      const k = span(0, 0.45, u) * (1 - span(1.35, 1.8, u)), s = 0.03 * Math.sin(t * 47) * k; hips(mix(1.58, 1.66, k), mix(0.07, -0.06, k), -0.1); p[SX] = mix(0.24, -0.16, k) + s; p[NX] = mix(0.2, -0.50, k); p[DX] = mix(0.12, -0.72, k); p[DZ] = s * 2; p[JAW] = 0.1 + 1.45 * k; both(-0.55 * k, 0.25 + 1.20 * k, -0.25, 0, -0.4 * k); return 9;
    }
    case MOVE.ring: {
      const up = span(0, due * 0.6, u), down = left < 0.085, rest = span(due + 0.5, due + 1.3, u); if (!down) { hips(1.60, -0.10 * up, -0.20 * up); p[HRZ] = -0.10 * up; p[HX] = 0.20 * up; p[STOMP] = 0.95 * up; p[SX] = -0.12 * up; p[SZ] = 0.14 * up; p[NX] = 0.4; p[DX] = 0.45; p[JAW] = 0.6; both(-0.9 * up, 0.7, -0.7); return 11; }
      hips(mix(1.22, 1.55, rest), mix(0.36, 0.08, rest), 0.10); p[WIDE] = 1.35; p[SX] = mix(0.52, 0.2, rest); p[NX] = 0.7; p[DX] = 0.2; p[JAW] = 1.3 * (1 - rest); both(-0.3, 0.7, -0.4); return 42 - 32 * rest;
    }
    case MOVE.charge: {
      const go = u > due, k = span(0, due * 0.7, u); if (!go) { hips(mix(1.58, 1.30, k), 0.30 * k, -0.35 * k); p[SX] = 0.24 + 0.30 * k; p[NX] = 0.95 * k; p[DX] = -0.15; p[DZ] = 0.10 * Math.sin(t * 27) * k; p[JAW] = 0.4 + 0.5 * k; p[STOMP] = 0.22 * k * Math.max(0, Math.sin(u * 14)); both(0.7 * k, 0.55, -0.5); return 10; }
      hips(1.40, 0.46, 0.05); p[SX] = 0.42; p[NX] = 1.25; p[DX] = 0.45; p[DZ] = 0.14 * Math.sin(t * 21); p[JAW] = 1.45; both(-1.35, 0.75, -0.35); p[SWING] = 0.25; return 16;
    }
  }
  switch (m.state) {
    case 'stalk': p[SX] = 0.30; p[NX] = 0.35; p[JAW] = 0.05; break;
    case 'chase': hips(1.54, 0.14); p[SX] = 0.26; p[NX] = 0.24; p[DX] = 0.10; p[JAW] = 0.50 + 0.10 * Math.sin(t * 9); both(-0.75, 0.55, -0.55, 0.2, -0.3); p[SWING] = 0.30; if (bare) { p[NX] = -0.06; p[SX] = 0.14; } return 8;
    case 'windup': { const k = ease(m.state_t / 0.9); hips(1.58, 0.02, -0.18 * k); p[SY] = -0.55 * k; p[SX] = 0.10; p[NX] = 0.35; p[NY] = 0.45 * k; p[JAW] = 0.3 + 0.8 * k; arm(-1, 0.35 * k, 1.35 * k, -0.35 + 0.03 * Math.sin(t * 40), 0, 0.3); arm(1, -0.7 * k, 0.5, -1.0); return 9; }
    case 'attack': case 'smash': { const k = 1 - ease((m.state_t - 0.28) / 0.35); hips(mix(1.58, 1.40, k), 0.28 * k, 0.32 * k); p[SY] = 0.65 * k; p[SX] = 0.45; p[NX] = 0.75; p[NY] = -0.4 * k; p[JAW] = 1.2; arm(-1, -1.05 * k, -0.40 * k + 0.2, -0.10); arm(1, 0.5 * k, 0.5, -0.5); return k > 0.9 ? 36 : 8; }
    case 'stagger': { const k = 1 - ease(m.state_t / 0.4), a = t * 3.6; hips(mix(1.58, 1.36, k), 0.10 * k, -0.15 * k); p[HRZ] = 0.10 * k * Math.sin(a); p[SX] = 0.24 + 0.16 * k * Math.cos(a); p[SZ] = 0.20 * k * Math.sin(a); p[NX] = 0.45 * k; p[NZ] = 0.40 * k * Math.sin(a + 0.8); p[DX] = 0.5 * k; p[DZ] = 0.45 * k * Math.sin(a + 1.4); p[JAW] = 0.7; both(0.1, 0.35, -0.3); return 12; }
    case 'grab': p[NX] = 0.8; p[SX] = 0.5; return 10;
  }
  return 5;
}

function abomination(b: BossMind, m: MonsterPose, t: number): number {
  const breath = Math.sin(t * 1.4), u = b.t, due = b.due, left = due - u, bare = b.arms === 0;
  // A thing that stands like a table and listens. The boom goes round over it; the rest waits for what the boom finds.
  hips(1.04 + 0.010 * breath, 0.02, 0); p[SX] = 0.10 + 0.018 * breath; p[DX] = 0.05; p[DY] = 0.22 * Math.sin(t * 0.5); p[JAW] = 0.2; both(0.0, 0.24 + 0.012 * breath, -0.18, 0.1); p[SWING] = 0.14; p[TWITCH] = 0.6; boom(2.50 + 0.05 * breath, 4.25 + 0.08 * Math.sin(t * 0.7), 5.75, 0.45 * Math.sin(t * 0.43)); b.glow = 0.42 + 0.10 * Math.sin(t * 7.3);
  if (b.dead) {
    // Everything it ever recorded, at once. Then the legs give way, one after the other, and the horn goes into the floor; the boom is the last to hear of it.
    const d = b.dead, over = span(0, 0.25, d) * (1 - span(1.0, 1.4, d)), sag = span(0.8, 1.8, d), fall = span(1.6, 2.4, d), s = over * Math.sin(t * 57); hips(mix(mix(1.10, 0.76, sag), 0.58, fall), -0.10 * over + 0.08 * sag + 0.86 * fall, 0.10 * fall); p[BACK] = 0.62 * fall; p[HRZ] = 0.05 * s + 0.24 * sag; p[WIDE] = 1 + 0.35 * sag; p[SX] = -0.25 * over + 0.20 * sag + 0.24 * fall; p[SZ] = 0.08 * fall; p[DX] = -0.5 * over + 0.75 * fall; p[DZ] = 0.3 * fall; p[JAW] = 1.4 * over; p[TWITCH] = 0;
    both(mix(-0.8 * over, -0.9, fall), 0.4 + 0.7 * over, -0.3); const drop = span(2.6, 3.15, d), hop = drop < 1 ? 0 : 0.10 * Math.exp(-(d - 3.15) * 7) * Math.abs(Math.sin((d - 3.15) * 16)); boom(mix(2.35 - 0.3 * over, 1.75 - hop, drop), mix(4.3 + 0.2 * s, 1.55 - hop, drop), mix(5.6, 1.3, drop), 0.25 * drop); b.open = 1; b.glow = (1.0 + 1.8 * over) * (1 - span(2.0, 3.8, d)) * (Math.sin(d * 53) * Math.sin(d * 37) > -0.3 ? 1 : 0.15); return 14;
  }
  if (b.held) { const s = 0.02 * Math.sin(t * 35); hips(1.00, 0.12, 0.04); p[SX] = 0.34 + s; p[DX] = 0.52; p[DY] = 0; p[DZ] = s * 3; p[JAW] = 1.2; both(-1.2, 0.35, -0.6); boom(2.75, 5.0, 6.2); p[SWING] = 0; return 12; }
  if (b.slam < 0.75) { const k = ease(b.slam / 0.14), up = span(0.40, 0.75, b.slam); hips(mix(1.02, 0.80, k * (1 - up)), 0.28 * (1 - up), 0.15 * (1 - up)); p[SX] = 0.55 - 0.4 * up; p[DX] = 0.5; p[JAW] = 1.2; both(-1.1, 0.25, -0.2); wrist(1, 0.26, 0.45, 1.70, 1 - up); wrist(-1, -0.26, 0.45, 1.70, 1 - up); return b.slam < 0.2 ? 34 : 9; }
  switch (b.mv) {
    case MOVE.rise: {
      // The boom first, looking about. Then the horn; then it lifts itself on its fists.
      const up = span(0.45, 1.45, u), out = span(1.45, 1.75, u); p[SINK] = 3.3 * (1 - up); hips(1.04 - p[SINK], mix(0.20, 0, up)); p[SX] = mix(0.40, 0.02, up); p[DX] = mix(0.3, -0.25, out); p[DY] = 0.4 * Math.sin(t * 9) * (1 - out); p[JAW] = out * 1.2; p[SWING] = 0; boom(mix(3.05, 2.45, up), mix(3.35, 4.2, up), mix(4.6, 5.7, up), 0.9 * Math.sin(u * 5.5) * (1 - up));
      both(mix(-1.2, -0.3, out), mix(0.4, 0.85, out), -0.5); const grip = 1 - span(1.30, 1.55, u); wrist(1, 1.25, 0.22, 0.75, grip); wrist(-1, -1.25, 0.22, 0.70, grip); return 24;
    }
    case MOVE.slam: case MOVE.ring: {
      // Up on its hind legs, and all of it comes down at once.
      const up = span(0, due * 0.6, u), rest = span(due + 0.5, due + 1.2, u); if (left > 0.085) { hips(1.10 + 0.10 * up, -0.42 * up, -0.22 * up); p[STOMP] = 0.72 * up; p[SX] = -0.16 * up; p[DX] = -0.20 * up; p[JAW] = 0.4 + 0.6 * up; both(-2.5 * up, 0.42, -0.55 + 0.03 * Math.sin(t * 46) * up); boom(mix(2.5, 2.95, up), mix(4.25, 3.9, up), 5.2); return 11; }
      hips(mix(0.80, 1.02, rest), mix(0.24, 0.02, rest), 0.10); p[SX] = mix(0.42, 0.12, rest); p[DX] = 0.30; p[JAW] = 1.3 * (1 - rest); both(-1.0, 0.45, -0.2); wrist(1, 0.72, 0.42, 1.15, 1 - rest); wrist(-1, -0.72, 0.42, 1.15, 1 - rest); boom(2.35, 5.1, 6.3); return 44 - 34 * rest;
    }
    case MOVE.throw: {
      // A cabinet off its own back: the right hand goes over the shoulder, the boom holds on, and it comes out with everything still plugged in.
      const go = u > RELEASE - 0.12, tear = span(GRIP, GRIP + 0.10, u), rest = span(RELEASE + 0.25, RELEASE + 0.8, u), s: 1 | -1 = b.right || !b.left ? -1 : 1;
      if (!go) { hips(1.04, -0.05, -0.12); p[SX] = 0.05 - 0.12 * tear; p[SY] = s * 0.50 * tear; p[DX] = 0.1; p[DY] = -s * 0.3; p[JAW] = 0.3 + 0.7 * tear; both(-0.4, 0.5, -0.8); arm(s, -2.7, 0.45, -1.2); wrist(s, s * (0.72 + 0.30 * tear), 3.02 + 0.20 * tear, -0.30 - 0.20 * tear, 1); boom(2.65, 3.6 + 0.5 * tear, 5.3); return 17; }
      hips(0.98, mix(0.22, 0.04, rest), mix(0.22, 0, rest)); p[SX] = mix(0.38, 0.10, rest); p[SY] = -s * mix(0.55, 0, rest); p[DX] = 0.15; p[JAW] = 1.1 * (1 - rest) + 0.2; both(0.2, 0.5, -0.5); arm(s, mix(-1.30, 0, rest), 0.12 + 0.12 * rest, -0.12); boom(2.4, 4.6, 5.9); return rest > 0 ? 7 : 40;
    }
    case MOVE.call: {
      const k = span(0, 0.4, u) * (1 - span(1.35, 1.8, u)), s = 0.03 * Math.sin(t * 51) * k; hips(mix(1.04, 1.12, k), -0.12 * k); p[SX] = mix(0.10, -0.14, k) + s; p[DX] = mix(0.05, -0.62, k); p[DZ] = s * 3; p[JAW] = 0.2 + 1.2 * k; both(-0.35 * k, 0.3 + 0.75 * k, -0.5); boom(mix(2.5, 2.9, k), mix(4.25, 3.3, k), mix(5.7, 3.6, k)); return 9;
    }
    case MOVE.charge: {
      const go = u > due, k = span(0, due * 0.7, u); if (!go) { hips(mix(1.04, 0.86, k), 0.14 * k, -0.30 * k); p[SX] = 0.10 + 0.24 * k; p[DX] = 0.05; p[DZ] = 0.05 * Math.sin(t * 39) * k; p[JAW] = 0.3 + 0.7 * k; p[STOMP] = 0.18 * k * Math.max(0, Math.sin(u * 15)); both(0.45 * k, 0.55, -0.9); boom(mix(2.5, 1.95, k), mix(4.25, 3.9, k), 5.2); return 10; }
      hips(0.96, 0.24, 0.05); p[SX] = 0.34; p[DX] = 0.28; p[DZ] = 0.06 * Math.sin(t * 33); p[JAW] = 1.4; both(-0.75, 0.42, -1.05); p[SWING] = 0.35; boom(2.05, 3.7, 5.0); return 16;
    }
    case MOVE.vent: {
      // Honest: as long as it has an arm left the doors only gape, and nothing you can hit is behind them yet.
      const k = span(0.05, 0.55, u) * (1 - span(due - 0.40, due, u)), s = 0.025 * Math.sin(t * 43) * k; hips(mix(1.04, 1.12, k), -0.14 * k, -0.06 * k); p[SX] = mix(0.10, -0.20, k) + s; p[DX] = mix(0.05, -0.50, k); p[DZ] = 0.12 * Math.sin(t * 5) * k; p[JAW] = 0.2 + 1.2 * k; both(0.45 * k, 0.24 + 0.80 * k, -0.35, -0.4 * k); boom(mix(2.5, 2.15, k), mix(4.25, 3.0, k), mix(5.7, 2.6, k)); b.open = k * (bare ? 1 : 0.24); b.glow = 0.42 + k * (bare ? 1.35 + 0.35 * Math.sin(t * 11) : 0.5); return 10;
    }
  }
  switch (m.state) {
    case 'chase': hips(0.99, 0.08); p[SX] = 0.20; p[DX] = 0.05; p[DY] = 0; p[JAW] = 0.6 + 0.1 * Math.sin(t * 11); both(-0.45, 0.35, -0.70); p[SWING] = 0.34; boom(2.4, 4.55, 5.9, 0.2 * Math.sin(t * 1.7)); return 8;
    case 'windup': { const k = ease(m.state_t / 0.8); hips(1.04, -0.05 * k, -0.15 * k); p[SY] = -0.50 * k; p[SX] = 0.02; p[DY] = 0.4 * k; p[JAW] = 0.3 + 0.8 * k; arm(-1, 0.25 * k, 1.25 * k, -0.5 + 0.03 * Math.sin(t * 40)); arm(1, -0.6 * k, 0.5, -1.0); boom(2.65, 3.9, 5.4); return 9; }
    case 'attack': case 'smash': { const k = 1 - ease((m.state_t - 0.28) / 0.35); hips(0.96, 0.18 * k, 0.24 * k); p[SY] = 0.60 * k; p[SX] = 0.30; p[DY] = -0.35 * k; p[JAW] = 1.2; arm(-1, -1.15 * k, -0.45 * k + 0.24, -0.12); arm(1, 0.4 * k, 0.5, -0.6); boom(2.3, 4.9, 6.2); return k > 0.9 ? 36 : 8; }
    case 'stagger': { const k = 1 - ease(m.state_t / 0.4), a = t * 3.9; hips(mix(1.04, 0.84, k), 0.08 * k, -0.12 * k); p[HRZ] = 0.09 * k * Math.sin(a); p[HRY] = 0.10 * k * Math.sin(a * 0.5); p[SX] = 0.22 * k; p[SZ] = 0.13 * k * Math.sin(a + 0.6); p[DX] = 0.55 * k; p[DY] = 0.5 * k * Math.sin(a + 1.1); p[DZ] = 0.35 * k * Math.sin(a + 1.6); p[JAW] = 0.5; both(0.05, 0.28, -0.25); boom(mix(2.5, 1.9, k), mix(4.25, 3.1, k) + 0.25 * k * Math.sin(a), 4.6, 0.7 * k * Math.sin(a * 0.8)); return 12; }
    case 'grab': p[SX] = 0.4; p[DX] = 0.5; return 10;
  }
  return 5;
}
