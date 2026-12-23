// What fills the lens of somebody it holds, for 0.9 s: the same faces as in Monsters.ts, modelled again for thirty centimetres. Every part is an instance of
// the monsters' own batch, so it costs no draw call and compiles nothing when it comes. It is really there, lit by your own torch, and the
// bullet you fire at it hits: only what is in front of the camera is placed in front of the camera.
import * as THREE from 'three';
import type { EnemyKind } from '../../../shared/protocol';
import type { HostKind } from './MonsterAnim';
import type { MonsterView, Rig } from './Monsters';

interface Shape { root: THREE.Object3D; joints: Record<string, THREE.Object3D>; ids: number[] }
const mix = THREE.MathUtils.lerp, ramp = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b), WHITE = new THREE.Color(1, 1, 1);
/** A blow: fast in, and it stays. */
const snap = (a: number, b: number, x: number) => { const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1); return 1 - (1 - t) ** 3; };
const _v = new THREE.Vector3(), NAMES = ['one', 'two', 'three'] as const;

export class GrabFace {
  /** Reduced motion: it comes closer and opens, but nothing shakes. */
  gentle = false;
  private shapes = new Map<HostKind, Shape>(); private kind: HostKind | null = null; private t = 0; private last = 0;
  constructor(private monsters: MonsterView) { for (const k in monsters.assets.close) this.build(k as HostKind, monsters.assets.close[k as HostKind]); }
  /** Whose face it is, or null. */
  get showing() { return this.kind; }

  /** Every frame that a monster lifts the local player, after the camera is final and before the picture is drawn. k = how much of the 0.9 s is gone, 0..1. */
  show(kind: EnemyKind, k: number, camera: THREE.Camera) {
    const s = this.shapes.get(kind as HostKind); if (!s) { this.clear(); return; } if (this.kind !== kind) { this.clear(); this.kind = kind as HostKind; for (const id of s.ids) this.monsters.batch.show(id, true); }
    // Its own clock for shaking and breathing, so a server that hangs does not freeze the face.
    const now = performance.now() / 1000; this.t = (this.t + Math.min(0.05, this.last ? now - this.last : 0)) % 1000; this.last = now; camera.updateWorldMatrix(true, false);
    this[this.kind!](s, THREE.MathUtils.clamp(k, 0, 1), this.t, this.gentle ? 0 : 1);
    s.root.updateMatrix(); s.root.matrixWorld.multiplyMatrices(camera.matrixWorld, s.root.matrix); for (const c of s.root.children) c.updateMatrixWorld(true);
    this.monsters.behead(this.kind, _v.setFromMatrixPosition(camera.matrixWorld)); this.monsters.batch.dirty = true;
  }
  /** Right after `show`: your torch is in your hand and would light its chin, so for these 0.9 s it shines past your head at what holds you.
   *  `least` = what the lamp of the recorder still gives when the torch has failed. */
  aim(l: THREE.SpotLight, camera: THREE.Camera, least = 34) {
    if (!this.kind) return; const e = camera.matrixWorld.elements; l.position.set(e[12] + e[8] * 0.34 - e[4] * 0.05 + e[0] * 0.06, e[13] + e[9] * 0.34 - e[5] * 0.05 + e[1] * 0.06, e[14] + e[10] * 0.34 - e[6] * 0.05 + e[2] * 0.06);
    l.target.position.set(e[12] - e[8], e[13] - e[9], e[14] - e[10]); l.target.updateMatrixWorld(); l.updateMatrixWorld(); l.intensity = THREE.MathUtils.clamp(l.intensity, least, 58); if (l.distance < 5) l.distance = 34;
  }
  /** Saved, downed, dead, or the match is over. Safe to call every frame. */
  clear() { if (!this.kind) return; for (const id of this.shapes.get(this.kind)!.ids) this.monsters.batch.show(id, false); this.kind = null; this.last = 0; this.monsters.behead(null, _v); }
  dispose() { this.clear(); for (const s of this.shapes.values()) for (const id of s.ids) this.monsters.batch.drop(id); this.shapes.clear(); }

  private build(kind: HostKind, rig: Rig) {
    const joints: Record<string, THREE.Object3D> = {}, ids: number[] = [], nodes = rig.joints.map(j => { const o = new THREE.Object3D(); o.name = j.name; o.position.copy(j.rest); joints[j.name] = o; return o; });
    rig.joints.forEach((j, i) => { if (j.parent >= 0) nodes[j.parent].add(nodes[i]); if (j.geometry.index!.count) { const id = this.monsters.batch.attachNode(nodes[i], this.monsters.batch.geometryId(j.geometry), WHITE, 0); this.monsters.batch.show(id, false); ids.push(id); } });
    // The model's place in the world of its file means nothing here: the root sits in front of the lens.
    nodes[0].position.set(0, 0, 0); nodes[0].matrixAutoUpdate = false; this.shapes.set(kind, { root: nodes[0], joints, ids });
  }
  /** Metres in front of the lens, right, up; turned by pitch, yaw, roll. The face looks at the camera at rest. */
  private place(s: Shape, d: number, x: number, y: number, rx = 0, ry = 0, rz = 0, size = 1) { s.root.position.set(x, y, -d); s.root.rotation.set(rx, ry, rz, 'YXZ'); s.root.scale.setScalar(size); }

  // ---------- 0.9 s each ----------
  /** The neck brings it in from above. The jaw comes apart at once, then further than it can, the second pair comes forward, and it goes over your head. */
  private shrieker(s: Shape, k: number, t: number, live: number) {
    const in_ = snap(0, 0.16, k), over = ramp(0.55, 1, k), bite = Math.max(0, Math.sin(k * 31)) * ramp(0.2, 0.3, k) * (1 - over) * live, open = 0.25 + 0.75 * snap(0.05, 0.24, k) + 0.55 * over - 0.28 * bite, sh = live * (0.004 + 0.006 * k), j = s.joints;
    this.place(s, mix(mix(0.66, 0.37, in_), 0.150, over) - 0.03 * bite, sh * Math.sin(t * 61), mix(mix(0.24, -0.005, in_), 0.010, over) + sh * Math.sin(t * 83), mix(0.7, 0.16, in_) - 0.20 * over + 0.03 * live * Math.sin(t * 47), 0.05 * live * Math.sin(t * 29), mix(-0.6, 0.10, in_) + 0.05 * live * Math.sin(t * 19));
    j.jaw_l.rotation.set(0.10 * open, 0.50 * Math.min(1, open), 0.46 * open, 'ZYX'); j.jaw_r.rotation.set(0.10 * open, -0.50 * Math.min(1, open), -0.46 * open, 'ZYX');
    const inner = ramp(0.38, 0.7, k), gnash = 0.5 + 0.5 * Math.sin(t * 34) * live; j.inner_l.position.z = this.rest(s, 'inner_l').z + 0.055 * inner; j.inner_r.position.z = this.rest(s, 'inner_r').z + 0.055 * inner; j.inner_l.rotation.set(0, 0.5 * inner * gnash, 0.45 * inner * gnash); j.inner_r.rotation.set(0, -0.5 * inner * gnash, -0.45 * inner * gnash);
    // The throat swallows: rings wider as you come nearer.
    j.throat.scale.set(1 + 0.45 * over + 0.05 * Math.sin(t * 13), 1 + 0.45 * over + 0.05 * Math.sin(t * 13 + 1), 1);
  }
  /** Skin first: the palm shuts over the lens. Then the fingers open one after the other, and in the gap is the eye, wide awake. Then they shut again. */
  private lurker(s: Shape, k: number, t: number, live: number) {
    const slap = snap(0, 0.10, k), peek = ramp(0.26, 0.46, k), shut = ramp(0.84, 0.95, k), open = peek * (1 - shut), sh = live * Math.sin(t * 43) * 0.0025, j = s.joints;
    this.place(s, mix(0.34, 0.205, ramp(0.25, 0.8, k)), -0.034 + sh, -0.046, 0.05, -0.08 + 0.03 * Math.sin(t * 2.1), 0.16 + 0.02 * live * Math.sin(t * 17));
    // The face is behind the hand; the hand hangs from the face's frame, so it is brought back to the lens here.
    const d = s.root.position.z; const roll = mix(0.9, 0.26, slap) + open * 0.16; j.hand.position.set(mix(0.16, 0.030, slap) + open * 0.052, mix(-0.24, -0.006, slap) - open * 0.080, -d - mix(0.17, 0.078, slap) - open * 0.058); j.hand.rotation.set(-0.10 - 0.25 * (1 - slap), 0.10, roll - 0.16 + sh * 6, 'YXZ');
    for (let i = 0; i < 4; i++) { const u = i - 1.5, o = ramp(0.26 + 0.045 * (3 - i), 0.44 + 0.045 * (3 - i), k) * (1 - shut), tap = live * 0.05 * Math.max(0, Math.sin(t * 9 + i * 1.3)); j[`f${i}`].rotation.set(0.10 - 0.05 * o + tap, 0, -u * (0.015 + 0.27 * o)); j[`g${i}`].rotation.set(0.30 + 0.45 * o + tap * 2, 0, 0); }
    j.thumb.rotation.set(0.1, 0, 0.10 + 0.45 * open);
    // It looks at the middle of the lens, then at your other eye, in jumps. The lid shuts once, too slowly.
    const dart = Math.floor(t * 3.1), h = (n: number) => { const x = Math.sin(n * 91.7) * 4375.5; return x - Math.floor(x) - 0.5; }, wide = ramp(0.40, 0.55, k); j.eye.rotation.set(0.10 + 0.16 * h(dart), -0.10 + 0.30 * h(dart + 7), 0); j.eye.position.z = this.rest(s, 'eye').z + 0.004 * wide;
    j.lid.rotation.x = 0.55 * ramp(0.56, 0.62, k) * (1 - ramp(0.64, 0.72, k)) - 0.28 * wide; j.jaw.rotation.x = 0.12 + 0.75 * ramp(0.45, 0.9, k) + 0.05 * live * Math.sin(t * 31);
  }
  /** Somebody asleep, too close. It tips its head, as if it knew you, and opens down the middle. */
  private mimic(s: Shape, k: number, t: number, live: number) {
    const in_ = snap(0, 0.18, k), split = ramp(0.22, 0.34, k), wide = ramp(0.36, 0.66, k), eat = ramp(0.66, 1, k), sh = live * (0.001 + 0.006 * wide), open = 0.16 * split + 1.05 * wide + 0.50 * eat, j = s.joints;
    this.place(s, mix(mix(0.50, 0.335, in_), 0.150, eat), sh * Math.sin(t * 57), 0.004 + sh * Math.sin(t * 71), 0.05 - 0.10 * eat, 0.05 * live * Math.sin(t * 23) * wide, mix(0.0, 0.34, ramp(0.05, 0.24, k)) * (1 - 0.6 * eat) + 0.03 * live * Math.sin(t * 31) * wide);
    j.half_l.rotation.y = open + 0.05 * live * Math.sin(t * 37) * wide; j.half_r.rotation.y = -open * 0.94 + 0.05 * live * Math.sin(t * 41) * wide;
    j.tongue_l.rotation.set(-0.10 + 0.5 * (1 - wide) + 0.16 * Math.sin(t * 11), 0.25 * Math.sin(t * 8), 0); j.tongue_r.rotation.set(0.10 - 0.5 * (1 - wide) + 0.16 * Math.sin(t * 9 + 2), 0.25 * Math.sin(t * 7 + 1), 0); const out = 0.35 + 0.65 * wide + 0.25 * eat; j.tongue_l.scale.set(1, 1, out); j.tongue_r.scale.set(1, 1, out);
  }
  /** It lifts you up to its face and breathes on you. Everything that hangs from it arrives a moment later and knocks against the lens. */
  private brute(s: Shape, k: number, t: number, live: number) {
    const in_ = snap(0, 0.24, k), roar = ramp(0.38, 0.62, k), end = ramp(0.72, 1, k), breath = Math.sin(t * 7.5) * 0.5 + 0.5, sh = live * (0.002 + 0.008 * roar), j = s.joints;
    this.place(s, mix(mix(0.70, 0.40, in_), 0.235, end) - 0.012 * breath, 0.012 + sh * Math.sin(t * 49), mix(mix(-0.16, 0.012, in_), 0.055, end) + sh * Math.sin(t * 67), mix(0.35, -0.02, in_) - 0.10 * roar - 0.14 * end, 0.10 * Math.sin(t * 2.3) * (1 - roar), 0.09 + 0.03 * live * Math.sin(t * 13));
    const open = 0.10 + 0.12 * breath + 0.62 * roar + 0.20 * end; j.jaw.rotation.set(open, 0.04 * live * Math.sin(t * 27) * roar, 0); j.tongue.rotation.set(-0.35 * roar + 0.10 * Math.sin(t * 15), 0.18 * Math.sin(t * 9), 0);
    const puff = 1 + 0.16 * breath * (1 - 0.5 * roar); j.cheek_l.scale.set(puff, 1, puff); j.cheek_r.scale.set(puff, 1, puff); j.cheek_l.rotation.x = j.cheek_r.rotation.x = open * 0.35;
    // Pendulums: pushed by the lift, then by its breath.
    const push = Math.exp(-k * 2.2); j.hook.rotation.set(0.55 * push * Math.sin(t * 6.3) - 0.16 * roar, 0, 0.42 * push * Math.sin(t * 5.6 + 1) + 0.06 * Math.sin(t * 4)); j.lamp.rotation.set(0.45 * push * Math.sin(t * 5.1 + 2) - 0.12 * roar, 0.4 * Math.sin(t * 1.7), 0.36 * push * Math.sin(t * 4.9) + 0.05 * Math.sin(t * 3.3)); j.shears.rotation.set(0.5 * push * Math.sin(t * 6.9 + 3), 0.6 * Math.sin(t * 2.1), 0.5 * push * Math.sin(t * 6.1 + 2) + 0.08 * Math.sin(t * 4.4));
  }
  /** Small and upside down. The server lets no crawler lift anybody; this is for whoever wants one on the lens all the same. */
  private crawler(s: Shape, k: number, t: number, live: number) {
    const in_ = snap(0, 0.16, k), end = ramp(0.7, 1, k), snapT = Math.max(0, Math.sin(k * 40)) * live, sh = 0.004 * live, j = s.joints;
    this.place(s, mix(mix(0.40, 0.255, in_), 0.165, end), sh * Math.sin(t * 73), mix(0.12, -0.012, in_) + sh * Math.sin(t * 91), 0.78 - 0.14 * snapT, 0.22 * Math.sin(t * 17) * live, 0.22 * Math.sin(t * 13) * live + 0.12);
    j.jaw.rotation.x = -(0.35 + 0.55 * ramp(0.1, 0.4, k) + 0.25 * end) + 0.42 * snapT; j.tongue.rotation.set(-0.2 + 0.2 * Math.sin(t * 19), 0.35 * Math.sin(t * 12), 0);
  }
  /** She has been so looking forward to this. The eyes go from one of yours to the other; the hooks pull; and when the smile cannot get any wider, the rest of her opens. */
  private matriarch(s: Shape, k: number, t: number, live: number) {
    const in_ = snap(0, 0.20, k), pull = ramp(0.22, 0.44, k), wide = ramp(0.40, 0.66, k), end = ramp(0.70, 1, k), sh = live * (0.001 + 0.007 * wide), j = s.joints, dart = Math.floor(t * 2.7), h = (n: number) => { const x = Math.sin(n * 91.7) * 4375.5; return x - Math.floor(x) - 0.5; };
    this.place(s, mix(mix(0.78, 0.43, in_), 0.265, end), sh * Math.sin(t * 53), mix(mix(0.20, -0.005, in_), 0.070, end) + sh * Math.sin(t * 69), mix(0.45, 0.02, in_) - 0.16 * end, 0.05 * Math.sin(t * 1.9), mix(-0.30, 0.16, ramp(0.02, 0.30, k)) * (1 - 0.5 * end) + 0.03 * live * Math.sin(t * 33) * wide);
    j.jaw.rotation.set(0.04 + 0.62 * wide + 0.34 * end + 0.05 * live * Math.sin(t * 29) * wide, 0, 0.02 * live * Math.sin(t * 37)); j.tongue.rotation.set(-0.30 * wide + 0.12 * Math.sin(t * 13), 0.22 * Math.sin(t * 9) * wide, 0);
    j.eye_l.rotation.set(0.10 * h(dart) + 0.05, 0.05 + 0.26 * h(dart + 5), 0); j.eye_r.rotation.set(0.10 * h(dart) + 0.05, -0.05 + 0.26 * h(dart + 5) - 0.10 * end, 0); const out = 0.006 * wide; j.eye_l.position.z = this.rest(s, 'eye_l').z + out; j.eye_r.position.z = this.rest(s, 'eye_r').z + out;
    const tug = 0.014 * pull + 0.010 * wide + 0.002 * live * Math.sin(t * 41); j.hook_l.position.set(this.rest(s, 'hook_l').x + tug * 0.5, this.rest(s, 'hook_l').y + tug, this.rest(s, 'hook_l').z); j.hook_r.position.set(this.rest(s, 'hook_r').x - tug * 0.5, this.rest(s, 'hook_r').y + tug * 0.9, this.rest(s, 'hook_r').z); j.hook_l.rotation.z = 0.10 * pull; j.hook_r.rotation.z = -0.10 * pull;
    const unzip = ramp(0.46, 0.80, k); j.zip_l.rotation.set(0, 1.5 * unzip, 0.12 * unzip); j.zip_r.rotation.set(0, -1.45 * unzip, -0.12 * unzip); const push = Math.exp(-k * 1.8); j.card.rotation.set(0.45 * push * Math.sin(t * 5.7), 0.7 * Math.sin(t * 2.3) * push, 0.40 * push * Math.sin(t * 6.4 + 1) + 0.05 * Math.sin(t * 3.7));
  }
  /** Three men count you. The horn comes over your face like a mask, and at the bottom of it something that has only ever listened opens its eye. */
  private abomination(s: Shape, k: number, t: number, live: number) {
    const in_ = snap(0, 0.22, k), wake = ramp(0.34, 0.46, k), end = ramp(0.60, 1, k), sh = live * (0.0015 + 0.006 * wake), j = s.joints; this.place(s, mix(mix(0.95, 0.58, in_), 0.185, end), sh * Math.sin(t * 59), mix(mix(-0.10, 0.055, in_), 0.0, end) + sh * Math.sin(t * 73), mix(-0.35, 0.0, in_), 0.06 * Math.sin(t * 2.1) * (1 - end), mix(0.35, 0.0, in_) + 0.03 * live * Math.sin(t * 27) * wake);
    for (let i = 0; i < 3; i++) { const n = NAMES[i], f = j[n], beat = (t * (2.6 + i * 0.37) + i * 0.4) % 1, word = Math.sin(Math.min(1, beat * 1.6) * Math.PI), jerk = Math.sin(Math.floor(t * (1.7 + i * 0.3)) * 12.9 + i * 4) * 0.13; f.rotation.set(-0.06 * word + 0.10 * end, (i === 0 ? 0.30 : i === 1 ? -0.30 : 0) * ramp(0.12, 0.3, k) + jerk * live, jerk * 0.6 * live); j[`${n}_jaw`].rotation.set(0.05 + 0.34 * word + 0.25 * wake, 0, 0); }
    const blink = ramp(0.57, 0.60, k) * (1 - ramp(0.60, 0.65, k)), open = wake * (1 - blink); j.lid_l.rotation.y = 1.35 * open; j.lid_r.rotation.y = -1.35 * open; const swell = 1 + 0.10 * end + 0.03 * Math.sin(t * 12); j.throat.scale.set(swell, swell, 1); j.throat.position.z = this.rest(s, 'throat').z + 0.045 * end; j.tongue.rotation.set(0.10 + 0.30 * Math.sin(t * 7) + 0.4 * wake, 0.35 * Math.sin(t * 5.3), 0); j.tongue.scale.set(1, 1, 1 - 0.35 * end);
  }
  private rest(s: Shape, name: string): THREE.Vector3 { const o = s.joints[name]; return (o.userData.rest ??= o.position.clone()) as THREE.Vector3; }
}

