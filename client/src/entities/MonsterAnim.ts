// Procedural poses for the five hosts. No clips: every frame a pose is derived from state, state_t, speed and voice.
// Rig frame: +X left, +Y up, +Z forward, identity at rest with every limb hanging along -Y, so rotating about X by a
// negative angle swings a limb forward. Feet are placed by two-bone IK in the monster's own frame; that is what keeps
// them on the ground at any speed. Everything eases in parameter space, nothing is allocated per frame.
import * as THREE from 'three';
import design from '../../../shared/game_design.json';
import type { MonsterPose } from '../net/MonsterPose';
import { trunkNear, trunkRadius, woods } from '../world/terrain';

export type HostKind = 'shrieker' | 'lurker' | 'mimic' | 'crawler' | 'brute';
export const HOSTS: readonly HostKind[] = ['shrieker', 'lurker', 'mimic', 'crawler', 'brute'];

/** Pose parameters. Pitches of head and arms are measured against the world, so a folded back does not drag them along. */
const HY = 0, HZ = 1, HRX = 2, HRY = 3, HRZ = 4, SX = 5, SY = 6, SZ = 7, DX = 8, DY = 9, DZ = 10, JAW = 11, SWING = 12, REACH = 13, WIDE = 14, L = 15, R = 22;
/** Hips to the side; a hand on the bark, left and right; how much it squats on a branch, how much it falls. */
const HX = 29, BARK = 30, SQUAT = 32, FALL = 33, N = 34;
/** Offsets inside an arm block: upper pitch, twist, spread; forearm bend, roll; hand bend, roll. */
const UX = 0, UY = 1, UZ = 2, FX = 3, FZ = 4, WX = 5, WZ = 6;

/** a, b, foot = joints; x, z = where the foot rests; bend = which way the knee points (0 forward, positive outward). */
interface Leg { a: string; b: string; foot?: string; side: 1 | -1; l1: number; l2: number; ankle: number; x: number; z: number; phase: number; bend: number; front?: boolean }
interface Gait { hip: number; step: number; perSpeed: number; max: number; lift: number; duty: [number, number]; top: number; bob: number; roll: number }
const pair = (a: string, b: string, foot: string | undefined, l1: number, l2: number, ankle: number, x: number, z: number, phase: number, bend: number, front = false): Leg[] =>
  ([1, -1] as const).map(s => { const k = s > 0 ? '_l' : '_r'; return { a: a + k, b: b + k, foot: foot && foot + k, side: s, l1, l2, ankle, x, z, phase: s > 0 ? phase : phase + 0.5, bend, front }; });
const LEGS: Record<HostKind, Leg[]> = {
  shrieker: pair('thigh', 'shin', 'foot', 0.50, 0.63, 0.07, 0.13, 0, 0, 0.1),
  lurker: [...pair('thigh', 'shin', undefined, 0.42, 0.42, 0.085, 0.17, -0.12, 0, 0.45), ...pair('upperArm', 'forearm', 'hand', 0.46, 0.48, 0.07, 0.36, 0.50, 0.25, 2.3, true)],
  mimic: pair('thigh', 'shin', undefined, 0.44, 0.44, 0.07, 0.10, 0, 0, 0.1),
  crawler: [...pair('thigh', 'shin', undefined, 0.30, 0.35, 0.01, 0.30, -0.28, 0.5, 1.75), ...pair('upperArm', 'forearm', undefined, 0.28, 0.37, 0.01, 0.27, 0.27, 0, 1.35, true)],
  brute: pair('thigh', 'shin', 'foot', 0.48, 0.48, 0.12, 0.33, 0, 0, 0.25),
};
/** The arms of those who hide behind trunks. bend: the elbow points down and out. */
const HOLD: Partial<Record<HostKind, Leg[]>> = {
  lurker: pair('upperArm', 'forearm', undefined, 0.46, 0.48, 0, 0, 0, 0, 2.5, true), mimic: pair('upperArm', 'forearm', undefined, 0.355, 0.40, 0, 0, 0, 0, 2.6, true),
};
/** The arms that hold somebody. Shrieker and brute have no hands to turn: their forearm ends in the claw. */
const ARMS: Partial<Record<HostKind, Leg[]>> = { ...HOLD, shrieker: pair('upperArm', 'forearm', undefined, 0.42, 0.72, 0, 0, 0, 0, 2.4, true), brute: pair('upperArm', 'forearm', undefined, 0.70, 0.82, 0, 0, 0, 0, 2.2, true) };
/** Where the wrists go while they hold somebody (Grab.ts places the body to match), left and right in the monster's frame. Null = that arm is free. */
type Wrist = readonly [number, number, number] | null;
const CLUTCH: Record<HostKind, readonly [lift: readonly [Wrist, Wrist], drag: readonly [Wrist, Wrist]]> = {
  shrieker: [[[0.15, 1.36, 0.80], [-0.17, 1.20, 0.80]], [[0.15, 1.36, 0.80], [-0.17, 1.20, 0.80]]],
  // One hand round the ribs, the other flat on the face.
  lurker: [[[0.20, 1.22, 0.62], [-0.03, 2.00, 0.40]], [null, [-0.14, 1.24, 0.46]]],
  mimic: [[[0.13, 1.60, 0.52], [-0.13, 1.60, 0.52]], [[0.13, 1.60, 0.52], [-0.13, 1.60, 0.52]]],
  brute: [[null, [-1.02, 0.96, 0.52]], [null, [-1.02, 0.96, 0.52]]], crawler: [[null, null], [null, null]],
};
const GAIT: Record<HostKind, Gait> = {
  shrieker: { hip: 1.22, step: 0.30, perSpeed: 0.052, max: 0.68, lift: 0.20, duty: [0.62, 0.40], top: 3.2, bob: 0.045, roll: 0.05 },
  lurker: { hip: 0.92, step: 0.20, perSpeed: 0.045, max: 0.44, lift: 0.13, duty: [0.60, 0.44], top: 4.0, bob: 0.035, roll: 0.09 },
  mimic: { hip: 0.95, step: 0.26, perSpeed: 0.045, max: 0.55, lift: 0.10, duty: [0.62, 0.40], top: 3.2, bob: 0.035, roll: 0.03 },
  crawler: { hip: 0.66, step: 0.10, perSpeed: 0.022, max: 0.22, lift: 0.10, duty: [0.58, 0.48], top: 7.5, bob: 0.015, roll: 0.05 },
  brute: { hip: 1.12, step: 0.30, perSpeed: 0.045, max: 0.50, lift: 0.17, duty: [0.66, 0.54], top: 2.4, bob: 0.06, roll: 0.09 },
};

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _hip = new THREE.Quaternion(), _inv = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _d = new THREE.Vector3(), _t = new THREE.Vector3(), _head = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _m = new THREE.Matrix4();
/** Which way the palms look in the hand's own space. */
const PALM = 1;
const DOWN = new THREE.Vector3(0, -1, 0), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
const clamp = THREE.MathUtils.clamp, mix = THREE.MathUtils.lerp, ease = (x: number) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
const hash = (n: number) => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };
/** Holds a random value in -1..1 and snaps to the next: how things move that forgot what necks are for. */
const twitch = (t: number, every: number, snap: number, seed: number) => {
  const k = Math.floor(t / every), f = t - k * every, a = hash(k + seed) * 2 - 1, b = hash(k + 1 + seed) * 2 - 1; return a + (b - a) * ease((f - every + snap) / snap);
};
const p = new Float32Array(N);

export class MonsterAnim {
  /** Seconds left of a scream. Set by MonsterView.cry. */
  cry = 0;
  /** Somebody in its hands: 1 lifted, 2 carried off. Set by MonsterView.hold; `held` = frames until it lets go unless asked again. */
  hold: 1 | 2 = 1; held = 0;
  private clutch = 0; private grips: { leg: Leg; a: number; b: number; hand: number }[];
  private cur = new Float32Array(N); private fresh = true;
  private t: number; private phase: number; private move = 0; private seed: number; private hand: 1 | -1;
  private legs: { leg: Leg; a: number; b: number; foot: number }[];
  private at: Record<string, number>;
  private holds: { leg: Leg; a: number; b: number; hand: number }[];
  /** Arms after a change of `phase`: from hanging to holding is half a turn, and blending the two poses would flip somewhere on the way. For a
   *  moment they follow the pose from where they were instead. `soft` runs 1..0 over `fade` seconds. */
  private follow: { i: number; q: THREE.Quaternion }[]; private phaseWas = -1; private soft = 0; private fade = 0.2;
  /** The trunk it hides behind, in world space, looked up once when it gets there. */
  private trunk = { x: 0, y: 0, z: 0, r: 0.27, known: false };

  /** joints is live: a severed joint is swapped for a dummy there, and the poses keep writing to it unseen. */
  constructor(readonly kind: HostKind, id: number, private joints: THREE.Object3D[], private rest: THREE.Vector3[], index: Record<string, number>) {
    this.seed = id * 7.3; this.t = hash(id) * 40; this.phase = hash(id + 5); this.hand = hash(id + 9) > 0.5 ? 1 : -1; this.at = index;
    this.legs = LEGS[kind].map(leg => ({ leg, a: index[leg.a], b: index[leg.b], foot: leg.foot ? index[leg.foot] : -1 }));
    this.holds = (HOLD[kind] ?? []).map(leg => ({ leg, a: index[leg.a], b: index[leg.b], hand: index[leg.side > 0 ? 'hand_l' : 'hand_r'] ?? -1 }));
    this.grips = (ARMS[kind] ?? []).map(leg => ({ leg, a: index[leg.a], b: index[leg.b], hand: index[leg.side > 0 ? 'hand_l' : 'hand_r'] ?? -1 }));
    this.follow = kind === 'crawler' ? [] : ['upperArm_l', 'upperArm_r', 'forearm_l', 'forearm_r', 'hand_l', 'hand_r'].filter(n => index[n] !== undefined).map(n => ({ i: index[n], q: new THREE.Quaternion() }));
  }

  /** gone = severed joints by JSON limb bit; eye = the viewer in the monster's own frame, or null. */
  update(m: MonsterPose, dt: number, legL: boolean, legR: boolean, eye: THREE.Vector3 | null) {
    this.t += dt; if (this.cry > 0) this.cry -= dt;
    p.fill(0); p[WIDE] = 1; let rate = this[this.kind](m);
    if (m.state === 'dead') { this.dead(); rate = 9; }
    else if (m.phase > 3 && this.kind !== 'brute') rate = m.phase === 4 ? this.perched() : this.falling(m);
    else if (m.phase > 1 && this.holds.length) rate = this.peeking(m);
    else if (!legL || !legR) this.lame(legL, legR);
    if (this.held > 0) { this.held--; rate = this.holding(m); }
    if (m.phase !== 2 && m.phase !== 3) this.trunk.known = false;
    p[JAW] = Math.max(p[JAW], m.voice);
    const c = this.cur, k = this.fresh ? 1 : 1 - Math.exp(-rate * dt); this.fresh = false;
    for (let i = 0; i < N; i++) c[i] += (p[i] - c[i]) * k;
    this.apply(m, dt, legL, legR, eye);
    if (m.phase !== this.phaseWas) { const hid = (v: number) => v === 2 || v === 3; if (this.phaseWas >= 0) { this.soft = 1; this.fade = m.state !== 'chase' && (hid(m.phase) || hid(this.phaseWas)) ? 1.1 : 0.22; } this.phaseWas = m.phase; }
    const near = 1 - this.soft * Math.exp((this.fade > 0.5 ? -4.5 : -13) * dt); this.soft = Math.max(0, this.soft - dt / this.fade);
    for (const o of this.follow) { const q = this.joints[o.i].quaternion; if (near < 1) q.copy(o.q.slerp(q, near)); else o.q.copy(q); }
  }

  // ---------- helpers that fill p ----------
  private hips(y: number, lean: number, z = 0) { p[HY] = y; p[HRX] = lean; p[HZ] = z; }
  /** Both arms, mirrored. */
  private arms(ux: number, uz: number, fx: number, uy = 0, wx = 0) { for (const o of [L, R]) { const s = o === L ? 1 : -1; p[o + UX] = ux; p[o + UY] = uy * s; p[o + UZ] = uz * s; p[o + FX] = fx; p[o + WX] = wx; } }
  private arm(side: 1 | -1, ux: number, uz: number, fx: number, uy = 0, wx = 0) { const o = side > 0 ? L : R; p[o + UX] = ux; p[o + UY] = uy * side; p[o + UZ] = uz * side; p[o + FX] = fx; p[o + WX] = wx; }
  private windup() { return design.enemies[this.kind].windup; }
  /** 0..1 over the windup, slower towards the end; the hold trembles. */
  private draw(m: MonsterPose) { const w = clamp(m.state_t / this.windup(), 0, 1); return 1 - (1 - w) * (1 - w); }
  /** Attack timeline: the blow lands within 0.1 s, hangs, then lets go. Smashing repeats windup and blow. */
  private blow(m: MonsterPose): { up: number; hit: number } {
    if (m.state === 'smash') { const w = this.windup(), f = m.state_t % (w + 0.45); _b.up = f < w ? ease(f / w) : 0; _b.hit = f < w ? 0 : 1 - ease((f - w - 0.2) / 0.25); }
    else { _b.up = 0; _b.hit = 1 - ease((m.state_t - 0.28) / 0.35); }
    return _b;
  }

  // ---------- one function per host ----------
  private shrieker(m: MonsterPose): number {
    const t = this.t, s = this.seed, breath = Math.sin(t * 1.7), run = ease((m.speed - 2.8) / 2.6), jerk = twitch(t, 1.7, 0.09, s);
    // Hunched under its own height: hips tucked, chest over the toes, hands hanging at the shins.
    this.hips(1.13, 0.16); p[SX] = 0.40 + breath * 0.025; p[DX] = 0.02 + breath * 0.02; p[DZ] = jerk * 0.28; p[DY] = twitch(t, 2.3, 0.14, s + 3) * 0.45; p[JAW] = 0.10 + 0.05 * breath;
    this.arms(-0.16, 0.10, -0.34); p[L + UX] += breath * 0.03; p[SWING] = 0.10;
    switch (m.state) {
      case 'stalk':
        this.hips(1.09, 0.20); p[SX] = 0.50; p[DX] = 0.0; p[DY] = Math.sin(t * 0.9) * 0.55; p[JAW] = 0.18; this.arms(-0.62, 0.14, -1.25, 0, 0); p[SWING] = 0.16; break;
      case 'chase':
        this.hips(1.06, 0.26 + run * 0.16); p[SX] = 0.42; p[DX] = -0.22; p[DY] = 0; p[DZ] = jerk * 0.18; p[JAW] = 0.62 + 0.12 * Math.sin(t * 23);
        this.arms(-1.05, 0.30, -0.75); p[SWING] = 0.55; return 11;
      case 'windup': {
        const w = this.draw(m), h = this.hand; this.hips(1.16, 0.02, -0.06 * w); p[SX] = -0.12 * w + 0.1; p[SY] = h * 0.45 * w; p[DX] = -0.25; p[JAW] = 1.0;
        this.arm(h, -2.65 * w, 0.55, -0.85 + 0.05 * Math.sin(t * 50)); this.arm(h > 0 ? -1 : 1, -1.2, 0.5, -0.9); return 15;
      }
      case 'attack': case 'smash': {
        const b = this.blow(m), h = this.hand, o = h > 0 ? -1 : 1; this.hips(1.04, 0.30, 0.14 * b.hit); p[SX] = mix(0.35, 0.62, b.hit) - b.up * 0.5; p[SY] = h * (b.up * 0.45 - b.hit * 0.6); p[DX] = -0.05; p[JAW] = 0.85;
        this.arm(h, mix(-0.8, -0.75, b.hit) - b.up * 1.9, 0.5 * b.up - 0.55 * b.hit, -0.7 + 0.55 * b.hit); this.arm(o, -0.5 - b.hit * 0.4, 0.45, -0.9); return b.hit > 0.9 ? 42 : 12;
      }
      case 'stagger': {
        const k = 1 - ease(m.state_t / 0.5); this.hips(1.06, -0.12 * k, -0.12 * k); p[SX] = 0.3 - 0.75 * k; p[SY] = this.hand * 0.4 * k; p[DX] = -0.6 * k; p[DZ] = 0.5 * k; p[JAW] = 0.5; this.arms(-0.5 * k, 0.2 + 0.95 * k, -0.6); return 24;
      }
      case 'flee': this.hips(1.05, 0.42); p[SX] = 0.55; p[DX] = 0.25; p[DY] = twitch(t, 0.8, 0.12, s) * 0.8; p[JAW] = 0.05; this.arms(0.55, 0.32, -0.5); p[SWING] = 0.35; return 11;
    }
    if (this.cry > 0) {
      // The scream: head right back, both halves of the jaw as far as they go, arms forgotten.
      const k = ease(this.cry / 0.25); p[HRX] = mix(p[HRX], 0.0, k); p[SX] = mix(p[SX], -0.22, k); p[DX] = mix(p[DX], -0.75, k); p[DY] *= 1 - k; p[DZ] = 0.06 * Math.sin(t * 41); p[JAW] = mix(p[JAW], 1.25 + 0.05 * Math.sin(t * 60), k); this.arms(0.35, 0.55, -0.35); return 16;
    }
    return 9;
  }

  private lurker(m: MonsterPose): number {
    const t = this.t, s = this.seed, breath = Math.sin(t * 2.3), low = twitch(t, 3.1, 0.5, s) * 0.03;
    // Folded in half, knuckles down, elbows above the spine. The head is aimed separately, at whoever is watching.
    this.hips(0.66 + low, 0.42); p[SX] = 0.98 + breath * 0.02; p[DZ] = twitch(t, 2.1, 0.25, s + 1) * 0.35; p[JAW] = 0.06; p[REACH] = 1; this.arms(0.3, 0.6, -1.3, 0, 0.3); p[SWING] = 0;
    switch (m.state) {
      case 'stalk': this.hips(0.60, 0.46); p[SX] = 1.05; p[JAW] = 0.10; break;
      case 'chase': this.hips(0.64, 0.40); p[SX] = 0.92 + 0.12 * Math.sin(this.phase * 6.283 * 2); p[JAW] = 0.45; return 12;
      case 'windup': {
        // Unfolds. It was never short.
        const w = this.draw(m); this.hips(mix(0.66, 0.84, w), mix(0.42, 0.02, w), -0.05); p[SX] = mix(0.98, 0.10, w); p[JAW] = 0.9; p[REACH] = 1 - ease(w * 2.5); this.arms(-1.75, 0.85, -0.65, 0, 0.35); return 18;
      }
      case 'attack': case 'smash': {
        const b = this.blow(m); this.hips(0.70 + 0.12 * b.up, 0.30, 0.24 * b.hit); p[SX] = mix(0.85, 0.55, b.hit) - 0.4 * b.up; p[JAW] = 0.9; p[REACH] = m.state === 'attack' && b.hit < 0.1 ? 1 : 0; this.arms(-1.35 - b.up * 0.6, 0.55 * b.up - 0.16 * b.hit + 0.1, -0.12 - b.up * 0.6, 0, -0.35 + b.up * 0.7); return b.hit > 0.9 ? 40 : 11;
      }
      case 'stagger': {
        // Noise hurts it: down on its heels, hands over the ears.
        const k = 1 - ease((m.state_t - 0.35) / 0.4), shake = Math.sin(t * 46) * 0.04 * k; this.hips(mix(0.62, 0.46, k), 0.35, -0.10 * k); p[SX] = 0.95 + shake; p[DZ] = 0.35 * k + shake * 2; p[JAW] = 0.7 * k; p[REACH] = 1 - k; this.arms(-2.15, 0.62, -2.15, 0, -0.5); return 22;
      }
      case 'flee': this.hips(0.56, 0.50); p[SX] = 1.0 + 0.14 * Math.sin(this.phase * 6.283 * 2); p[JAW] = 0.3; return 13;
    }
    return 8;
  }

  private mimic(m: MonsterPose): number {
    const t = this.t, s = this.seed, still = twitch(t, 5.3, 0.16, s);
    // Nearly right. It stands too still, its elbows fold the wrong way, and the head corrects itself in one jerk.
    this.hips(0.935, 0.02); p[SX] = 0.05; p[SZ] = 0.05 * still; p[DZ] = 0.30 * still; p[DY] = twitch(t, 3.7, 0.12, s + 2) * 0.35; this.arms(-0.06, 0.09, 0.30, 1.15, 0.12); p[SWING] = 0.05;
    switch (m.state) {
      case 'stalk': p[HRX] = 0.05; p[SX] = 0.02; p[DZ] = 0.22 * still; this.arms(0.04, 0.07, 0.24, 1.15, 0.1); p[SWING] = -0.10; break;
      case 'chase': this.hips(0.90, 0.18); p[SX] = 0.22; p[DX] = -0.05; p[DZ] = 0.42 * Math.sign(still || 1); p[DY] = 0; this.arms(0.95, 0.30, 0.42, 0.9, 0.3); p[SWING] = -0.22; p[JAW] = 0.35; return 11;
      case 'windup': {
        const w = this.draw(m); this.hips(0.94, -0.05, -0.04 * w); p[SX] = -0.16 * w; p[DX] = 0.12; p[DZ] = 0.5 * w * this.hand; p[JAW] = w; this.arms(-0.75 * w, 1.35 * w, 0.80 * w, 0.6, 0.6 * w); return 15;
      }
      case 'attack': case 'smash': {
        const b = this.blow(m); this.hips(0.87, 0.16, 0.18 * b.hit); p[SX] = 0.15 + 0.30 * b.hit - 0.2 * b.up; p[DX] = -0.05; p[JAW] = 1; this.arms(-1.42 * b.hit - 0.75 * b.up, 1.35 * b.up - 0.20 * b.hit + 0.1, 0.35 * (1 - b.hit), 0.3, 0.2 - 0.6 * b.hit); return b.hit > 0.9 ? 42 : 10;
      }
      case 'stagger': { const k = 1 - ease(m.state_t / 0.45); this.hips(0.90, -0.05 * k, -0.10 * k); p[SX] = -0.45 * k; p[SY] = 0.5 * k * this.hand; p[DX] = -0.7 * k; p[JAW] = 0.6 * k; this.arms(0.1, 0.15 + 0.7 * k, 0.4, 1); return 24; }
      case 'flee': this.hips(0.90, 0.24); p[SX] = 0.25; p[DY] = 1.5 * this.hand; this.arms(0.5, 0.25, 0.5, 1); p[SWING] = -0.2; return 10;
    }
    return 7;
  }

  private crawler(m: MonsterPose): number {
    const t = this.t, s = this.seed, w2 = this.phase * 6.283;
    this.hips(0.35 + 0.008 * Math.sin(t * 5), 0.06); p[SX] = -0.10; p[DX] = 0.10 + twitch(t, 0.9, 0.07, s) * 0.30; p[DY] = twitch(t, 0.7, 0.06, s + 4) * 0.55; p[DZ] = twitch(t, 1.1, 0.06, s + 8) * 0.4; p[JAW] = 0.15 + 0.15 * Math.max(0, Math.sin(t * 17) * Math.sin(t * 2.1));
    p[HRY] = 0.16 * this.move * Math.sin(w2); p[SY] = -0.28 * this.move * Math.sin(w2 + 0.6);
    switch (m.state) {
      case 'stalk': this.hips(0.29, 0.02); p[DX] = 0.16; p[DZ] *= 0.4; break;
      case 'chase': this.hips(0.31, 0.02); p[DX] = -0.02; p[DY] *= 0.2; p[DZ] *= 0.4; p[JAW] = 0.55; return 14;
      case 'windup': this.hips(0.24, -0.20, -0.10); p[SX] = -0.15; p[DX] = -0.15; p[DY] = 0; p[JAW] = 1; p[REACH] = 0.35; return 20;
      case 'attack': case 'smash': { const b = this.blow(m); this.hips(0.32 + 0.17 * b.hit, -0.30 * b.hit, 0.22 * b.hit); p[SX] = 0.05; p[DX] = -0.05; p[DY] = 0; p[JAW] = b.hit > 0.8 && m.state_t > 0.1 ? 0.1 : 1; p[REACH] = b.hit; return b.hit > 0.9 ? 34 : 13; }
      case 'stagger': { const k = 1 - ease(m.state_t / 0.4); this.hips(0.30 - 0.06 * k, 0, -0.1 * k); p[HRZ] = 0.75 * k * this.hand; p[DZ] = -0.5 * k * this.hand; p[JAW] = 1; return 24; }
      case 'flee': this.hips(0.27, 0.05); p[DX] = 0.25; p[JAW] = 0; return 14;
    }
    return 11;
  }

  private brute(m: MonsterPose): number {
    const t = this.t, breath = Math.sin(t * 1.15);
    // Every breath moves the timber. Arms hang wide because there is no room for them.
    this.hips(1.02, 0.08); p[SX] = 0.20 + breath * 0.035; p[DX] = 0.12; p[DY] = Math.sin(t * 0.45) * 0.35; p[DZ] = Math.sin(t * 0.7) * 0.08; p[JAW] = 0.12 + 0.08 * breath; this.arms(-0.10, 0.17 + breath * 0.02, -0.28); p[SWING] = 0.20;
    switch (m.state) {
      case 'stalk': p[HRX] = 0.12; p[SX] = 0.28; p[DY] = Math.sin(t * 0.6) * 0.4; break;
      case 'chase': this.hips(0.98, 0.22); p[SX] = 0.36; p[DX] = -0.02; p[DY] = 0; p[JAW] = 0.6; this.arms(-0.42, 0.26, -0.70); p[SWING] = 0.48; return 7;
      case 'windup': {
        const w = this.draw(m); this.hips(1.08, -0.02, -0.12 * w); p[SX] = -0.24 * w; p[DX] = -0.10; p[JAW] = w; this.arms(-2.75 * w, 0.20, -0.55 + 0.03 * Math.sin(t * 38)); return 10;
      }
      case 'attack': case 'smash': {
        const b = this.blow(m); this.hips(1.02 - 0.17 * b.hit + 0.06 * b.up, 0.08 + 0.26 * b.hit, 0.16 * b.hit); p[SX] = 0.25 + 0.62 * b.hit - 0.45 * b.up; p[DX] = 0.05; p[JAW] = 0.9; this.arms(-0.35 - 0.32 * b.hit - 2.3 * b.up, 0.14, -0.35 + 0.25 * b.hit); return b.hit > 0.9 ? 34 : 6;
      }
      case 'stagger': { const k = 1 - ease(m.state_t / 0.6); this.hips(0.96, 0, -0.10 * k); p[SX] = 0.2 - 0.36 * k; p[SY] = 0.35 * k * this.hand; p[DX] = -0.35 * k; p[JAW] = 0.7; this.arms(-0.25, 0.25 + 0.45 * k, -0.5); return 16; }
      case 'flee': this.hips(0.98, 0.26); p[SX] = 0.4; p[DX] = 0.3; this.arms(0.15, 0.25, -0.5); p[SWING] = 0.4; return 7;
    }
    return 5;
  }

  // ---------- hiding, waiting, falling: EnemySnap.phase 2 to 5 ----------
  /** Half behind a trunk, leaning out to its own left (2) or right (3), one hand on the bark. It holds its breath: whatever moves is found. */
  private peeking(m: MonsterPose): number {
    const s = m.phase === 2 ? 1 : -1, still = Math.sin(this.t * 0.9), t = this.trunk; p.fill(0); p[WIDE] = 1;
    if (!t.known) {
      // The server stands it just past the edge of a trunk (enemies.rs, cover). No tree there, in a test for one: assume an average one.
      const w = trunkNear(woods.trees, m.x, m.z, 1.2), c = Math.cos(m.yaw), n = Math.sin(m.yaw); t.known = true;
      if (w) { t.x = w.p[0]; t.z = w.p[2]; t.r = trunkRadius(w, m.y + 1.3); } else { t.x = m.x - s * 0.41 * c + 0.55 * n; t.z = m.z + s * 0.41 * n + 0.55 * c; t.r = 0.25; }
    }
    if (this.kind === 'lurker') {
      // It stands up for this, taller than anybody remembered, and only the head and one shoulder come round the tree.
      this.hips(0.80, 0.05, 0.02); p[HX] = -0.27 * s; p[SX] = 0.26 + 0.006 * still; p[SZ] = -0.30 * s; p[HRZ] = -0.09 * s; p[DZ] = -0.42 * s; p[JAW] = 0.03; this.arm(s, 0.02, 0.07, -0.16, 0, 0.05);
    } else {
      this.hips(0.915, 0.03, 0.0); p[HX] = -0.25 * s; p[SX] = 0.08 + 0.005 * still; p[SZ] = -0.32 * s; p[HRZ] = -0.10 * s; p[DZ] = -0.50 * s; p[DX] = 0.03; this.arm(s, -0.02, 0.06, 0.16, 1.15, 0.1);
    }
    p[BARK + (s > 0 ? 1 : 0)] = 1; return 6;
  }
  /** Lifted, it stands up to its full height and forgets everything else. Carried off, it runs as it always runs, with one arm less. */
  private holding(m: MonsterPose): number {
    const t = this.t, shake = Math.sin(t * 37) * 0.03;
    if (this.hold === 2 && this.kind === 'lurker') { this.hips(0.66, 0.40); p[SX] = 0.88 + 0.10 * Math.sin(this.phase * 12.566); p[JAW] = 0.4; p[REACH] = 1; return 12; }
    if (this.kind === 'brute') { const run = ease(m.speed / 3); this.hips(1.03, 0.10 + 0.12 * run); p[SX] = 0.20 + 0.14 * run; p[SZ] = -0.07; p[DX] = 0.10; p[DY] = this.hold === 1 ? -0.55 : 0; p[JAW] = 0.6 + shake; this.arm(1, -0.35, 0.28, -0.6); p[SWING] = 0.35 * run; return 9; }
    p[REACH] = 0; p[SWING] = 0; p[SY] = p[DY] = p[DZ] = 0;
    if (this.kind === 'shrieker') { this.hips(1.16, 0.06, -0.04); p[SX] = 0.20 + shake; p[DX] = 0.34 + shake * 2; p[DZ] = 0.30 * Math.sin(t * 9); p[JAW] = 0.95 + 0.25 * Math.sin(t * 21); this.arms(-1.3, 0.3, -0.6); }
    else if (this.kind === 'lurker') { this.hips(0.86, 0.02, -0.04); p[SX] = 0.10; p[DZ] = 0.25; p[JAW] = 0.9; this.arms(-1.5, 0.3, -0.5); }
    else { this.hips(0.94, 0.0, -0.03); p[SX] = 0.02 + shake; p[DX] = 0.05; p[DZ] = 0.35; p[JAW] = 1; this.arms(-1.4, 0.2, 0.4); }
    return 15;
  }
  /** On a branch: knees at its ears, arms hanging past the wood, the face straight down. */
  private perched(): number {
    const t = this.t, s = this.seed, breath = Math.sin(t * 1.3), sway = Math.sin(t * 0.55 + s); p.fill(0); p[WIDE] = 1; p[SQUAT] = 1;
    if (this.kind === 'crawler') { this.hips(0.21 + 0.005 * breath, 0.30, -0.06); p[SX] = 0.22; p[DX] = 0.85; p[DZ] = twitch(t, 2.9, 0.07, s) * 0.45; p[DY] = twitch(t, 3.7, 0.08, s + 4) * 0.3; p[JAW] = 0.10; return 7; }
    if (this.kind === 'lurker') { this.hips(0.29 + 0.006 * breath, 0.40, -0.23); p[SX] = 0.62 + 0.02 * breath; p[DZ] = twitch(t, 4.3, 0.5, s + 1) * 0.28; p[JAW] = 0.08; this.arms(-0.10 + 0.03 * sway, 0.05, -0.10 - 0.03 * breath, 0, 0.12 + 0.05 * sway); return 6; }
    const h = GAIT[this.kind].hip; this.hips(h * 0.40, 0.40, -0.2); p[SX] = 0.5 + 0.02 * breath; p[DX] = 0.8; p[DZ] = twitch(t, 4.3, 0.4, s + 1) * 0.3; this.arms(-0.08 + 0.03 * sway, 0.10, -0.12); return 6;
  }
  /** Through the air, everything spread. Shot off its branch (`stagger`) it comes down on its back. */
  private falling(m: MonsterPose): number {
    const t = this.t, k = GAIT[this.kind].hip, back = m.state === 'stagger', flail = Math.sin(t * 21); p.fill(0); p[WIDE] = 1; p[FALL] = 1; p[JAW] = 1; this.hips(k * 0.62, back ? -0.85 : 0.72, 0); p[SX] = back ? -0.35 : -0.10; p[DX] = back ? -0.5 : 0.55; p[SZ] = 0.06 * flail;
    if (this.kind === 'crawler') { this.hips(0.34, back ? -0.9 : 0.35, 0); p[DX] = 0.4; return 16; }
    for (const o of [L, R]) { const q = o === L ? 1 : -1; p[o + UX] = (back ? -0.9 : -1.35) + 0.22 * flail * q; p[o + UZ] = 1.05 * q; p[o + FX] = (this.kind === 'mimic' ? 1 : -1) * (0.45 + 0.2 * flail * q); p[o + WX] = -0.3; } return 15;
  }

  /** Only seen when nobody turned the body into a ragdoll. */
  private dead() {
    p.fill(0); p[WIDE] = 1.5; const h = GAIT[this.kind].hip;
    if (this.kind === 'crawler') { this.hips(0.13, 0); p[HRZ] = Math.PI * 0.92 * this.hand; p[JAW] = 0.6; return; }
    this.hips(h * 0.16, 1.45); p[SX] = 0.08; p[DX] = 1.2; p[DZ] = 0.5; this.arms(1.7, 0.7, -0.5); p[JAW] = 0.6;
  }
  /** One leg gone: a lopsided hop. Both gone: it drags itself along on its hands. */
  private lame(l: boolean, r: boolean) {
    if (this.kind === 'crawler') { p[HY] *= 0.8; p[HRZ] += l ? (r ? 0 : 0.28) : -0.28; return; }
    if (l || r) { p[HY] *= 0.93; p[HRZ] += (l ? 1 : -1) * -0.14; p[SZ] += (l ? 1 : -1) * 0.22; return; }
    const w = this.phase * 6.283, pull = Math.sin(w); p[HY] = 0.17; p[HRX] = 1.25; p[SX] = 0.02; p[DX] = -0.1; p[REACH] = 0; p[SWING] = 0; this.arm(1, -1.35 + pull * 0.55, 0.35, -0.5 - pull * 0.5); this.arm(-1, -1.35 - pull * 0.55, 0.35, -0.5 + pull * 0.5);
  }

  // ---------- parameters to joints ----------
  private apply(m: MonsterPose, dt: number, legL: boolean, legR: boolean, eye: THREE.Vector3 | null) {
    const c = this.cur, g = GAIT[this.kind], j = this.joints, at = this.at;
    this.move += ((m.state === 'dead' || m.phase > 3 ? 0 : ease(m.speed / 0.7)) - this.move) * (1 - Math.exp(-10 * dt));
    const stride = Math.min(g.max, g.step + g.perSpeed * m.speed), duty = mix(g.duty[0], g.duty[1], ease((m.speed - 2) / 4)), hz = Math.min(g.top, m.speed * duty / (2 * stride));
    this.phase = (this.phase + (hz + (1 - this.move) * 0.02) * dt) % 1; const w = this.phase * 6.2832, mv = this.move, hop = legL !== legR ? 2.2 : 1;

    const hips = j[at.hips], rx = c[HRX], back = rx + c[SX];
    hips.position.set(c[HX], c[HY] - mv * g.bob * hop * Math.cos(2 * w), c[HZ]);
    hips.quaternion.setFromEuler(_e.set(rx, c[HRY], c[HRZ] + mv * g.roll * Math.sin(w), 'YXZ')); _hip.copy(hips.quaternion);
    j[at.spine_02].quaternion.setFromEuler(_e.set(c[SX], c[SY] + mv * g.roll * 1.6 * Math.sin(w), c[SZ] - mv * g.roll * 1.3 * Math.sin(w), 'YXZ'));
    this.lookAt(c, back, eye, dt);
    const jaw = j[at.jaw], open = c[JAW];
    if (this.kind === 'shrieker') jaw.rotation.x = -open * 0.95; else if (this.kind === 'mimic') jaw.rotation.y = open * 1.05; else jaw.rotation.x = open * (this.kind === 'brute' ? 0.45 : 0.62);

    // Arms from parameters. IK below may take them over (front legs of the lurker and the crawler).
    if (this.kind !== 'crawler') for (let k = 0; k < 2; k++) {
      const o = k ? R : L, s = k ? '_r' : '_l', swing = c[SWING] * mv * Math.sin(w) * (k ? 1 : -1);
      j[at['upperArm' + s]].quaternion.setFromEuler(_e.set(c[o + UX] + swing - back, c[o + UY], c[o + UZ], 'XZY'));
      j[at['forearm' + s]].quaternion.setFromEuler(_e.set(c[o + FX] - Math.max(0, -swing) * 0.5 * Math.sign(-c[o + FX] || 1), 0, c[o + FZ], 'XZY'));
      const h = at['hand' + s]; if (h !== undefined) j[h].quaternion.setFromEuler(_e.set(c[o + WX], 0, c[o + WZ], 'XZY'));
    } else for (let k = 0; k < 2; k++) {
      const s = k ? -1 : 1, tap = Math.max(0, twitch(this.t, 0.55, 0.08, this.seed + k * 5)); j[at[k ? 'mid_r' : 'mid_l']].quaternion.setFromEuler(_e.set(0.35 * Math.sin(w + k * 3) * mv - 0.5 * tap, 0, s * (0.10 + 0.18 * tap - 0.35 * (0.66 - c[HY])), 'XZY'));
    }

    for (const { leg, a, b, foot } of this.legs) {
      const cyc = (this.phase + leg.phase) % 1, sw = (cyc - duty) / (1 - duty), swing = sw > 0; let z = swing ? mix(-stride, stride, ease(sw)) : mix(stride, -stride, cyc / duty), lift = swing ? Math.sin(sw * Math.PI) * g.lift : 0;
      const alone = (leg.side > 0 ? legL : legR) && legL !== legR && !leg.front; if (alone) { z *= 0.35; lift = Math.max(0, Math.sin(w * 2)) * 0.10; }
      z *= mv; lift *= mv;
      _t.set(leg.side * leg.x * c[WIDE], leg.ankle + lift, leg.z + z);
      if (m.state === 'dead') _t.y += this.kind === 'crawler' ? 0.28 : 0;
      if (leg.front && this.kind === 'crawler' && c[REACH] > 0) { const k = c[REACH]; _t.x = mix(_t.x, leg.side * 0.13, k); _t.y = mix(_t.y, 0.52, k); _t.z = mix(_t.z, 0.72, k); }
      if (c[SQUAT] > 0.001) this.squat(leg, c[SQUAT]);
      if (c[FALL] > 0.001) { const k = c[FALL], h = c[HY], l = leg.l1 + leg.l2; _t.x = mix(_t.x, leg.side * (leg.x + 0.42 * l), k); _t.y = mix(_t.y, h - (leg.front ? 0.30 : 0.42) * l + 0.06 * Math.sin(this.t * 23 + leg.side), k); _t.z = mix(_t.z, leg.z + (leg.front ? 0.30 : -0.45) * l, k); }
      const weight = leg.front && this.kind === 'lurker' ? c[REACH] * (this.hold === 2 && leg.side < 0 ? 1 - this.clutch : 1) : 1; if (weight < 0.01) continue;
      this.ik(leg, a, b, foot, weight, swing ? 0.5 * Math.sin(sw * Math.PI) * mv : 0);
    }
    this.clutch = clamp(this.clutch + (this.held > 0 ? dt / 0.14 : -dt / 0.25), 0, 1);
    if (this.clutch > 0) for (let i = 0; i < this.grips.length; i++) { const o = this.grips[i], w = CLUTCH[this.kind][this.hold - 1][o.leg.side > 0 ? 0 : 1]; if (!w) continue; _t.set(w[0], w[1] + 0.012 * Math.sin(this.t * 33 + i), w[2]); this.ik(o.leg, o.a, o.b, -1, ease(this.clutch), 0); if (o.hand >= 0) this.lay(o, w, ease(this.clutch)); }
    for (let i = 0; i < this.holds.length; i++) { const k = c[BARK + (this.holds[i].leg.side > 0 ? 0 : 1)]; if (k > 0.01) this.grip(m, this.holds[i], k); }
  }

  /** Moves a foot from the ground to the branch, which is two hands wide: hind legs close together under the chin, the crawler's front legs over the edge. */
  private squat(leg: Leg, k: number) {
    let x = 0.095, y = leg.ankle, z = 0.03; if (this.kind === 'crawler') { x = leg.front ? 0.15 : 0.10; y = leg.front ? -0.20 + 0.015 * Math.sin(this.t * 1.1 + leg.side) : 0.01; z = leg.front ? 0.17 : -0.05; } else if (this.kind !== 'lurker') { x = 0.10; z = 0.05; }
    _t.set(mix(_t.x, leg.side * x, k), mix(_t.y, y, k), mix(_t.z, z, k));
  }

  /** Lays a hand round the edge of the trunk: the wrist behind it, the fingers over the bark on the side people see. */
  private grip(m: MonsterPose, o: { leg: Leg; a: number; b: number; hand: number }, k: number) {
    const t = this.trunk, s = -o.leg.side, c = Math.cos(m.yaw), n = Math.sin(m.yaw), dx = t.x - m.x, dz = t.z - m.z, x = dx * c - dz * n, z = dx * n + dz * c, long = this.kind === 'lurker', R = t.r + (long ? 0.09 : 0.055), up = long ? 1.26 : 1.36;
    // Angles from the edge of the trunk that it leans past: a little behind that edge, and well round the front.
    const a = long ? -0.50 : -0.18, b = long ? 1.12 : 0.92; _t.set(x + s * R * Math.cos(a), up, z + R * Math.sin(a)); this.ik(o.leg, o.a, o.b, -1, k, 0);
    if (o.hand < 0) return; const F = this.joints[o.hand], A = this.joints[o.a], B = this.joints[o.b];
    // Fingers along the bark (-Y of the hand), palm (+Z or -Z, as modelled) towards the middle of the tree.
    _y.set(x + s * R * Math.cos(b), up - 0.10, z + R * Math.sin(b)).sub(_t).normalize().negate(); _d.set(x, up, z).sub(_t).setY(0); _d.addScaledVector(_y, -_d.dot(_y)).normalize(); _z.copy(_d).multiplyScalar(PALM); _x.crossVectors(_y, _z);
    _q2.setFromRotationMatrix(_m.makeBasis(_x, _y, _z)); _q.copy(_hip).multiply(this.joints[this.at.spine_02].quaternion).multiply(A.quaternion).multiply(B.quaternion).invert().multiply(_q2); F.quaternion.slerp(_q, k);
  }

  /** Fingers of a hand that holds: down over the face for the high one, round the ribs or the neck for the others. */
  private lay(o: { leg: Leg; a: number; b: number; hand: number }, w: readonly [number, number, number], k: number) {
    const over = this.kind === 'lurker' && o.leg.side < 0 && this.hold === 1, s = o.leg.side; if (over) _y.set(-0.1, 0.92, -0.35); else if (this.hold === 2) _y.set(0.2, 0.3, 0.9); else _y.set(s * 0.75, 0.1, -0.65); _y.normalize();
    _d.set(0, over ? w[1] - 0.2 : w[1], over ? 0.75 : 0.80).sub(_v.set(w[0], w[1], w[2])); _d.addScaledVector(_y, -_d.dot(_y)).normalize(); _z.copy(_d).multiplyScalar(PALM); _x.crossVectors(_y, _z);
    _q2.setFromRotationMatrix(_m.makeBasis(_x, _y, _z)); _q.copy(_hip).multiply(this.joints[this.at.spine_02].quaternion).multiply(this.joints[o.a].quaternion).multiply(this.joints[o.b].quaternion).invert().multiply(_q2); this.joints[o.hand].quaternion.slerp(_q, k);
  }

  /** Puts the end of a two-bone limb at _t (monster frame). The knee bends in the plane turned by leg.bend. */
  private ik(leg: Leg, a: number, b: number, foot: number, weight: number, toe: number) {
    const A = this.joints[a], B = this.joints[b], hips = this.joints[this.at.hips]; let base = _inv.copy(_hip);
    _v.copy(this.rest[a]);
    if (leg.front) { const sp = this.joints[this.at.spine_02]; _v.applyQuaternion(sp.quaternion).add(this.rest[this.at.spine_02]); base = base.multiply(sp.quaternion); }
    _v.applyQuaternion(_hip).add(hips.position); _d.copy(_t).sub(_v).applyQuaternion(_q2.copy(base).invert());
    const d = clamp(_d.length(), Math.abs(leg.l1 - leg.l2) + 0.02, leg.l1 + leg.l2 - 0.002), l1 = leg.l1, l2 = leg.l2; _d.normalize();
    const lean = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1)), knee = Math.PI - Math.acos(clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1));
    _q.setFromUnitVectors(DOWN, _d).multiply(_q2.setFromAxisAngle(Y, leg.bend * leg.side)).multiply(_q2.setFromAxisAngle(X, -lean));
    if (weight < 1) A.quaternion.slerp(_q, weight); else A.quaternion.copy(_q);
    _q.setFromAxisAngle(X, knee); if (weight < 1) B.quaternion.slerp(_q, weight); else B.quaternion.copy(_q);
    if (foot < 0) return;
    // Soles stay level, toes lift in the swing. The lurker's hands lie flat with the fingers forward.
    const flat = leg.front ? -1.42 + toe * 1.4 : toe; _q.copy(base).multiply(A.quaternion).multiply(B.quaternion).invert().multiply(_q2.setFromAxisAngle(X, flat));
    const F = this.joints[foot]; if (weight < 1) F.quaternion.slerp(_q, weight); else F.quaternion.copy(_q);
  }

  private headQ = new THREE.Quaternion();
  private lookAt(c: Float32Array, back: number, eye: THREE.Vector3 | null, dt: number) {
    const head = this.joints[this.at.head];
    _q.setFromEuler(_e.set(c[DX] - back, c[DY], c[DZ], 'YXZ'));
    if (this.kind === 'lurker') {
      // Always turned to you, further round than a neck goes.
      const sp = this.joints[this.at.spine_02], hips = this.joints[this.at.hips]; let yaw = 0, pitch = 0;
      _head.copy(this.rest[this.at.head]).applyQuaternion(sp.quaternion).add(this.rest[this.at.spine_02]).applyQuaternion(_hip).add(hips.position);
      if (eye) { _d.copy(eye).sub(_head); yaw = clamp(Math.atan2(_d.x, _d.z), -2.5, 2.5); pitch = clamp(-Math.atan2(_d.y, Math.hypot(_d.x, _d.z)), -0.7, mix(0.6, 1.25, c[SQUAT])); } else pitch = 0.9 * c[SQUAT];
      _q2.copy(_hip).multiply(sp.quaternion).invert(); _q.setFromEuler(_e.set(pitch, yaw, c[DZ], 'YXZ')).premultiply(_q2);
      this.headQ.slerp(_q, 1 - Math.exp(-7 * dt)); head.quaternion.copy(this.headQ); return;
    }
    head.quaternion.copy(_q);
  }
}
const _b = { up: 0, hit: 0 };
