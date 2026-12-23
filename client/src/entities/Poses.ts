// Poses for bodies that are not on their own two feet: on a seat, in somebody's jaws, on their back, in a trap, with both
// arms full. Like Carry.ts they are laid over whatever the controller plays, in the body's own frame: +X left, +Y up,
// +Z forward, feet at zero, and a limb at rest hangs along -Y. `k` is always how far into the pose it is, 0..1.
import * as THREE from 'three';

/** drive, sit = on the Mule. jaw, hand = held up in front of a monster. under = beneath an arm. back = over a back. */
export type Hold = 'drive' | 'sit' | 'jaw' | 'hand' | 'under' | 'back';
/** Where a body hangs or sits, in the world: `pos` is where its soles would be if it stood up there. */
export interface Mount { how: Hold; pos: THREE.Vector3; quat: THREE.Quaternion; /** Rim of the steering wheel, radians. */ turn: number; /** Seconds since it began. */ t: number; /** Cart or monster. */ by: number }
export const newMount = (): Mount => ({ how: 'sit', pos: new THREE.Vector3(), quat: new THREE.Quaternion(), turn: 0, t: 0, by: 0 });
/** Feet below a seat anchor: FEET in server/src/vehicle.rs. */
export const FEET = 0.45;

type Touch = (name: string) => THREE.Object3D;
const _q = new THREE.Quaternion(), _p = new THREE.Quaternion(), _r = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _d = new THREE.Vector3(), _o = new THREE.Vector3(), _w = new THREE.Vector3(), DOWN = new THREE.Vector3(0, -1, 0);
const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp, ease = (x: number) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };

const turn = (o: THREE.Object3D, k: number, x: number, y = 0, z = 0) => { o.quaternion.slerp(_q.setFromEuler(_e.set(x, y, z, 'YXZ')), k); o.updateMatrixWorld(true); };
const nudge = (o: THREE.Object3D, x: number, y = 0, z = 0) => { o.quaternion.multiply(_q.setFromEuler(_e.set(x, y, z, 'YXZ'))); o.updateMatrixWorld(true); };
/** The body's frame as its parent bone sees it. */
const inside = (root: THREE.Object3D, o: THREE.Object3D) => _p.copy(o.parent!.getWorldQuaternion(_r)).invert().multiply(root.getWorldQuaternion(_r));
function point(root: THREE.Object3D, o: THREE.Object3D, k: number, x: number, y: number, z: number) { _q.setFromUnitVectors(DOWN, _v.set(x, y, z).normalize()).premultiply(inside(root, o)); o.quaternion.slerp(_q, k); o.updateMatrixWorld(true); }
/** Turns a foot or a head to an attitude in the body's frame, whatever it hangs from. */
function face(root: THREE.Object3D, o: THREE.Object3D, k: number, x: number, y = 0, z = 0) { _q.setFromEuler(_e.set(x, y, z, 'YXZ')).premultiply(inside(root, o)); o.quaternion.slerp(_q, k); o.updateMatrixWorld(true); }
/** Two-bone limb whose far end (ankle or wrist) goes to x, y, z in the body's frame; px, py, pz is where the joint between bends to. */
function limb(root: THREE.Object3D, a: THREE.Object3D, b: THREE.Object3D, end: THREE.Object3D, k: number, x: number, y: number, z: number, px: number, py: number, pz: number) {
  // The poses shift `root` inside its holder; places are measured from the holder, which stays on the soles.
  const l1 = b.position.length(), l2 = end.position.length(); root.parent!.worldToLocal(a.getWorldPosition(_s)); _d.set(x, y, z).sub(_s); const d = clamp(_d.length(), Math.abs(l1 - l2) + 0.03, (l1 + l2) * 0.995); _d.normalize();
  const along = (l1 * l1 + d * d - l2 * l2) / (2 * d), out = Math.sqrt(Math.max(0, l1 * l1 - along * along)); _o.set(px, py, pz); _o.addScaledVector(_d, -_o.dot(_d)).normalize();
  const ex = _d.x * along + _o.x * out, ey = _d.y * along + _o.y * out, ez = _d.z * along + _o.z * out, tx = _d.x * d - ex, ty = _d.y * d - ey, tz = _d.z * d - ez; point(root, a, k, ex, ey, ez); point(root, b, k, tx, ty, tz);
}
const leg = (root: THREE.Object3D, touch: Touch, s: 'l' | 'r', k: number, x: number, y: number, z: number, px = 0, py = 0.5, pz = 1) => limb(root, touch(`thigh_${s}`), touch(`shin_${s}`), touch(`foot_${s}`), k, x, y, z, px, py, pz);
const arm = (root: THREE.Object3D, touch: Touch, s: 'l' | 'r', k: number, x: number, y: number, z: number, px: number, py: number, pz: number) => { limb(root, touch(`upperArm_${s}`), touch(`forearm_${s}`), touch(`hand_${s}`), k, x, y, z, px, py, pz); turn(touch(`hand_${s}`), k, 0); };
/** Moves the whole body so that the hips are at x, y, z. The clip underneath may hold them anywhere. */
function hipsAt(root: THREE.Object3D, hips: THREE.Object3D, k: number, x: number, y: number, z: number) { const h = hips.position; root.position.set((x - h.x) * k, (y - h.y) * k, (z - h.z) * k); root.updateMatrixWorld(true); }

/** The rim of tools/sculta/vehicles/mule.sculta, from the driver's soles: middle, radius, and its plane (left, and up along the rim). */
const RIM = { y: 0.725, z: 0.455, r: 0.175, uy: 0.848, uz: 0.530 };

/** On a seat. `look` = how far the eyes are turned from the nose of the cart. Whoever does not drive can turn right round, and shoot. `limp` 1 = downed. */
export function sit(root: THREE.Object3D, touch: Touch, k: number, m: Mount, look: number, pitch: number, limp: number, speed: number) {
  const drives = m.how === 'drive', hips = touch('hips'), shake = Math.min(1, speed / 6) * 0.012, bob = shake * Math.sin(m.t * 31), live = 1 - limp;
  // The chest turns as far as a chest can, the seat of the trousers does the rest.
  const swivel = drives ? 0 : (look - clamp(look, -1.0, 1.0)) * live, chest = drives ? 0 : (look - swivel) * live;
  hipsAt(root, hips, k, 0, 0.515 + bob, -0.05); turn(hips, k, -0.10, swivel * 0.9);
  const c = Math.cos(swivel * 0.45), n = Math.sin(swivel * 0.45);
  for (const s of ['l', 'r'] as const) {
    const o = s === 'l' ? 1 : -1, x = o * 0.15, z = drives ? (o > 0 ? 0.44 : 0.52) : 0.42 + o * 0.03; leg(root, touch, s, k, x * c + z * n, 0.085, z * c - x * n, o * 0.25, 1, 0.2); face(root, touch(`foot_${s}`), k, drives && o < 0 ? -0.35 : 0, swivel * 0.45);
  }
  if (drives) {
    turn(touch('spine_01'), k, 0.10 + limp * 0.35, 0, bob); turn(touch('spine_02'), k, 0.12 + limp * 0.35, 0, -0.10 * m.turn * live);
    turn(touch('neck'), k, limp * 0.5); turn(touch('head'), k, limp * 0.4 - 0.18 * live - clamp(pitch, -0.6, 0.6) * live, clamp(look, -1.25, 1.25) * live, limp * 0.35);
    // Ten to two; past half a turn the hands stay and the rim slides through them.
    const a = clamp(m.turn, -0.85, 0.85);
    for (const s of ['l', 'r'] as const) { const o = s === 'l' ? 1 : -1, g = (o > 0 ? 0.45 : Math.PI - 0.45) - a, up = RIM.r * Math.sin(g); turn(touch(`clavicle_${s}`), k, 0); arm(root, touch, s, k * live, RIM.r * Math.cos(g) + o * 0.01, RIM.y + up * RIM.uy + 0.045, RIM.z + up * RIM.uz - 0.075, o * 0.8, -0.7, -0.1); }
  } else { turn(touch('spine_01'), k, 0.02, chest * 0.40); if (limp < 1) nudge(touch('spine_02'), 0.04, chest * 0.55 * k); if (limp > 0) turn(touch('spine_02'), k * limp, 0.55); }
  if (limp > 0) { const w = k * limp; turn(touch('neck'), w, 0.5); turn(touch('head'), w, 0.4, 0, 0.3); for (const s of ['l', 'r'] as const) { const o = s === 'l' ? 1 : -1; point(root, touch(`upperArm_${s}`), w, o * 0.12, -1, 0.35); point(root, touch(`forearm_${s}`), w, o * -0.1, -0.8, 0.6); turn(touch(`hand_${s}`), w, 0.3); } }
}

/** In a monster's hands. Everybody kicks; the right hand keeps the weapon as long as there is something to shoot at. */
export function hang(root: THREE.Object3D, touch: Touch, k: number, m: Mount) {
  const t = m.t, f = t * 15, hips = touch('hips');
  if (m.how === 'back') {
    // Carried off by the ankles, belly up: the knees over its shoulder, the head hanging behind, the arms still reaching for whoever comes after.
    hipsAt(root, hips, k, 0, 0.94, 0); turn(hips, k, 0.05, 0.08 * Math.sin(t * 5), 0.05 * Math.sin(t * 7));
    for (const s of ['l', 'r'] as const) { const o = s === 'l' ? 1 : -1, w = 0.16 * Math.sin(f * 0.8 + o * 1.4), b = -0.75 + 1.6 * w; point(root, touch(`thigh_${s}`), k, o * 0.10, -1, 0.16 + w); point(root, touch(`shin_${s}`), k, -o * 0.06, -Math.cos(b), Math.sin(b)); turn(touch(`foot_${s}`), k, 0.5); }
    turn(touch('spine_01'), k, -0.22, 0.06 * Math.sin(t * 5)); turn(touch('spine_02'), k, -0.22); turn(touch('neck'), k, -0.10); turn(touch('head'), k, -0.15 + 0.12 * Math.sin(t * 9), 0.4 * Math.sin(t * 3.7));
    for (const s of ['l', 'r'] as const) { const o = s === 'l' ? 1 : -1, w = 0.22 * Math.sin(t * 11 + o); turn(touch(`clavicle_${s}`), k, 0); point(root, touch(`upperArm_${s}`), k, o * (0.65 + w), 0.75, 0.25 + w); point(root, touch(`forearm_${s}`), k, o * (0.20 - w), 1, 0.35 - w); turn(touch(`hand_${s}`), k, 0.1); }
    return;
  }
  const prone = m.how === 'under'; hipsAt(root, hips, k, 0, 0.94, 0); turn(hips, k, prone ? 0.05 : -0.04 + 0.08 * Math.sin(f * 0.5), 0.10 * Math.sin(f * 0.5));
  // Bicycle legs, out of step with each other and never quite the same twice.
  for (const s of ['l', 'r'] as const) { const o = s === 'l' ? 1 : -1, w = Math.sin(f + (o > 0 ? 0 : 2.7)), g = Math.sin(f * 1.31 + o); const a = prone ? -0.10 + 0.55 * w : 0.40 + 0.62 * w, b = a - (prone ? 0.35 : 0.55) - 0.45 * g; point(root, touch(`thigh_${s}`), k, o * 0.16, -Math.cos(a), Math.sin(a)); point(root, touch(`shin_${s}`), k, o * 0.05, -Math.cos(b), Math.sin(b)); turn(touch(`foot_${s}`), k, 0.6); }
  if (prone) {
    turn(touch('spine_01'), k, -0.12, 0.10 * Math.sin(f * 0.5)); turn(touch('spine_02'), k, -0.10); turn(touch('neck'), k, -0.35); turn(touch('head'), k, -0.50, 0.35 * Math.sin(t * 6)); // looks up, for somebody
    const w = Math.sin(t * 11) * 0.12; arm(root, touch, 'l', k, 0.34, 1.30 + w, 0.44, 0.8, 0.2, -0.3); arm(root, touch, 'r', k, -0.30, 1.72 - w, 0.40, -0.8, 0.1, -0.2); return;
  }
  const deep = m.how === 'jaw' ? ease(t / 0.75) : 0; turn(touch('spine_01'), k, -0.03, 0.08 * Math.sin(f * 0.5)); turn(touch('spine_02'), k, -0.03);
  // The jaw takes the head sideways, a little further with every bite. A hand over the face only bends it back.
  turn(touch('neck'), k, -0.08 + 0.10 * deep, 0.25 * deep); turn(touch('head'), k, -0.16 + 0.10 * deep + 0.06 * Math.sin(t * 23), 0.95 * deep, 0.55 * deep);
  // The gun goes to the hip and points past its flank: up on the shoulder it would stick in its face.
  turn(touch('clavicle_r'), k, 0); arm(root, touch, 'r', k, -0.30, 1.10, 0.04, -0.6, 0, -1); point(root, touch('hand_r'), k, -0.28, 0.10, 1);
  const w = 0.03 * Math.sin(t * 19); if (m.how === 'jaw') arm(root, touch, 'l', k, 0.16, 1.60 + w, 0.36, 0.9, -0.4, -0.1); else arm(root, touch, 'l', k, 0.02, 1.56 + w, 0.30, 0.9, -0.5, 0.1);
}

/** Over something behind them. Seconds; hips up and back; pitch of the pelvis (minus = on the back); thigh and shin of the left and the right leg, angles
 *  forward from straight down; bend of the back; how far the arms are flung out and how far they reach forward. */
const FALL: readonly (readonly number[])[] = [
  [0.00, 0.90, 0.00, 0.00, 0.10, 0.00, 0.10, 0.00, 0.10, 0.4, 0.5],
  [0.14, 0.82, -0.10, -0.55, 1.10, 1.20, 0.50, 0.10, 0.30, 1.0, 0.9],
  [0.28, 0.23, -0.26, -1.25, 1.75, 1.55, 1.45, 1.05, 0.25, 1.1, 0.7],
  [0.36, 0.13, -0.30, -1.52, 2.10, 1.40, 1.85, 1.00, 0.00, 1.2, 0.2],
  [0.46, 0.17, -0.30, -1.42, 2.25, 0.95, 2.10, 0.85, 0.15, 1.1, 0.3],
  [0.62, 0.13, -0.28, -1.40, 2.20, 0.82, 2.15, 0.78, 0.20, 0.9, 0.3],
  [0.80, 0.17, -0.22, -0.45, 2.10, 0.75, 2.15, 0.80, 0.40, 0.5, 0.1],
  [0.95, 0.52, -0.10, 0.45, 1.55, -0.55, 0.95, -0.95, 0.25, 0.3, 0.5],
  [1.10, 0.88, 0.00, 0.10, 0.25, -0.15, 0.10, -0.15, 0.10, 0.2, 0.4]];
export const FALL_SEC = 1.1;
/** `t` = seconds since the heel caught. */
export function fall(root: THREE.Object3D, touch: Touch, k: number, t: number) {
  let i = 1; while (i < FALL.length - 1 && FALL[i][0] < t) i++; const a = FALL[i - 1], b = FALL[i], f = ease((t - a[0]) / (b[0] - a[0])), at = (n: number) => lerp(a[n], b[n], f), hips = touch('hips');
  hipsAt(root, hips, k, 0, at(1), at(2)); turn(hips, k, at(3));
  const legs = (s: 'l' | 'r', x: number, u: number, v: number) => { point(root, touch(`thigh_${s}`), k, x, -Math.cos(u), Math.sin(u)); point(root, touch(`shin_${s}`), k, x * 0.4, -Math.cos(v), Math.sin(v)); turn(touch(`foot_${s}`), k, 0.15); };
  legs('l', 0.16, at(4), at(5)); legs('r', -0.16, at(6), at(7)); turn(touch('spine_01'), k, at(8) * 0.5); turn(touch('spine_02'), k, at(8) * 0.6);
  // The chin stays on the chest: that is how skulls survive this.
  turn(touch('neck'), k, 0.30); turn(touch('head'), k, clamp(-at(3) * 0.40, -0.2, 0.55));
  for (const s of ['l', 'r'] as const) { const o = s === 'l' ? 1 : -1, wild = 0.12 * Math.sin(t * 24 + o); turn(touch(`clavicle_${s}`), k, 0); point(root, touch(`upperArm_${s}`), k, o * at(9), at(3) < -1 ? 0.02 : -0.5 + wild, at(10)); point(root, touch(`forearm_${s}`), k, o * at(9) * 0.6, at(3) < -1 ? 0.06 : 0.1 + wild, at(10) + 0.4); turn(touch(`hand_${s}`), k, 0); }
}

/** A leg in the jaws of a trap: bent over it, the free leg braced, and a tug every second. The hands stay with the weapon. x, z = the plate. */
export function snared(root: THREE.Object3D, touch: Touch, k: number, x: number, z: number, t: number) {
  const tug = Math.max(0, Math.sin(t * 6.1)) ** 3, hips = touch('hips'), side = x >= -0.02 ? 'l' : 'r', free = side === 'l' ? 'r' : 'l', o = side === 'l' ? 1 : -1;
  hipsAt(root, hips, k, x * 0.35 - o * 0.10, 0.76 - 0.05 * tug, z * 0.35 - 0.14 - 0.06 * tug); turn(hips, k, 0.16, 0.12 * o, 0.07 * o);
  leg(root, touch, side, k, x, 0.085 + 0.02 * tug, z, 0, 0.2, 1); face(root, touch(`foot_${side}`), k, 0.1);
  leg(root, touch, free, k, x * 0.3 - o * 0.30, 0.075, z * 0.3 - 0.34, -o * 0.35, 0.2, 1); face(root, touch(`foot_${free}`), k, 0, -0.4 * o);
  nudge(touch('spine_01'), 0.10 * k, 0.05 * tug * o); nudge(touch('head'), 0.18 * k);
}

/** Where the core rides, in the space of the upper spine, and how it stands there. */
export const CORE_AT = new THREE.Vector3(0, -0.40, 0.285);
/** Both arms round something that weighs as much as a dog. `weight` of the walk stays in the legs. */
export function hug(root: THREE.Object3D, touch: Touch, k: number) {
  nudge(touch('hips'), -0.05 * k); turn(touch('spine_01'), k * 0.8, -0.13); const chest = touch('spine_02'); turn(chest, k, -0.07); nudge(touch('head'), 0.06 * k);
  for (const s of ['l', 'r'] as const) {
    const o = s === 'l' ? 1 : -1, low = s === 'l'; turn(touch(`clavicle_${s}`), k, 0.05, -0.18 * o); root.parent!.worldToLocal(chest.localToWorld(_w.set(CORE_AT.x + o * 0.125, CORE_AT.y + (low ? 0.045 : 0.19), CORE_AT.z + 0.085)));
    arm(root, touch, s, k, _w.x, _w.y, _w.z, o * 0.9, -0.25, -0.55); point(root, touch(`hand_${s}`), k, -o, 0.05, 0.25);
  }
}

/** At the PA desk: the left hand holds the button down, the mouth goes to the microphone. `voice` 0..1 moves the head. */
export function announce(root: THREE.Object3D, touch: Touch, k: number, voice: number, t: number) {
  nudge(touch('hips'), 0.12 * k); nudge(touch('spine_01'), 0.14 * k); nudge(touch('spine_02'), 0.12 * k); face(root, touch('neck'), k, 0.30); face(root, touch('head'), k, 0.26 + 0.10 * voice * Math.sin(t * 13), 0.05 * Math.sin(t * 1.7));
  arm(root, touch, 'l', k, 0.10, 1.05, 0.50, 0.9, -0.5, -0.2); point(root, touch('hand_l'), k, 0, -0.35, 1);
  turn(touch('clavicle_r'), k, 0); arm(root, touch, 'r', k, -0.30, 0.98, 0.18, -0.5, -0.2, -1);
}

/** On the ground with both arms round the knees, rocking. The face comes up every few seconds, and goes down again. */
export function huddle(root: THREE.Object3D, touch: Touch, k: number, t: number) {
  const rock = 0.05 * Math.sin(t * 2.3), up = ease((Math.sin(t * 0.61) - 0.55) * 5), shiver = 0.012 * Math.sin(t * 37); hipsAt(root, touch('hips'), k, 0, 0.13, -0.10); turn(touch('hips'), k, -0.02 + rock);
  for (const s of ['l', 'r'] as const) { const o = s === 'l' ? 1 : -1; leg(root, touch, s, k, o * 0.10, 0.085, 0.30 + o * 0.02, o * 0.12, 1, 0.3); face(root, touch(`foot_${s}`), k, 0, o * 0.12); }
  turn(touch('spine_01'), k, 0.34 + rock * 0.5); turn(touch('spine_02'), k, 0.34 + shiver); turn(touch('neck'), k, 0.30 - 0.45 * up); turn(touch('head'), k, 0.34 - 0.75 * up, 0.55 * up * Math.sin(t * 1.9), shiver);
  for (const s of ['l', 'r'] as const) { const o = s === 'l' ? 1 : -1; turn(touch(`clavicle_${s}`), k, 0); arm(root, touch, s, k, o * -0.03, o > 0 ? 0.33 : 0.28, 0.42, o, -0.1, 0.1); point(root, touch(`hand_${s}`), k, -o, -0.1, 0.05); }
}
/** Walks with you, but only just: shoulders up, hands kneading each other, eyes everywhere. `run` 0..1 gives the arms back to the legs. */
export function nervous(root: THREE.Object3D, touch: Touch, k: number, run: number, t: number) {
  const w = k * (1 - 0.85 * run), a = Math.sin(t * 1.3) + Math.sin(t * 2.17 + 1), knead = 0.018 * Math.sin(t * 9); nudge(touch('spine_01'), 0.08 * k); nudge(touch('spine_02'), 0.12 * k); nudge(touch('head'), -0.10 * k, 0.75 * Math.tanh(2.2 * a) * k);
  for (const s of ['l', 'r'] as const) { const o = s === 'l' ? 1 : -1; turn(touch(`clavicle_${s}`), w, 0, 0, o * 0.16); arm(root, touch, s, w, o * 0.035, 1.14 + o * knead, 0.27, o * 0.8, -0.7, -0.3); point(root, touch(`hand_${s}`), w, -o * 0.7, 0.45, 0.3); }
}
/** Stands. No sway, no breath, arms along the seams. Only the head comes round, to `look`, and does not stop where a neck does; if it need not turn, it tips over. */
export function odd(root: THREE.Object3D, touch: Touch, k: number, look: number, t: number) {
  const f = ease((t - 0.5) / 1.8), y = clamp(look, -2.75, 2.75) * f, tip = 1.15 * f * (1 - Math.min(1, Math.abs(look) / 1.4)); hipsAt(root, touch('hips'), k, 0, 0.93, 0); turn(touch('hips'), k, 0);
  for (const s of ['l', 'r'] as const) { const o = s === 'l' ? 1 : -1; leg(root, touch, s, k, o * 0.095, 0.085, 0); face(root, touch(`foot_${s}`), k, 0); turn(touch(`clavicle_${s}`), k, 0); }
  turn(touch('spine_01'), k, 0); turn(touch('spine_02'), k, -0.02); turn(touch('neck'), k, 0.02, y * 0.35, tip * 0.4); turn(touch('head'), k, 0.06 * f, y * 0.65, tip * 0.6);
  for (const s of ['l', 'r'] as const) { const o = s === 'l' ? 1 : -1; point(root, touch(`upperArm_${s}`), k, o * 0.09, -1, 0); point(root, touch(`forearm_${s}`), k, 0, -1, 0.02); turn(touch(`hand_${s}`), k, 0); }
}
/** On the back, for whoever comes when it is over. */
export function lie(root: THREE.Object3D, touch: Touch, k: number) {
  fall(root, touch, k, 0.40); const legs = (s: 'l' | 'r', x: number, z: number) => { point(root, touch(`thigh_${s}`), k, x, 0.06, z); point(root, touch(`shin_${s}`), k, x * 0.4, -0.05, z); }; legs('l', 0.32, 1); legs('r', -0.10, 1); turn(touch('neck'), k, 0); turn(touch('head'), k, -0.08, 0.7);
}
/** Where something has put a body. 1 = sat down against a wall, 2 = stood behind a window with one hand on the glass. Nothing in it moves. `o` 1 or -1 = which way it leans. */
export function propped(root: THREE.Object3D, touch: Touch, how: number, o: number) {
  const hips = touch('hips'); for (const s of ['l', 'r'] as const) turn(touch(`clavicle_${s}`), 1, 0);
  const near = o > 0 ? 'l' : 'r', far = o > 0 ? 'r' : 'l'; if (how === 1) {
    hipsAt(root, hips, 1, 0, 0.12, -0.10); turn(hips, 1, -0.16, 0, 0.03 * o); leg(root, touch, near, 1, o * 0.24, 0.07, 0.70, o * 0.5, 1, 0); face(root, touch(`foot_${near}`), 1, -0.45, 0, -0.7 * o); leg(root, touch, far, 1, o * -0.17, 0.085, 0.44, o * -0.6, 1, 0.2); face(root, touch(`foot_${far}`), 1, 0, -0.3 * o);
    turn(touch('spine_01'), 1, 0.10, 0, -0.06 * o); turn(touch('spine_02'), 1, 0.20, 0, -0.10 * o); turn(touch('neck'), 1, 0.38, 0, -0.15 * o); turn(touch('head'), 1, 0.36, 0.12 * o, -0.42 * o);
    arm(root, touch, near, 1, o * 0.36, 0.05, 0.14, o, 0.1, -0.5); point(root, touch(`hand_${near}`), 1, o * 0.2, -0.05, 1); arm(root, touch, far, 1, o * -0.06, 0.20, 0.22, -o, 0.1, -0.2); point(root, touch(`hand_${far}`), 1, o * 0.5, -0.2, 0.7); return;
  }
  hipsAt(root, hips, 1, 0, 0.91, 0.04); turn(hips, 1, -0.06, 0, 0.05 * o); leg(root, touch, near, 1, o * 0.08, 0.10, 0.02); face(root, touch(`foot_${near}`), 1, 0.45); leg(root, touch, far, 1, o * -0.12, 0.12, -0.12); face(root, touch(`foot_${far}`), 1, 0.75);
  turn(touch('spine_01'), 1, 0.05, 0, -0.05 * o); turn(touch('spine_02'), 1, 0.10, 0, -0.06 * o); turn(touch('neck'), 1, 0.12); face(root, touch('head'), 1, 0.14, 0, -0.62 * o);
  point(root, touch(`upperArm_${near}`), 1, o * 0.10, -1, 0.12); point(root, touch(`forearm_${near}`), 1, 0, -1, 0.10); turn(touch(`hand_${near}`), 1, 0.2); arm(root, touch, far, 1, o * -0.24, 1.44, 0.52, -o, -0.8, 0); point(root, touch(`hand_${far}`), 1, o * -0.12, 1, 0.12);
}
