// Procedural poses for the five hosts and the two that end a chapter (their moves are in BossMoves.ts). No clips: every frame a pose is derived from state, state_t, speed and voice.
// Rig frame: +X left, +Y up, +Z forward, identity at rest with every limb hanging along -Y, so rotating about X by a
// negative angle swings a limb forward. Feet are placed by two-bone IK in the monster's own frame; that is what keeps
// them on the ground at any speed. Everything eases in parameter space, nothing is allocated per frame.
import * as THREE from 'three';
import design from '../../../shared/game_design.json';
import type { MonsterPose } from '../net/MonsterPose';
import { BossMind, poseBoss, type BossKind } from './BossMoves';
import { trunkNear, trunkRadius, woods } from '../world/terrain';

export type HostKind = 'shrieker' | 'lurker' | 'mimic' | 'crawler' | 'brute' | BossKind;
export const HOSTS: readonly HostKind[] = ['shrieker', 'lurker', 'mimic', 'crawler', 'brute', 'matriarch', 'abomination'];
export const isBoss = (k: string): k is BossKind => k === 'matriarch' || k === 'abomination';

/** Pose parameters. Pitches of head and arms are measured against the world, so a folded back does not drag them along. */
export const HY = 0, HZ = 1, HRX = 2, HRY = 3, HRZ = 4, SX = 5, SY = 6, SZ = 7, DX = 8, DY = 9, DZ = 10, JAW = 11, SWING = 12, REACH = 13, WIDE = 14, L = 15, R = 22; // for BossMoves as well
/** Hips to the side; a hand on the bark, left and right; how much it squats on a branch, how much it falls. */
export const HX = 29, BARK = 30, SQUAT = 32, FALL = 33;
/** Neck of the shrieker (pitch against the world, yaw, roll); how much it twitches, 1 = as usual; how carefully it puts its feet; the lurker's short
 *  hand against its chest, and its long one trailing on the ground. */
export const NX = 34, NY = 35, NZ = 36, TWITCH = 37, CREEP = 38, TUCK = 39, DRAG = 40;
/** Bosses: how far throat or plates are open; the boom (upper, fore, hook against the world, and its yaw); how deep it still sits in the ground; the wrists, where
 *  they are held (x, y, z in its own frame, weight), left and right; a lifted foot (the Matriarch's right one, both front ones of the other); feet drawn back. */
export const OPEN = 41, BU = 42, BF = 43, BW = 44, BT = 45, SINK = 46, WL = 47, WR = 51, STOMP = 55, BACK = 56, N = 57;
/** Offsets inside an arm block: upper pitch, twist, spread; forearm bend, roll; hand bend, roll. */
export const UX = 0, UY = 1, UZ = 2, FX = 3, FZ = 4, WX = 5, WZ = 6;

/** a, b, foot = joints; x, z = where the foot rests; bend = which way the knee points (0 forward, positive outward). A foot without a joint of its own
 *  turns with the shin: toe and heel say how far it reaches, so that the shin is lifted instead of driving them into the ground. */
interface Leg { a: string; b: string; foot?: string; side: 1 | -1; l1: number; l2: number; ankle: number; x: number; z: number; phase: number; bend: number; front?: boolean; toe: number; heel: number }
interface Gait { hip: number; step: number; perSpeed: number; max: number; lift: number; duty: [number, number]; top: number; bob: number; roll: number }
const pair = (a: string, b: string, foot: string | undefined, l1: number, l2: number, ankle: number, x: number, z: number, phase: number, bend: number, front = false, toe = 0, heel = 0): Leg[] =>
  ([1, -1] as const).map(s => { const k = s > 0 ? '_l' : '_r'; return { a: a + k, b: b + k, foot: foot && foot + k, side: s, l1, l2, ankle, x, z, phase: s > 0 ? phase : phase + 0.5, bend, front, toe, heel }; });
const LEGS: Record<HostKind, Leg[]> = {
  shrieker: pair('thigh', 'shin', undefined, 0.48, 0.62, 0.0, 0.12, 0, 0, 0.1, false, 0.10),
  // On three: its left hand reaches the ground, the right one never did.
  lurker: [...pair('thigh', 'shin', undefined, 0.42, 0.42, 0.06, 0.13, -0.08, 0, 0.45, false, 0.15, 0.07), pair('upperArm', 'forearm', 'hand', 0.52, 0.54, 0.07, 0.24, 0.46, 0.25, 2.3, true)[0]],
  mimic: pair('thigh', 'shin', undefined, 0.44, 0.44, 0.07, 0.10, 0, 0, 0.1, false, 0.17, 0.08),
  crawler: [...pair('thigh', 'shin', undefined, 0.30, 0.35, 0.01, 0.215, -0.225, 0.5, 1.30, false, 0.045), ...pair('upperArm', 'forearm', undefined, 0.28, 0.38, 0.01, 0.205, 0.175, 0, 1.60, true, 0.075)],
  brute: pair('thigh', 'shin', 'foot', 0.49, 0.49, 0.12, 0.27, 0, 0, 0.25),
  matriarch: pair('thigh', 'shin', 'foot', 0.80, 0.76, 0.14, 0.36, 0, 0, 0.35),
  abomination: [...pair('thigh', 'shin', 'foot', 0.60, 0.52, 0.10, 0.54, 0.38, 0, 0.45), ...pair('hind', 'hock', 'hoof', 0.60, 0.52, 0.10, 0.50, -0.50, 0.5, 0.75)],
};
/** Left upper arm and forearm, then the right ones. bend: the elbow points down and out. */
const arms = (lu: number, lf: number, ru: number, rf: number, bend: number): Leg[] => [pair('upperArm', 'forearm', undefined, lu, lf, 0, 0, 0, 0, bend, true)[0], pair('upperArm', 'forearm', undefined, ru, rf, 0, 0, 0, 0, bend, true)[1]];
/** The arms of those who hide behind trunks. */
const HOLD: Partial<Record<HostKind, Leg[]>> = { lurker: arms(0.52, 0.54, 0.40, 0.42, 2.5), mimic: arms(0.37, 0.42, 0.37, 0.42, 2.6) };
/** The arms that hold somebody, beat on things or try a handle, down to the wrist. */
const ARMS: Partial<Record<HostKind, Leg[]>> = { ...HOLD, shrieker: arms(0.44, 0.52, 0.44, 0.52, 2.4), brute: arms(0.60, 0.72, 0.70, 0.62, 2.2), matriarch: arms(1.02, 1.04, 1.02, 1.04, 2.1), abomination: arms(0.95, 0.95, 0.95, 0.95, 2.2) };
/** Where the wrists go while they hold somebody (Grab.ts places the body to match), left and right in the monster's frame. Null = that arm is free. */
type Wrist = readonly [number, number, number] | null;
const CLUTCH: Record<HostKind, readonly [lift: readonly [Wrist, Wrist], drag: readonly [Wrist, Wrist]]> = {
  shrieker: [[[0.17, 1.40, 0.56], [-0.19, 1.22, 0.54]], [[0.17, 1.40, 0.56], [-0.19, 1.22, 0.54]]],
  // One hand round the ribs, the other flat on the face.
  lurker: [[[0.20, 1.22, 0.62], [-0.03, 1.94, 0.40]], [null, [-0.14, 1.24, 0.42]]],
  mimic: [[[0.13, 1.60, 0.52], [-0.13, 1.60, 0.52]], [[0.13, 1.60, 0.52], [-0.13, 1.60, 0.52]]],
  brute: [[null, [-0.96, 0.98, 0.46]], [null, [-0.96, 0.98, 0.46]]], crawler: [[null, null], [null, null]],
  matriarch: [[[0.24, 2.02, 1.34], [-0.24, 1.90, 1.34]], [null, null]], abomination: [[[0.30, 2.02, 1.44], [-0.30, 1.88, 1.44]], [null, null]],
};
/** Seconds one beat of a decoy is on its way down, and how long after it the arms come up again for the next (predator.rs beats every 1.3 s). */
const BEAT = { down: 0.07, rest: 0.34, up: 1.15, end: 1.75 };
/** A hand stays on the handle this long after a beat; the next one comes after 1.5 s. */
const HANDLE = 1.7;
const GAIT: Record<HostKind, Gait> = {
  shrieker: { hip: 0.98, step: 0.30, perSpeed: 0.052, max: 0.66, lift: 0.17, duty: [0.62, 0.40], top: 6.5, bob: 0.035, roll: 0.05 },
  lurker: { hip: 0.86, step: 0.20, perSpeed: 0.045, max: 0.46, lift: 0.13, duty: [0.62, 0.44], top: 6.0, bob: 0.025, roll: 0.09 },
  mimic: { hip: 0.93, step: 0.26, perSpeed: 0.045, max: 0.55, lift: 0.10, duty: [0.62, 0.40], top: 6.0, bob: 0.03, roll: 0.03 },
  crawler: { hip: 0.42, step: 0.10, perSpeed: 0.024, max: 0.24, lift: 0.09, duty: [0.58, 0.46], top: 9.0, bob: 0.012, roll: 0.05 },
  brute: { hip: 1.04, step: 0.28, perSpeed: 0.045, max: 0.48, lift: 0.15, duty: [0.66, 0.54], top: 4.0, bob: 0.045, roll: 0.07 },
  matriarch: { hip: 1.60, step: 0.34, perSpeed: 0.065, max: 0.80, lift: 0.26, duty: [0.68, 0.46], top: 3.6, bob: 0.055, roll: 0.055 },
  abomination: { hip: 1.04, step: 0.20, perSpeed: 0.040, max: 0.46, lift: 0.20, duty: [0.64, 0.48], top: 5.5, bob: 0.030, roll: 0.045 },
};

const _base = new THREE.Quaternion(), _j = { x: 0, y: 0, z: 0 }, _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _hip = new THREE.Quaternion(), _inv = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _d = new THREE.Vector3(), _t = new THREE.Vector3(), _head = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _m = new THREE.Matrix4();
/** Which way the palms look in the hand's own space. */
const PALM = 1;
const DOWN = new THREE.Vector3(0, -1, 0), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
const clamp = THREE.MathUtils.clamp, mix = THREE.MathUtils.lerp, ease = (x: number) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
const hash = (n: number) => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };
/** Holds a random value in -1..1 and snaps to the next: how things move that forgot what necks are for. */
const twitch = (t: number, every: number, snap: number, seed: number) => {
  const k = Math.floor(t / every), f = t - k * every, a = hash(k + seed) * 2 - 1, b = hash(k + 1 + seed) * 2 - 1; return a + (b - a) * ease((f - every + snap) / snap);
};
export const p = new Float32Array(N);
/** Holds a value, forgets, and snaps to another after anything between `min` and `max` seconds, mostly sooner. One time in four a second jerk follows at once. */
class Tic {
  v = 0; private a = 0; private b = 0; private f = 1; private wait: number;
  constructor(private rnd: () => number, private min: number, private max: number, private snap: number) { this.wait = rnd() * max; }
  step(dt: number): number {
    if ((this.wait -= dt) <= 0) { const k = this.rnd(); this.a = this.v; this.b = this.rnd() * 2 - 1; this.f = 0; this.wait = this.rnd() < 0.25 ? this.snap * 1.5 : this.min + (this.max - this.min) * k * k; }
    if (this.f < 1) { this.f = Math.min(1, this.f + dt / this.snap); this.v = this.a + (this.b - this.a) * ease(this.f); } return this.v;
  }
}
/** One foot on the ground: where it stands in the world, where it came from, and how far a small step has got (1 = it stands). */
interface Plant { x: number; z: number; fx: number; fz: number; k: number; on: boolean; /** Height its shin needs so that the toes stay above the ground. */ sole: number }

export class MonsterAnim {
  /** Seconds left of a scream. Set by MonsterView.cry. */
  cry = 0;
  /** Somebody in its hands: 1 lifted, 2 carried off. Set by MonsterView.hold; `held` = frames until it lets go unless asked again. */
  hold: 1 | 2 = 1; held = 0;
  /** Seconds since it beat on something, since it last tried a handle, and which beat that was. Set by MonsterView.event. */
  beatT = 9; rattleT = 9; rattles = 0;
  /** Bosses only. Set by MonsterView from the `boss` events. */
  readonly mind: BossMind | null;
  /** How bright what is behind the zip or the plates burns; and a torch is on it: only then does it do what no spine does. */
  glow = 0; lit = false; private litT = 0; private wrongWait = 9; private wrong = 0; private wrongT = 0;
  /** Which way it moves in its own frame (left, forward), eased, and how sideways that is, 0..1. */
  private dx = 0; private dz = 1; private side = 0; private wx = NaN; private wz = NaN;
  private tics: { roll: Tic; yaw: Tic; arm: Tic; jaw: Tic }; private rnd: () => number;
  /** The head that turns too far: seconds until it does, seconds left of it, which way, and how far it is round now. */
  private overWait: number; private overT = 0; private overTo = 0; private over = 0;
  private plants: Plant[]; private bark = { x: 0, z: 0, r: 0, known: false }; private lean = 0;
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
    let n = (id * 2654435761) >>> 0; this.rnd = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
    this.mind = isBoss(kind) ? new BossMind(kind) : null; this.wrongWait = 6 + this.rnd() * 22;
    const fast = kind === 'crawler' ? 0.35 : kind === 'brute' || this.mind ? 2 : 1, tic = (min: number, max: number, snap: number) => new Tic(this.rnd, min * fast, max * fast, snap);
    this.tics = { roll: tic(0.5, 5, 0.08), yaw: tic(0.8, 6, 0.10), arm: tic(1.2, 9, 0.07), jaw: tic(0.6, 7, 0.09) }; this.overWait = 3 + this.rnd() * 9;
    this.plants = LEGS[kind].map(() => ({ x: 0, z: 0, fx: 0, fz: 0, k: 1, on: false, sole: 0 }));
    this.follow = kind === 'crawler' ? [] : ['upperArm_l', 'upperArm_r', 'forearm_l', 'forearm_r', 'hand_l', 'hand_r'].filter(n => index[n] !== undefined).map(n => ({ i: index[n], q: new THREE.Quaternion() }));
  }

  /** gone = severed joints by JSON limb bit; eye = the viewer in the monster's own frame, or null. */
  update(m: MonsterPose, dt: number, legL: boolean, legR: boolean, eye: THREE.Vector3 | null) {
    this.t += dt; if (this.cry > 0) this.cry -= dt; this.beatT += dt; this.rattleT += dt; this.drift(m, dt);
    p.fill(0); p[WIDE] = p[TWITCH] = 1; const boss = this.mind, ph = boss ? 0 : m.phase; if (boss) { boss.held = this.held > 0; boss.step(m, dt); }
    let rate = boss ? poseBoss(boss, m, this.t, this.cur) : this[this.kind as Exclude<HostKind, BossKind>](m);
    if (boss) this.glow = boss.glow;
    else if (m.state === 'dead') { this.dead(); rate = 9; }
    else if (m.phase > 3 && this.kind !== 'brute') rate = m.phase === 4 ? this.perched() : this.falling(m);
    else if (m.phase > 1 && this.holds.length) rate = this.peeking(m);
    else {
      if (this.beatT < BEAT.end) rate = this.beating(m); else if (this.rattleT < HANDLE + 0.4) rate = this.trying();
      if (!legL || !legR) this.lame(legL, legR); else if (this.side > 0.02 && m.state === 'chase') rate = Math.max(rate, this.darting());
    }
    if (this.held > 0) { this.held--; if (!boss) rate = this.holding(m); }
    if (m.phase !== 2 && m.phase !== 3) this.trunk.known = false;
    if (ph > 1 || m.state === 'dead' || this.held > 0) p[TWITCH] *= 0.4;
    p[JAW] = Math.max(p[JAW], m.voice);
    const c = this.cur, k = this.fresh ? 1 : 1 - Math.exp(-rate * dt); this.fresh = false;
    for (let i = 0; i < N; i++) c[i] += (p[i] - c[i]) * k;
    this.apply(m, dt, legL, legR, eye); this.unnatural(m, dt);
    if (ph !== this.phaseWas) { const hid = (v: number) => v === 2 || v === 3; if (this.phaseWas >= 0) { this.soft = 1; this.fade = m.state !== 'chase' && (hid(ph) || hid(this.phaseWas)) ? 1.1 : 0.22; } this.phaseWas = ph; }
    const near = 1 - this.soft * Math.exp((this.fade > 0.5 ? -4.5 : -13) * dt); this.soft = Math.max(0, this.soft - dt / this.fade);
    for (const o of this.follow) { const q = this.joints[o.i].quaternion; if (near < 1) q.copy(o.q.slerp(q, near)); else o.q.copy(q); }
  }

  /** Where the ground goes under it. Snapshots only carry a speed, so the way is measured; a jump of more than a metre is a respawn. */
  private drift(m: MonsterPose, dt: number) {
    const x = m.x - this.wx, z = m.z - this.wz, d = Math.hypot(x, z); this.wx = m.x; this.wz = m.z; if (!(d < 1)) { for (const o of this.plants) o.on = false; return; }
    let lx = 0, lz = 1; if (d > 0.15 * dt && d > 1e-5) { const c = Math.cos(m.yaw), n = Math.sin(m.yaw); lx = (x * c - z * n) / d; lz = (x * n + z * c) / d; } else if (m.speed < 0.2) { lx = this.dx; lz = this.dz; }
    const k = 1 - Math.exp(-14 * dt); this.dx += (lx - this.dx) * k; this.dz += (lz - this.dz) * k; const l = Math.hypot(this.dx, this.dz); if (l < 0.05) { this.dx = lx; this.dz = lz; } else { this.dx /= l; this.dz /= l; }
    const to = m.speed > 1.5 ? ease((Math.abs(this.dx) - 0.55) / 0.35) : 0; this.side += (to - this.side) * (1 - Math.exp(-(to > this.side ? 18 : 9) * dt)); this.lean += (this.side * Math.sign(this.dx) - this.lean) * (1 - Math.exp(-16 * dt));
  }

  /** Rarely, and only with a torch on it: the head goes round to the back in one jerk, or the back grows by a third. Then nothing has happened. */
  private unnatural(m: MonsterPose, dt: number) {
    const spine = this.joints[this.at.spine_02], calm = this.held > 0 || m.state === 'dead' || m.state === 'grab' || (this.mind !== null && this.mind.mv !== 0); this.litT = this.lit ? this.litT + dt : 0;
    if (this.wrong && (calm || !this.lit)) this.wrongT = Math.max(this.wrongT, 1.1);
    if (!this.wrong) { if (calm || this.litT < 0.4 || (this.wrongWait -= dt) > 0) return; this.wrong = (this.kind === 'shrieker' || this.kind === 'mimic') && this.rnd() < 0.5 ? 2 : 1; this.wrongT = 0; this.wrongWait = 22 + 40 * this.rnd(); }
    this.wrongT += dt; const t = this.wrongT, k = this.wrong === 1 ? ease(t / 0.07) * (1 - ease((t - 1.1) / 0.09)) : ease(t / 0.9) * (1 - ease((t - 1.1) / 0.08));
    if (this.wrong === 1) this.joints[this.at.head].quaternion.multiply(_q.setFromAxisAngle(Y, Math.PI * k * this.hand)); else spine.scale.set(1 - 0.10 * k, 1 + 0.34 * k, 1 - 0.10 * k);
    if (t > 1.2) { this.wrong = 0; spine.scale.set(1, 1, 1); }
  }
  /** Before this body changes hands. */
  settle() { this.wrong = 0; this.joints[this.at.spine_02].scale.set(1, 1, 1); }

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
    const t = this.t, breath = Math.sin(t * 1.7), run = ease((m.speed - 2.8) / 2.6), s = this.seed;
    // Knees soft, shoulders hung on the spine like a coat, and the head carried in front of all that on its own time.
    this.hips(0.92, 0.13, -0.17); p[SX] = 0.36 + breath * 0.03; p[NX] = 0.36 + 0.05 * Math.sin(t * 0.7 + s); p[NY] = 0.20 * Math.sin(t * 0.43 + s); p[NZ] = 0.16 * Math.sin(t * 0.57 + s * 2); p[DX] = 0.06 + breath * 0.02; p[JAW] = 0.07 + 0.05 * breath;
    this.arms(-0.10, 0.05 + breath * 0.012, -0.20); p[SWING] = 0.10;
    switch (m.state) {
      case 'stalk':
        // The neck goes first and comes back, like a bird that is listening.
        this.hips(0.87, 0.20, -0.08); p[SX] = 0.44; p[NX] = 0.62 + 0.22 * Math.sin(t * 1.3); p[NY] = 0.55 * Math.sin(t * 0.9); p[DX] = 0.0; p[DY] = 0.35 * Math.sin(t * 0.9 + 0.6); p[JAW] = 0.16; this.arms(-0.62, 0.14, -1.25); p[SWING] = 0.16; break;
      case 'chase':
        this.hips(0.88, 0.24 + run * 0.16); p[SX] = 0.40; p[NX] = 0.95 + 0.10 * Math.sin(this.phase * 12.566); p[NZ] = 0.22 * Math.sin(this.phase * 6.283); p[DX] = -0.20; p[JAW] = 0.62 + 0.12 * Math.sin(t * 23); p[TWITCH] = 0.6;
        this.arms(-0.95, 0.24, -0.42); p[SWING] = 0.55; return 11;
      case 'windup': {
        const w = this.draw(m), h = this.hand; this.hips(0.97, 0.02, -0.06 * w); p[SX] = 0.1 - 0.12 * w; p[SY] = h * 0.45 * w; p[NX] = 0.2 - 0.75 * w; p[NZ] = 0; p[DX] = -0.10; p[JAW] = 1.0;
        this.arm(h, -2.65 * w, 0.55, -0.85 + 0.05 * Math.sin(t * 50)); this.arm(h > 0 ? -1 : 1, -1.2, 0.5, -0.9); return 15;
      }
      case 'attack': case 'smash': {
        const b = this.blow(m), h = this.hand, o = h > 0 ? -1 : 1; this.hips(0.88, 0.30, 0.14 * b.hit); p[SX] = mix(0.35, 0.62, b.hit) - b.up * 0.5; p[SY] = h * (b.up * 0.45 - b.hit * 0.6); p[NX] = 0.3 + 0.95 * b.hit; p[NY] = 0; p[DX] = -0.10; p[JAW] = 1.05;
        this.arm(h, mix(-0.8, -0.75, b.hit) - b.up * 1.9, 0.5 * b.up - 0.45 * b.hit, -0.7 + 0.55 * b.hit); this.arm(o, -0.5 - b.hit * 0.4, 0.45, -0.9); return b.hit > 0.9 ? 42 : 12;
      }
      case 'stagger': {
        const k = 1 - ease(m.state_t / 0.5); this.hips(0.89, -0.12 * k, -0.12 * k); p[SX] = 0.3 - 0.75 * k; p[SY] = this.hand * 0.4 * k; p[NX] = 0.3 - 1.1 * k; p[NZ] = 0.7 * k * this.hand; p[DX] = -0.7 * k; p[DZ] = 0.5 * k; p[JAW] = 0.6; this.arms(-0.5 * k, 0.2 + 0.95 * k, -0.6); return 24;
      }
      case 'flee': this.hips(0.88, 0.42); p[SX] = 0.55; p[NX] = 1.1; p[NY] = twitch(t, 0.8, 0.12, s) * 0.8; p[DX] = 0.25; p[JAW] = 0.05; this.arms(0.55, 0.32, -0.5); p[SWING] = 0.35; return 11;
    }
    if (this.cry > 0) {
      // The scream: the neck straightens, link by link, the head goes right back, and the jaw comes apart.
      const k = ease(this.cry / 0.25); p[HRX] = mix(p[HRX], 0.0, k); p[SX] = mix(p[SX], -0.18, k); p[NX] = mix(p[NX], -0.30, k); p[NY] *= 1 - k; p[NZ] = 0.05 * Math.sin(t * 37); p[DX] = mix(p[DX], -0.62, k); p[DZ] = 0.06 * Math.sin(t * 41); p[JAW] = mix(p[JAW], 1.35 + 0.06 * Math.sin(t * 60), k); this.arms(0.35, 0.55, -0.35); return 16;
    }
    this.gaze(m, 2.5); return 9;
  }

  private lurker(m: MonsterPose): number {
    const t = this.t, s = this.seed, breath = Math.sin(t * 2.3), low = twitch(t, 3.1, 0.5, s) * 0.02;
    // Upright, more or less: the long hand trails on the ground behind its own heel, the short one is kept against the chest. The head is aimed separately.
    this.hips(0.80 + low, 0.16, -0.10); p[SX] = 0.60 + breath * 0.025; p[SZ] = -0.10; p[HRZ] = 0.05; p[JAW] = 0.10 + 0.05 * breath; p[SWING] = 0.12; p[TUCK] = p[DRAG] = 1; this.arm(1, 0.42, 0.06, -0.62, 0, 0.6); this.arm(-1, 0.10, 0.10, -2.0, 0, 0.8);
    switch (m.state) {
      // Careful: every foot is lifted high and set down as if the ground were asleep. This is also how the quiet one of a pack goes round behind you.
      case 'stalk': this.hips(0.66, 0.30, -0.04); p[SX] = 0.88 + 0.03 * Math.sin(this.phase * 12.566); p[JAW] = 0.05; p[REACH] = 1; p[CREEP] = 1; p[SWING] = 0; p[TWITCH] = 0.4; p[DRAG] = 0; return 7;
      case 'chase': p[TUCK] = p[DRAG] = 0; this.hips(0.70, 0.34); p[SX] = 0.80 + 0.12 * Math.sin(this.phase * 12.566); p[JAW] = 0.55; p[REACH] = 1; p[SWING] = 0.5; this.arm(-1, -1.10, 0.20, -0.30, 0, 0.25); return 12;
      case 'windup': {
        // Unfolds. It was never short.
        const w = this.draw(m); p[TUCK] = p[DRAG] = 0; this.hips(mix(0.70, 0.86, w), mix(0.34, 0.02, w), -0.05); p[SX] = mix(0.80, 0.06, w); p[JAW] = 1.0; p[REACH] = 1 - ease(w * 2.5); this.arms(-1.75, 0.85, -0.65, 0, 0.35); return 18;
      }
      case 'attack': case 'smash': {
        const b = this.blow(m); p[TUCK] = p[DRAG] = 0; this.hips(0.72 + 0.12 * b.up, 0.30, 0.24 * b.hit); p[SX] = mix(0.75, 0.50, b.hit) - 0.4 * b.up; p[JAW] = 1.0; p[REACH] = m.state === 'attack' && b.hit < 0.1 ? 1 : 0; this.arms(-1.35 - b.up * 0.6, 0.55 * b.up - 0.10 * b.hit + 0.1, -0.12 - b.up * 0.6, 0, -0.35 + b.up * 0.7); return b.hit > 0.9 ? 40 : 11;
      }
      case 'stagger': {
        // Noise hurts it: down on its heels, hands over the ears.
        const k = 1 - ease((m.state_t - 0.35) / 0.4), shake = Math.sin(t * 46) * 0.04 * k; p[TUCK] = p[DRAG] = 0; this.hips(mix(0.68, 0.48, k), 0.35, -0.10 * k); p[SX] = 0.85 + shake; p[DZ] = 0.35 * k + shake * 2; p[JAW] = 0.9 * k; p[REACH] = 1 - k; this.arm(1, -1.55, 1.05, -2.35, 0, -0.4); this.arm(-1, -2.05, 0.62, -2.15, 0, -0.4); return 22;
      }
      case 'flee': p[TUCK] = p[DRAG] = 0; this.hips(0.60, 0.48); p[SX] = 0.95 + 0.14 * Math.sin(this.phase * 12.566); p[JAW] = 0.3; p[REACH] = 1; this.arm(-1, -0.4, 0.2, -1.6, 0, 0.6); return 13;
    }
    p[DZ] = 0.22; return 8;
  }

  private mimic(m: MonsterPose): number {
    const breath = Math.sin(this.t * 1.1);
    // Nearly right. It stands too still, its head has settled at the wrong angle, and its elbows fold the way elbows do not.
    this.hips(0.942, 0.02, -0.03); p[SX] = 0.05 + breath * 0.008; p[SZ] = -0.04; p[DZ] = 0.36 * this.hand; p[DX] = 0.05; this.arms(-0.05, 0.05, 0.28, 0.5, 0.12); p[SWING] = 0.05;
    switch (m.state) {
      case 'stalk': p[HRX] = 0.05; p[SX] = 0.02; p[DZ] = 0.30 * this.hand; this.arms(0.04, 0.05, 0.22, 0.6, 0.1); p[SWING] = -0.10; break;
      case 'chase': this.hips(0.86, 0.18); p[SX] = 0.22; p[DX] = -0.05; p[DZ] = 0.62 * this.hand; this.arms(0.95, 0.30, 0.42, 0.9, 0.3); p[SWING] = -0.22; p[JAW] = 0.45 + 0.08 * Math.sin(this.t * 19); return 11;
      case 'windup': {
        const w = this.draw(m); this.hips(0.92, -0.05, -0.04 * w); p[SX] = -0.16 * w; p[DX] = 0.12; p[DZ] = 0.5 * w * this.hand; p[JAW] = w; this.arms(-0.75 * w, 1.35 * w, 0.80 * w, 0.6, 0.6 * w); return 15;
      }
      case 'attack': case 'smash': {
        const b = this.blow(m); this.hips(0.86, 0.16, 0.18 * b.hit); p[SX] = 0.15 + 0.30 * b.hit - 0.2 * b.up; p[DX] = -0.05; p[JAW] = 1; this.arms(-1.42 * b.hit - 0.75 * b.up, 1.35 * b.up - 0.12 * b.hit + 0.1, 0.35 * (1 - b.hit), 0.3, 0.2 - 0.6 * b.hit); return b.hit > 0.9 ? 42 : 10;
      }
      case 'stagger': { const k = 1 - ease(m.state_t / 0.45); this.hips(0.88, -0.05 * k, -0.10 * k); p[SX] = -0.45 * k; p[SY] = 0.5 * k * this.hand; p[DX] = -0.7 * k; p[JAW] = 0.8 * k; this.arms(0.1, 0.15 + 0.7 * k, 0.4, 1); return 24; }
      case 'flee': this.hips(0.86, 0.24); p[SX] = 0.25; p[DY] = 2.6 * this.hand; this.arms(0.5, 0.25, 0.5, 1); p[SWING] = -0.2; return 10;
    }
    this.gaze(m, 2.75); return 7;
  }

  private crawler(m: MonsterPose): number {
    const t = this.t, w2 = this.phase * 6.283;
    this.hips(0.42 + 0.008 * Math.sin(t * 5), 0.06, -0.175); p[SX] = -0.12 + 0.02 * Math.sin(t * 5); p[DX] = 0.16; p[JAW] = 0.15 + 0.15 * Math.max(0, Math.sin(t * 17) * Math.sin(t * 2.1));
    p[HRY] = 0.16 * this.move * Math.sin(w2); p[SY] = -0.28 * this.move * Math.sin(w2 + 0.6);
    switch (m.state) {
      case 'stalk': this.hips(0.31, 0.02, -0.12); p[DX] = 0.20; p[TWITCH] = 0.4; p[CREEP] = 1; p[JAW] = 0.04; break;
      case 'chase': this.hips(0.37, 0.02, -0.10); p[DX] = -0.02; p[TWITCH] = 0.35; p[JAW] = 0.6; return 14;
      case 'windup': this.hips(0.29, -0.20, -0.20); p[SX] = -0.15; p[DX] = -0.15; p[TWITCH] = 0; p[JAW] = 1; p[REACH] = 0.35; return 20;
      case 'attack': case 'smash': { const b = this.blow(m); this.hips(0.38 + 0.15 * b.hit, -0.30 * b.hit, 0.22 * b.hit - 0.1); p[SX] = 0.05; p[DX] = -0.05; p[TWITCH] = 0; p[JAW] = b.hit > 0.8 && m.state_t > 0.1 ? 0.1 : 1; p[REACH] = b.hit; return b.hit > 0.9 ? 34 : 13; }
      case 'stagger': { const k = 1 - ease(m.state_t / 0.4); this.hips(0.36 - 0.06 * k, 0, -0.1 * k - 0.1); p[HRZ] = 0.75 * k * this.hand; p[DZ] = -0.5 * k * this.hand; p[JAW] = 1; return 24; }
      case 'flee': this.hips(0.33, 0.05, -0.1); p[DX] = 0.25; p[JAW] = 0; return 14;
    }
    return 11;
  }

  private brute(m: MonsterPose): number {
    const t = this.t, breath = Math.sin(t * 1.15), heave = Math.max(0, breath);
    // Every breath moves the timber. The heavy arm pulls it down to the right; the head hangs in front and looks for you slowly.
    this.hips(1.02, 0.05, -0.07); p[SX] = 0.13 + breath * 0.035; p[SZ] = 0.03; p[HRZ] = 0.015; p[DX] = 0.05; p[DY] = Math.sin(t * 0.45) * 0.35; p[DZ] = Math.sin(t * 0.7) * 0.08; p[JAW] = 0.18 + 0.30 * heave; this.arm(1, 0.05, 0.012 + breath * 0.010, -0.12); this.arm(-1, 0.0, -0.005 + breath * 0.008, -0.08); p[SWING] = 0.16; p[TWITCH] = 0.45;
    switch (m.state) {
      case 'stalk': p[HRX] = 0.10; p[SX] = 0.22 + breath * 0.03; p[DY] = Math.sin(t * 0.6) * 0.4; this.hips(1.02, 0.10); break;
      case 'chase': this.hips(0.97, 0.20); p[SX] = 0.34; p[DX] = -0.10; p[DY] = 0; p[JAW] = 0.8; this.arm(1, -0.55, 0.26, -0.80); this.arm(-1, -0.30, 0.18, -0.45); p[SWING] = 0.42; return 7;
      case 'windup': {
        const w = this.draw(m); this.hips(1.05, -0.02, -0.12 * w); p[SX] = -0.24 * w; p[DX] = -0.05; p[JAW] = 0.4 + 0.8 * w; this.arm(1, -2.45 * w, 0.22, -0.75); this.arm(-1, -2.75 * w, 0.14, -0.50 + 0.03 * Math.sin(t * 38)); return 10;
      }
      case 'attack': case 'smash': {
        const b = this.blow(m); this.hips(1.00 - 0.16 * b.hit + 0.04 * b.up, 0.08 + 0.26 * b.hit, 0.16 * b.hit); p[SX] = 0.25 + 0.62 * b.hit - 0.45 * b.up; p[DX] = -0.10; p[JAW] = 1.0; this.arms(-0.35 - 0.32 * b.hit - 2.3 * b.up, 0.14, -0.35 + 0.25 * b.hit); return b.hit > 0.9 ? 34 : 6;
      }
      case 'stagger': { const k = 1 - ease(m.state_t / 0.6); this.hips(0.96, 0, -0.10 * k); p[SX] = 0.2 - 0.36 * k; p[SY] = 0.35 * k * this.hand; p[DX] = -0.35 * k; p[JAW] = 0.9; this.arms(-0.25, 0.25 + 0.45 * k, -0.5); return 16; }
      case 'flee': this.hips(0.96, 0.26); p[SX] = 0.4; p[DX] = 0.3; this.arms(0.15, 0.25, -0.5); p[SWING] = 0.4; return 7;
    }
    return 5;
  }

  /** Now and then the head goes on turning where a head stops, waits there, and is back in one jerk. Not while it hunts: then it looks at you. */
  private gaze(m: MonsterPose, far: number) { if (this.overT > 0 && this.cry <= 0 && (m.state === 'idle' || m.state === 'stalk')) { p[DY] = 0; p[TWITCH] = 0.25; p[NY] *= 0.3; } this.overTo = m.state === 'idle' || m.state === 'stalk' ? far : 0; }

  /** Aside, out of the light: flat to the ground, thrown over to where it is going. */
  private darting(): number {
    const k = this.side, h = GAIT[this.kind].hip; p[HY] = mix(p[HY], h * (this.kind === 'crawler' ? 0.62 : 0.68), k); p[HRZ] -= this.lean * (this.kind === 'crawler' ? 0.30 : 0.38); p[SZ] -= this.lean * 0.20; p[SX] += 0.25 * k; p[NZ] += this.lean * 0.7; p[DZ] += this.lean * 0.35; p[WIDE] = 1 + 0.5 * k; p[SWING] *= 1 - k; p[TWITCH] = 0;
    if (this.kind !== 'crawler') { this.arm(1, -0.5, 0.35 + 0.5 * k, -0.7); this.arm(-1, -0.5, 0.35 + 0.5 * k, -0.7); } return 26;
  }
  /** Both arms, or both front feet, down on the ground or against a trunk, so that you look here. The event is the blow, so the arms are down at once and
   *  use the time until the next one to come up. */
  private beating(m: MonsterPose): number {
    const t = this.beatT, down = t < BEAT.rest ? 1 : 1 - ease((t - BEAT.rest) / (BEAT.up - BEAT.rest)), gone = t > BEAT.up ? ease((t - BEAT.up) / (BEAT.end - BEAT.up)) : 0, up = 1 - down, h = GAIT[this.kind].hip, b = this.bark;
    if (!b.known) { b.known = true; b.r = 0; const w = trunkNear(woods.trees, m.x, m.z, 1.4), c = Math.cos(m.yaw), n = Math.sin(m.yaw); if (w && this.kind !== 'crawler') { const x = w.p[0] - m.x, z = w.p[2] - m.z; b.x = x * c - z * n; b.z = x * n + z * c; if (b.z > 0.15) b.r = trunkRadius(w, m.y + 1.2); } }
    p[TWITCH] = p[TUCK] = p[DRAG] = p[REACH] = 0; p[DY] = 0;
    if (this.kind === 'crawler') { this.hips(mix(0.36, 0.42, up), mix(0.10, -0.42, up * (1 - gone)), -0.14); p[SX] = mix(0.05, -0.30, up); p[DX] = mix(0.3, -0.1, up); p[JAW] = mix(0.9, 0.3, down); p[REACH] = up * (1 - gone); return t < BEAT.rest ? 48 : 12; }
    // Against a trunk it stays upright; on the ground it bends down to it.
    const low = b.r ? 0 : 1; this.hips(h * mix(0.96, mix(0.92, 0.72, low), down), mix(0.02, 0.12 + 0.30 * low, down)); p[SX] = mix(-0.05, 0.25 + 0.65 * low, down); p[NX] = mix(-0.2, 0.5 + 0.3 * low, down); p[DX] = -0.15; p[JAW] = 0.5 + 0.5 * up; this.arms(-2.2 * up - 0.7 * down, 0.25, -0.5); return t < BEAT.rest ? 48 : 10;
  }
  /** One hand on the handle, the ear against the door. */
  private trying(): number {
    const h = this.hand, k = 1 - ease((this.rattleT - HANDLE) / 0.4), hard = this.rattles >= 3 ? 1.6 : 1, shove = hard * Math.exp(-this.rattleT * 4) * Math.abs(Math.sin(this.rattleT * 21)); p[TWITCH] = 0; p[SWING] = 0; p[REACH] = 0; p[h > 0 ? DRAG : TUCK] = 0;
    this.hips(GAIT[this.kind].hip * 0.95, 0.06 * k + 0.05 * shove, 0.04 * k + 0.05 * shove); p[SX] = (this.kind === 'lurker' ? 0.42 : 0.24) + 0.05 * shove; p[SY] = -0.22 * h * k; p[NX] = 0.30; p[NY] = -0.4 * h * k; p[DX] = 0.05; p[DY] = -0.85 * h * k; p[DZ] = 0.32 * h * k; p[JAW] = 0.05; return 13;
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
      this.hips(0.80, 0.05, 0.02); p[HX] = -0.27 * s; p[SX] = 0.30 + 0.006 * still; p[SZ] = -0.30 * s; p[HRZ] = -0.09 * s; p[DZ] = -0.42 * s; p[JAW] = 0.03; this.arm(s, 0.02, 0.07, -0.16, 0, 0.05);
    } else {
      this.hips(0.915, 0.03, 0.0); p[HX] = -0.25 * s; p[SX] = 0.08 + 0.005 * still; p[SZ] = -0.32 * s; p[HRZ] = -0.10 * s; p[DZ] = -0.50 * s; p[DX] = 0.03; this.arm(s, -0.02, 0.06, 0.16, 1.15, 0.1);
    }
    p[BARK + (s > 0 ? 1 : 0)] = 1; return 6;
  }
  /** Lifted, it stands up to its full height and forgets everything else. Carried off, it runs as it always runs, with one arm less. */
  private holding(m: MonsterPose): number {
    const t = this.t, shake = Math.sin(t * 37) * 0.03;
    if (this.hold === 2 && this.kind === 'lurker') { p[TUCK] = p[DRAG] = 0; this.hips(0.66, 0.40); p[SX] = 0.88 + 0.10 * Math.sin(this.phase * 12.566); p[JAW] = 0.4; p[REACH] = 1; return 12; }
    if (this.kind === 'brute') { const run = ease(m.speed / 3); this.hips(1.00, 0.10 + 0.12 * run); p[SX] = 0.20 + 0.14 * run; p[SZ] = -0.07; p[DX] = 0.10; p[DY] = this.hold === 1 ? -0.55 : 0; p[JAW] = 0.6 + shake; this.arm(1, -0.35, 0.28, -0.6); p[SWING] = 0.35 * run; return 9; }
    p[REACH] = p[CREEP] = p[TUCK] = p[DRAG] = 0; p[SWING] = 0; p[SY] = p[DY] = p[DZ] = 0;
    if (this.kind === 'shrieker') { this.hips(0.97, 0.04, -0.06); p[SX] = 0.14 + shake; p[NX] = 0.75 + shake; p[NY] = 0; p[NZ] = 0.12 * Math.sin(t * 7); p[DX] = 0.30 + shake * 2; p[DZ] = 0.30 * Math.sin(t * 9); p[JAW] = 1.05 + 0.30 * Math.sin(t * 21); this.arms(-1.3, 0.3, -0.6); }
    else if (this.kind === 'lurker') { this.hips(0.85, 0.02, -0.04); p[SX] = 0.10; p[DZ] = 0.25; p[JAW] = 0.9; this.arms(-1.5, 0.3, -0.5); }
    else { this.hips(0.94, 0.0, -0.03); p[SX] = 0.02 + shake; p[DX] = 0.05; p[DZ] = 0.35; p[JAW] = 1; this.arms(-1.4, 0.2, 0.4); }
    return 15;
  }
  /** On a branch: knees at its ears, arms hanging past the wood, the face straight down. */
  private perched(): number {
    const t = this.t, s = this.seed, breath = Math.sin(t * 1.3), sway = Math.sin(t * 0.55 + s); p.fill(0); p[WIDE] = 1; p[SQUAT] = 1;
    if (this.kind === 'crawler') { this.hips(0.25 + 0.005 * breath, 0.30, -0.10); p[SX] = 0.22; p[DX] = 0.85; p[DZ] = twitch(t, 2.9, 0.07, s) * 0.45; p[DY] = twitch(t, 3.7, 0.08, s + 4) * 0.3; p[JAW] = 0.10; return 7; }
    if (this.kind === 'lurker') { this.hips(0.29 + 0.006 * breath, 0.40, -0.23); p[SX] = 0.62 + 0.02 * breath; p[DZ] = twitch(t, 4.3, 0.5, s + 1) * 0.28; p[JAW] = 0.08; this.arms(-0.10 + 0.03 * sway, 0.05, -0.10 - 0.03 * breath, 0, 0.12 + 0.05 * sway); return 6; } p[NX] = 0.9 + 0.05 * sway;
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
    this.hips(h * 0.16, 1.45); p[SX] = 0.08; p[NX] = 1.4; p[NZ] = 0.4; p[DX] = 1.2; p[DZ] = 0.5; this.arms(1.7, 0.7, -0.5); p[JAW] = 0.6;
  }
  /** One leg gone: a lopsided hop. Both gone: it drags itself along on its hands. */
  private lame(l: boolean, r: boolean) {
    if (this.kind === 'crawler') { p[HY] *= 0.8; p[HRZ] += l ? (r ? 0 : 0.28) : -0.28; return; }
    if (l || r) { p[HY] *= 0.93; p[HRZ] += (l ? 1 : -1) * -0.14; p[SZ] += (l ? 1 : -1) * 0.22; return; }
    const w = this.phase * 6.283, pull = Math.sin(w); p[HY] = 0.17; p[HRX] = 1.25; p[SX] = 0.02; p[DX] = -0.1; p[REACH] = p[TUCK] = p[DRAG] = 0; p[SWING] = 0; p[NX] = 0.7; p[CREEP] = 0; this.arm(1, -1.35 + pull * 0.55, 0.35, -0.5 - pull * 0.5); this.arm(-1, -1.35 - pull * 0.55, 0.35, -0.5 + pull * 0.5);
  }

  // ---------- parameters to joints ----------
  private apply(m: MonsterPose, dt: number, legL: boolean, legR: boolean, eye: THREE.Vector3 | null) {
    const c = this.cur, g = GAIT[this.kind], j = this.joints, at = this.at;
    this.move += ((m.state === 'dead' || (!this.mind && m.phase > 3) ? 0 : ease(m.speed / 0.35)) - this.move) * (1 - Math.exp(-12 * dt));
    const hop = legL !== legR ? 2.2 : 1, mv = this.move, creep = c[CREEP] * (1 - ease((m.speed - 2.5) / 2.5)), lead = this.legs[0].leg, low = c[HY] + this.rest[this.legs[0].a].y - lead.ankle + g.bob, long = (lead.l1 + lead.l2) * 0.99;
    // No longer than the leg reaches from this height, or the foot would leave the ground early; sideways no longer than the gap to the other foot.
    const lat = Math.abs(this.dx), stride = Math.min(g.max, g.step + g.perSpeed * m.speed, Math.sqrt(Math.max(0.01, long * long - low * low)), lat > 0.3 ? (lead.x * c[WIDE] + 0.05) / lat : 9);
    const duty = mix(mix(g.duty[0], g.duty[1], ease((m.speed - 2) / 4)), mix(0.76, 0.26, this.side), Math.max(creep, this.side)), hz = Math.min(g.top, m.speed * duty / (2 * stride * Math.max(mv, 0.3)));
    this.phase = (this.phase + (hz + (1 - mv) * 0.02) * dt) % 1; const w = this.phase * 6.2832;
    // What nobody decided to do: jerks at uneven times, on top of the pose and never smoothed.
    const k9 = c[TWITCH], o = this.tics, tR = o.roll.step(dt) * k9, tY = o.yaw.step(dt) * k9, tA = o.arm.step(dt) * k9, tJ = Math.max(0, o.jaw.step(dt)) * k9;
    if (this.overT > 0) { this.overT -= dt; if (this.overT <= 0) this.overWait = 6 + 12 * this.rnd(); } else if (this.overTo && (this.overWait -= dt) <= 0) { this.overT = 1.4 + 1.6 * this.rnd(); this.over = this.over || 1e-4 * (this.rnd() < 0.5 ? -1 : 1); }
    const to = this.overT > 0 && this.overTo ? this.overTo * Math.sign(this.over) : 0; this.over += (to - this.over) * (1 - Math.exp(-(to ? 2.6 : 22) * dt)); if (!to && Math.abs(this.over) < 0.004) this.over = 0;

    const hips = j[at.hips], rx = c[HRX], back = rx + c[SX];
    hips.position.set(c[HX], c[HY] - mv * g.bob * hop * Math.cos(2 * w), c[HZ]);
    hips.quaternion.setFromEuler(_e.set(rx, c[HRY], c[HRZ] + mv * g.roll * Math.sin(w), 'YXZ')); _hip.copy(hips.quaternion);
    j[at.spine_02].quaternion.setFromEuler(_e.set(c[SX], c[SY] + mv * g.roll * 1.6 * Math.sin(w), c[SZ] - mv * g.roll * 1.3 * Math.sin(w) + tA * 0.04, 'YXZ'));
    const jerk = this.kind === 'crawler' ? 1.5 : 1; _j.x = tJ * 0.10; _j.y = tY * 0.38 * jerk + this.over; _j.z = tR * 0.30 * jerk; this.lookAt(c, back, eye, dt);
    const jaw = j[at.jaw], open = c[JAW] + tJ * 0.18; if (this.mind) this.opens(c);
    // Shrieker: two halves, down and apart. Mimic: half the face, like the cover of a book. Crawler: it bites upwards.
    if (this.kind === 'shrieker') { const q = Math.min(1, open), x = 0.20 * q + 0.25 * Math.max(0, open - 1); jaw.quaternion.setFromEuler(_e.set(x, 0.55 * q, 0.62 * open, 'ZYX')); j[at.jaw_r].quaternion.setFromEuler(_e.set(x, -0.55 * q, -0.62 * open, 'ZYX')); }
    else if (this.kind === 'mimic') { jaw.rotation.y = open * 1.7; } else if (jaw) jaw.rotation.x = open * (this.kind === 'crawler' ? -0.62 : this.kind === 'brute' ? 0.42 : 0.55);

    // Arms from parameters. IK below may take them over (front legs of the lurker and the crawler).
    if (this.kind !== 'crawler') for (let k = 0; k < 2; k++) {
      const o = k ? R : L, s = k ? '_r' : '_l', swing = c[SWING] * mv * Math.sin(w) * (k ? 1 : -1);
      j[at['upperArm' + s]].quaternion.setFromEuler(_e.set(c[o + UX] + swing - back + (k ? tA : 0) * 0.10, c[o + UY], c[o + UZ], 'XZY'));
      j[at['forearm' + s]].quaternion.setFromEuler(_e.set(c[o + FX] - Math.max(0, -swing) * 0.5 * Math.sign(-c[o + FX] || 1) - (k ? tA : 0) * 0.22, 0, c[o + FZ], 'XZY'));
      const h = at['hand' + s]; if (h !== undefined) j[h].quaternion.setFromEuler(_e.set(c[o + WX] + (k ? tA : tR) * 0.25, 0, c[o + WZ], 'XZY'));
    } else for (let k = 0; k < 2; k++) {
      const s = k ? -1 : 1, tap = Math.max(0, twitch(this.t, 0.55, 0.08, this.seed + k * 5)); j[at[k ? 'mid_r' : 'mid_l']].quaternion.setFromEuler(_e.set(0.35 * Math.sin(w + k * 3) * mv - 0.5 * tap, 0, s * (0.10 + 0.18 * tap - 0.35 * (0.66 - c[HY])), 'XZY'));
    }

    const cy = Math.cos(m.yaw), sy = Math.sin(m.yaw), rooted = m.state !== 'dead' && c[SINK] < 0.01 && c[SQUAT] < 0.01 && c[FALL] < 0.01 && legL && legR;
    for (let i = 0; i < this.legs.length; i++) {
      const { leg, a, b, foot } = this.legs[i], o = this.plants[i], cyc = (this.phase + leg.phase) % 1, sw = (cyc - duty) / (1 - duty), swing = sw > 0; let z = swing ? mix(-stride, stride, ease(sw)) : mix(stride, -stride, cyc / duty), lift = swing ? Math.sin(sw * Math.PI) * g.lift * (1 + 0.7 * creep) : 0;
      const alone = (leg.side > 0 ? legL : legR) && legL !== legR && !leg.front; if (alone) { z *= 0.35; lift = Math.max(0, Math.sin(w * 2)) * 0.10; }
      z *= mv; lift *= mv; let x = leg.side * leg.x * c[WIDE] + z * this.dx, zz = leg.z + z * this.dz;
      if (rooted) {
        // Standing still, a foot stays where it is in the world. Only when the body has turned or drifted too far does it take a small step, one foot at a time.
        const wx = m.x + x * cy + zz * sy, wz = m.z - x * sy + zz * cy;
        if (!o.on || mv > 0.5) { o.on = true; o.x = wx; o.z = wz; o.k = 1; }
        else {
          const other = this.plants[i ^ 1]; if (o.k >= 1 && Math.hypot(wx - o.x, wz - o.z) > 0.085 && (!other || other.k >= 1)) { o.k = 0; o.fx = o.x; o.fz = o.z; }
          if (o.k < 1) { o.k = Math.min(1, o.k + dt / 0.24); const f = ease(o.k); o.x = mix(o.fx, wx, f); o.z = mix(o.fz, wz, f); lift = Math.max(lift, Math.sin(o.k * Math.PI) * g.lift * 0.45); }
          const lx = o.x - m.x, lz = o.z - m.z; x = lx * cy - lz * sy; zz = lx * sy + lz * cy;
        }
      } else o.on = false;
      _t.set(x, leg.ankle + o.sole + lift, zz);
      if (this.mind) { const up = c[STOMP] * (this.kind === 'matriarch' ? leg.side < 0 ? 1 : 0 : i < 2 ? 1 : 0); _t.y += up - c[SINK]; _t.z += up * 0.35 - c[BACK]; }
      if (m.state === 'dead' && !this.mind) _t.y += this.kind === 'crawler' ? 0.28 : 0;
      if (leg.front && this.kind === 'crawler' && c[REACH] > 0) { const k = c[REACH]; _t.x = mix(_t.x, leg.side * 0.13, k); _t.y = mix(_t.y, 0.56, k); _t.z = mix(_t.z, this.beatT < BEAT.end ? 0.34 : 0.66, k); }
      if (c[SQUAT] > 0.001) this.squat(leg, c[SQUAT]);
      if (c[FALL] > 0.001) { const k = c[FALL], h = c[HY], l = leg.l1 + leg.l2; _t.x = mix(_t.x, leg.side * (leg.x + 0.42 * l), k); _t.y = mix(_t.y, h - (leg.front ? 0.30 : 0.42) * l + 0.06 * Math.sin(this.t * 23 + leg.side), k); _t.z = mix(_t.z, leg.z + (leg.front ? 0.30 : -0.45) * l, k); }
      const weight = leg.front && this.kind === 'lurker' ? c[REACH] : 1; if (weight < 0.01) continue;
      this.ik(leg, a, b, foot, weight, swing ? 0.5 * Math.sin(sw * Math.PI) * mv : 0);
      // The shin has moved the toes with it: next frame it stands as much higher as they need. One frame late is a millimetre.
      if (leg.toe && rooted) { _d.copy(DOWN).applyQuaternion(_q2.copy(_base).multiply(j[a].quaternion).multiply(j[b].quaternion)); const need = Math.max(-_d.z * leg.toe, _d.z * leg.heel, 0) - leg.ankle * (1 + _d.y); o.sole += (Math.max(-0.02, need) - o.sole) * 0.6; } else o.sole = 0;
    }
    if (this.kind === 'lurker') this.idleHands(c, tA);
    if (this.mind) for (let i = 0; i < 2; i++) { const o = this.grips[i], w = i ? WR : WL; if (c[w + 3] > 0.01) { _t.set(c[w], c[w + 1], c[w + 2]); this.ik(o.leg, o.a, o.b, -1, Math.min(1, c[w + 3]), 0); } } else this.busy(m);
    this.clutch = clamp(this.clutch + (this.held > 0 ? dt / 0.14 : -dt / 0.25), 0, 1);
    if (this.clutch > 0) for (let i = 0; i < this.grips.length; i++) { const o = this.grips[i], w = CLUTCH[this.kind][this.hold - 1][o.leg.side > 0 ? 0 : 1]; if (!w) continue; _t.set(w[0], w[1] + 0.012 * Math.sin(this.t * 33 + i), w[2]); this.ik(o.leg, o.a, o.b, -1, ease(this.clutch), 0); if (o.hand >= 0) this.lay(o, w, ease(this.clutch)); }
    for (let i = 0; i < this.holds.length; i++) { const k = c[BARK + (this.holds[i].leg.side > 0 ? 0 : 1)]; if (k > 0.01) this.grip(m, this.holds[i], k); }
  }

  /** Zip or plates, the boom, and nine people who count, each at their own pace. */
  private opens(c: Float32Array) {
    const j = this.joints, at = this.at, t = this.t, o = c[OPEN];
    if (this.kind === 'matriarch') { const hang = o * (1.95 + 0.10 * Math.sin(t * 2.3)), breath = 0.012 * (1 + Math.sin(t * 1.7)) * (1 - o); j[at.flap_l].rotation.set(0.10 * o, hang + breath, 0.22 * o); j[at.flap_r].rotation.set(0.10 * o, -hang * 0.94 - breath, -0.22 * o); const g = 1 + 0.16 * o * Math.sin(t * 4.1); j[at.gullet].scale.set(g, 1 + 0.10 * o * Math.sin(t * 4.1 + 0.6), g); return; }
    const shut = 0.02 * Math.max(0, Math.sin(t * 5.3)); j[at.plate_l].rotation.set(0, 2.05 * o + shut, 0.05 * o); j[at.plate_r].rotation.set(0, -2.05 * o - shut, -0.05 * o); const g = 1 + 0.10 * o * Math.sin(t * 9); j[at.heart].scale.set(g, g, g); j[at.heart].rotation.set(0, 0, (t * 0.7) % 6.2832);
    const back = c[HRX] + c[SX], sway = 0.06 * Math.sin(t * 0.8); j[at.upperArm_b].quaternion.setFromEuler(_e.set(c[BU] - back, c[BT] + sway, 0, 'YXZ')); j[at.forearm_b].quaternion.setFromEuler(_e.set(c[BF] - c[BU] + 0.04 * Math.sin(t * 1.3), 0, 0)); j[at.hand_b].quaternion.setFromEuler(_e.set(c[BW] - c[BF], 0.35 * twitch(t, 2.3, 0.10, this.seed), 0, 'YXZ'));
    for (let k = 0; k < 2; k++) { const s = this.seed + k * 9; j[at[k ? 'choir_r' : 'choir_l']].quaternion.setFromEuler(_e.set(0.10 * twitch(t, 0.87 + k * 0.17, 0.07, s) + 0.05 * Math.sin(t * 13 + k) * c[JAW], 0.16 * twitch(t, 1.31 + k * 0.2, 0.08, s + 3), 0.10 * twitch(t, 1.09, 0.07, s + 5), 'YXZ')); }
  }
  /** The short hand hangs from its wrist in front of the chest; the long one lies on the ground beside the foot, fingers forward. */
  private idleHands(c: Float32Array, jerk: number) {
    for (let i = 0; i < 2; i++) {
      const k = c[i ? TUCK : DRAG], o = this.grips[i]; if (k < 0.01) continue;
      if (i) { _t.set(-0.10, c[HY] + 0.20 + 0.03 * jerk, c[HZ] + 0.36); _y.set(-0.30 - 0.3 * jerk, 1, -0.10 + 0.25 * jerk); } else { _t.set(0.235, 0.20, c[HZ] + 0.02); _y.set(-0.08, 0.40, -1); }
      this.ik(o.leg, o.a, o.b, -1, k, 0); _y.normalize(); _d.set(0, i ? 0 : -1, i ? -1 : 0); _d.addScaledVector(_y, -_d.dot(_y)).normalize(); _z.copy(_d).multiplyScalar(PALM); _x.crossVectors(_y, _z); _q2.setFromRotationMatrix(_m.makeBasis(_x, _y, _z)); this.turnTo(o, k);
    }
  }
  /** Hands that have something to do: come down on the ground or a trunk, or work a handle. */
  private busy(m: MonsterPose) {
    if (this.beatT >= BEAT.end) this.bark.known = false;
    if (m.state === 'dead' || m.phase > 1 || this.clutch > 0 || !this.grips.length) return;
    if (this.beatT < BEAT.rest + 0.45) {
      const k = this.beatT < BEAT.rest ? ease(this.beatT / BEAT.down) : 1 - ease((this.beatT - BEAT.rest) / 0.45), b = this.bark, long = this.kind === 'lurker' || this.kind === 'mimic' ? 0.10 : 0.26;
      for (const o of this.grips) { const s = o.leg.side; if (b.r) { const d = Math.hypot(b.x, b.z) || 1; _t.set(b.x - b.x / d * b.r + s * 0.13, 1.25 + s * 0.08, b.z - b.z / d * (b.r + long)); } else _t.set(s * 0.22, long + 0.02, 0.40 + s * 0.05); this.ik(o.leg, o.a, o.b, -1, k, 0); } return;
    }
    if (this.rattleT < HANDLE + 0.4) {
      const o = this.grips[this.hand > 0 ? 0 : 1], t = this.rattleT, k = (this.rattles > 1 ? 1 : ease(t / 0.12)) * (1 - ease((t - HANDLE) / 0.4)), hard = this.rattles >= 3 ? 1.5 : 1, jerk = hard * Math.exp(-t * 3.2) * Math.sin(t * 24);
      // Three pulls down and back, each weaker. Without a joint for the hand the claws are what holds the handle.
      const h = this.handle; _t.set(h.x, h.y - 0.045 * Math.abs(jerk) + (o.hand < 0 ? 0.10 : 0.04), h.z - (o.hand < 0 ? 0.24 : 0.15) - 0.03 * jerk); this.ik(o.leg, o.a, o.b, -1, k, 0);
      // The mimic's palm lies the other way round its wrist.
      if (o.hand >= 0) { _y.set(0, 0.10 + 0.25 * jerk, -1).normalize(); if (this.kind === 'mimic') _d.set(1, 0, 0); else _d.set(0, -1, 0).addScaledVector(_y, _y.y).normalize(); _z.copy(_d).multiplyScalar(PALM); _x.crossVectors(_y, _z); _q2.setFromRotationMatrix(_m.makeBasis(_x, _y, _z)); this.turnTo(o, k); }
    }
  }
  /** Handle of the door it stands at, in its own frame. */
  private handle = new THREE.Vector3(0.05, 1.02, 0.55);
  /** One beat on a handle. at = the handle in the world, if somebody knows it. */
  rattle(beat: number, m: { x: number; y: number; z: number; yaw: number }, at: THREE.Vector3 | null) {
    this.rattleT = 0; this.rattles = beat; const h = this.handle; h.set(0.10 * this.hand, 1.02, 0.55); if (!at) return;
    const c = Math.cos(m.yaw), n = Math.sin(m.yaw), x = at.x - m.x, z = at.z - m.z, l = x * c - z * n, f = x * n + z * c; if (f > 0.2 && Math.hypot(l, f) < 1.3) h.set(l, clamp(at.y - m.y, 0.6, 1.4), f);
  }
  /** Turns the hand of an arm to _q2, given in the monster's frame. */
  private turnTo(o: { a: number; b: number; hand: number }, k: number) { _q.copy(_hip).multiply(this.joints[this.at.spine_02].quaternion).multiply(this.joints[o.a].quaternion).multiply(this.joints[o.b].quaternion).invert().multiply(_q2); this.joints[o.hand].quaternion.slerp(_q, k); }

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
    _q2.setFromRotationMatrix(_m.makeBasis(_x, _y, _z)); this.turnTo(o, k);
  }

  /** Puts the end of a two-bone limb at _t (monster frame). The knee bends in the plane turned by leg.bend. */
  private ik(leg: Leg, a: number, b: number, foot: number, weight: number, toe: number) {
    const A = this.joints[a], B = this.joints[b], hips = this.joints[this.at.hips]; let base = _inv.copy(_hip);
    _v.copy(this.rest[a]);
    if (leg.front) { const sp = this.joints[this.at.spine_02]; _v.applyQuaternion(sp.quaternion).add(this.rest[this.at.spine_02]); base = base.multiply(sp.quaternion); } _base.copy(base);
    _v.applyQuaternion(_hip).add(hips.position); _d.copy(_t).sub(_v).applyQuaternion(_q2.copy(base).invert());
    const d = clamp(_d.length(), Math.abs(leg.l1 - leg.l2) + 0.02, leg.l1 + leg.l2 - 0.002), l1 = leg.l1, l2 = leg.l2; _d.normalize();
    const lean = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1)), knee = Math.PI - Math.acos(clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1));
    _q.setFromUnitVectors(DOWN, _d).multiply(_q2.setFromAxisAngle(Y, leg.bend * leg.side)).multiply(_q2.setFromAxisAngle(X, -lean));
    if (weight < 1) A.quaternion.slerp(_q, weight); else A.quaternion.copy(_q);
    _q.setFromAxisAngle(X, knee); if (weight < 1) B.quaternion.slerp(_q, weight); else B.quaternion.copy(_q);
    if (foot < 0) return;
    // Soles stay level, toes lift in the swing. The lurker's hands lie flat with the fingers forward.
    const flat = leg.front ? -1.42 + toe * 1.4 : -0.7 * toe; _q.copy(base).multiply(A.quaternion).multiply(B.quaternion).invert().multiply(_q2.setFromAxisAngle(X, flat));
    const F = this.joints[foot]; if (weight < 1) F.quaternion.slerp(_q, weight); else F.quaternion.copy(_q);
  }

  private headQ = new THREE.Quaternion(); private stare = 0;
  private lookAt(c: Float32Array, back: number, eye: THREE.Vector3 | null, dt: number) {
    const head = this.joints[this.at.head]; _q.setFromEuler(_e.set(c[DX] - back + _j.x, c[DY] + _j.y, c[DZ] + _j.z, 'YXZ'));
    if (this.kind === 'shrieker') {
      // The neck takes a third of every turn, and the rest happens above it.
      const n = this.joints[this.at.neck]; n.quaternion.setFromEuler(_e.set(c[NX] - back, c[NY] + _j.y * 0.33, c[NZ] - _j.z * 0.4, 'YXZ')); head.quaternion.copy(n.quaternion).invert().multiply(_q); return;
    }
    if (this.kind === 'matriarch') {
      const n = this.joints[this.at.neck]; n.quaternion.setFromEuler(_e.set(c[NX] - back, c[NY], c[NZ], 'YXZ')); let yaw = 0; if (eye && !this.mind!.mv && c[SINK] < 0.01) yaw = clamp(Math.atan2(eye.x, eye.z), -0.9, 0.9); this.stare += (yaw - this.stare) * (1 - Math.exp(-4 * dt));
      _q.premultiply(_q2.setFromAxisAngle(Y, this.stare)); head.quaternion.copy(n.quaternion).invert().multiply(_q); return;
    }
    if (this.kind === 'lurker') {
      // Always turned to you, further round than a neck goes.
      const sp = this.joints[this.at.spine_02], hips = this.joints[this.at.hips]; let yaw = 0, pitch = 0;
      _head.copy(this.rest[this.at.head]).applyQuaternion(sp.quaternion).add(this.rest[this.at.spine_02]).applyQuaternion(_hip).add(hips.position);
      if (eye) { _d.copy(eye).sub(_head); yaw = clamp(Math.atan2(_d.x, _d.z), -2.5, 2.5); pitch = clamp(-Math.atan2(_d.y, Math.hypot(_d.x, _d.z)), -0.7, mix(0.6, 1.25, c[SQUAT])); } else pitch = 0.9 * c[SQUAT];
      _q2.copy(_hip).multiply(sp.quaternion).invert(); _q.setFromEuler(_e.set(pitch, yaw + _j.y * 0.3, c[DZ] + _j.z, 'YXZ')).premultiply(_q2);
      this.headQ.slerp(_q, 1 - Math.exp(-7 * dt)); head.quaternion.copy(this.headQ); return;
    }
    head.quaternion.copy(_q);
  }
}
const _b = { up: 0, hit: 0 };
