// Whatever does not move by itself: at most six falling bodies with physics, sixty that lie, and the dead the dressing puts out.
// One batch, so all of them are one draw call; a ragdoll is only a row of its pose texture that bodies write every frame.
import * as THREE from 'three';
import { G_RAGDOLL, type Physics, RAPIER } from '../physics/World';
import { Bodies, FLAG, livePose } from '../zombies/bodies';
import { type Kit, seeded } from '../zombies/context';
import { B, N, readBone, REST, ROW, Skeleton, writeBone } from '../zombies/skeleton';

export const RAGS = 6, CORPSES = 60, PROPS = 48;
const MAX_LIN = 14, MAX_ANG = 12, FREEZE_SEC = 4;
/** bone, parent in this list, capsule half length, radius, offset along the bone. */
const PARTS: readonly (readonly [number, number, number, number, number])[] = [
  [B.hips, -1, 0.04, 0.12, 0.04], [B.spine_02, 0, 0.07, 0.14, 0.1], [B.head, 1, 0.025, 0.1, 0.1],
  [B.upperArm_l, 1, 0.09, 0.048, -0.15], [B.forearm_l, 3, 0.12, 0.04, -0.17], [B.upperArm_r, 1, 0.09, 0.048, -0.15], [B.forearm_r, 5, 0.12, 0.04, -0.17],
  [B.thigh_l, 0, 0.14, 0.068, -0.22], [B.shin_l, 7, 0.16, 0.055, -0.24], [B.thigh_r, 0, 0.14, 0.068, -0.22], [B.shin_r, 9, 0.16, 0.055, -0.24],
];
/** Bones without a body go with the one they hang on. */
const WITH: readonly (readonly [number, number])[] = [[B.spine_01, B.hips], [B.neck, B.spine_02], [B.jaw, B.head], [B.hose, B.head], [B.hand_l, B.forearm_l], [B.hand_r, B.forearm_r], [B.foot_l, B.shin_l], [B.foot_r, B.shin_r]];
interface Rag { bodies: (RAPIER.RigidBody | null)[]; anchor: THREE.Vector3; age: number; live: boolean; flags: number; look: number }
const _m = new THREE.Matrix4(), _b = new THREE.Matrix4(), _t = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _v = new THREE.Vector3(), _c = new THREE.Color(), ONE = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0);

export class Corpses {
  readonly bodies: Bodies; private pose: ReturnType<typeof livePose>; private rags: Rag[] = Array.from({ length: RAGS }, () => ({ bodies: [], anchor: new THREE.Vector3(), age: 0, live: false, flags: 0, look: 0 }));
  private next = 0; private props = 0; private phys: Physics | null = null; private skeleton = new Skeleton(); private rnd = seeded(11);
  constructor(private kit: Kit) {
    const n = RAGS + CORPSES + PROPS; this.pose = livePose(n);
    this.bodies = new Bodies(kit.coarse, { name: 'redline_corpses', capacity: n, pose: this.pose.tex, skin: kit.skin, time: kit.time }); kit.root.add(this.bodies.mesh);
  }
  private put(slot: number, look: number, flags: number, at: THREE.Matrix4, grime: number) {
    this.bodies.look(slot, look); this.bodies.place(slot, at); this.bodies.set(slot, slot, slot, 0, flags); this.bodies.tint(slot, _c.setScalar(grime), 0); this.bodies.show(slot, true); this.pose.tex.needsUpdate = true;
  }
  private corpseSlot() { const slot = RAGS + this.next; this.next = (this.next + 1) % CORPSES; return slot; }
  /** Stretched out dead in no particular order, as a row of bones relative to where it lies. */
  private sprawl(slot: number, seed: number) {
    const s = this.skeleton, r = seeded(seed), back = r() < 0.5 ? -1 : 1, x = (k: number) => (r() - 0.5) * k; s.rest();
    s.nodes['hips'].position.set(0, 0.14, 0); s.set('hips', 1.54 * back, x(0.5), x(0.2)); s.set('spine_02', x(0.3), x(0.5), x(0.3)); s.set('neck', x(0.5), x(1.4), x(0.4)); s.set('jaw', 0.2 + r() * 0.5);
    for (const [side, k] of [['l', 1], ['r', -1]] as const) { s.set(`upperArm_${side}`, x(0.3), 0, k * (0.3 + r() * 2.4)); s.set(`forearm_${side}`, 0, 0, k * x(1.8)); s.set(`thigh_${side}`, x(0.3), 0, k * r() * 0.5); s.set(`shin_${side}`, x(0.4), 0, x(0.6)); }
    s.write(this.pose.data, slot);
  }
  /** One that was never alive on this screen. */
  lay(look: number, x: number, z: number, near: number, yaw: number, flags = 0, seed = 1) {
    const slot = this.corpseSlot(); this.sprawl(slot, seed);
    this.put(slot, look, flags, _m.compose(_p.set(x, this.kit.ground(x, z, near), z), _q.setFromAxisAngle(UP, yaw), ONE), 1);
  }
  /** Furniture of the dead: posed once by `pose` (or sprawled), never recycled. */
  prop(look: number, at: THREE.Matrix4, flags: number, pose?: (s: Skeleton, twitch: number) => void, seed = 1) {
    if (this.props >= PROPS) return; const slot = RAGS + CORPSES + this.props++;
    if (pose) { this.skeleton.rest(); pose(this.skeleton, 0); this.skeleton.write(this.pose.data, slot); } else this.sprawl(slot, seed);
    this.put(slot, look, flags, at, 0.7); if (pose) this.posed.push({ slot, pose });
  }
  private posed: { slot: number; pose: (s: Skeleton, twitch: number) => void }[] = [];
  /** A finger, a foot: one of the posed dead, moved by `k` 0..1 and back to stillness at 0. */
  twitch(which: number, k: number) {
    const d = this.posed[which % Math.max(1, this.posed.length)]; if (!d) return; this.skeleton.rest(); d.pose(this.skeleton, k); this.skeleton.write(this.pose.data, d.slot); this.pose.tex.needsUpdate = true;
  }
  /** It dies where `at` and the row in `from` have it, and goes over along `dir`. */
  fall(look: number, flags: number, at: THREE.Matrix4, from: Float32Array, dir: THREE.Vector3, phys: Physics | null) {
    _v.setFromMatrixPosition(at);
    if (!phys) { this.lay(look, _v.x + dir.x * 0.5, _v.z + dir.z * 0.5, _v.y, Math.atan2(-dir.x, -dir.z), flags, Math.floor(this.rnd() * 1e6)); return; }
    if (this.phys !== phys) { this.hook(phys); }
    let slot = this.rags.findIndex(r => !r.live); if (slot < 0) { slot = 0; for (let i = 1; i < RAGS; i++) if (this.rags[i].age > this.rags[slot].age) slot = i; this.bake(slot); }
    const rag = this.rags[slot]; rag.live = true; rag.age = 0; rag.flags = flags; rag.look = look; rag.anchor.copy(_v); rag.bodies.length = 0;
    const world: THREE.Matrix4[] = [];
    for (let i = 0; i < PARTS.length; i++) {
      const [bone, parent, half, r, dy] = PARTS[i], rest = REST[bone], lost = (bone === B.shin_l && flags & FLAG.legL) || (bone === B.shin_r && flags & FLAG.legR) || (bone === B.head && flags & FLAG.headless);
      readBone(from, bone * 12, _b); world.push(new THREE.Matrix4().multiplyMatrices(at, _b).multiply(_t.makeTranslation(rest.x, rest.y, rest.z))); world[i].decompose(_p, _q, _s);
      if (lost) { rag.bodies.push(null); continue; }
      const lift = 0.6 + 0.5 * THREE.MathUtils.clamp(_p.y - _v.y, 0, 1.7), jit = () => (this.rnd() - 0.5);
      const b = phys.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(_p.x, _p.y, _p.z).setRotation(_q).setLinvel(dir.x * 6 * lift + jit(), 1.4 + jit(), dir.z * 6 * lift + jit()).setAngvel({ x: jit() * 6, y: jit() * 4, z: jit() * 6 }).setLinearDamping(0.15).setAngularDamping(1.1).setCcdEnabled(r > 0.09));
      phys.world.createCollider(RAPIER.ColliderDesc.capsule(half, r).setTranslation(0, dy, 0).setCollisionGroups(G_RAGDOLL).setDensity(700).setFriction(0.9), b);
      const up = parent >= 0 ? rag.bodies[parent] : null;
      if (up) { const a = up.translation(), q = up.rotation(), inv = new THREE.Quaternion(q.x, q.y, q.z, q.w).invert(), off = new THREE.Vector3(_p.x - a.x, _p.y - a.y, _p.z - a.z).applyQuaternion(inv); phys.world.createImpulseJoint(RAPIER.JointData.spherical(off, { x: 0, y: 0, z: 0 }), up, b, true).setContactsEnabled(false); }
      this.clamp(b); rag.bodies.push(b);
    }
    this.pose.data.set(from.subarray(0, ROW), slot * ROW);
    // The row is relative to the anchor from now on.
    for (let i = 0; i < N; i++) { readBone(from, i * 12, _b).premultiply(at); _b.elements[12] -= rag.anchor.x; _b.elements[13] -= rag.anchor.y; _b.elements[14] -= rag.anchor.z; writeBone(this.pose.data, slot * ROW + i * 12, _b); }
    this.put(slot, look, flags, _m.makeTranslation(rag.anchor.x, rag.anchor.y, rag.anchor.z), 0.9);
  }
  private hook(phys: Physics) { this.unhook(); this.phys = phys; phys.onStep.push(this.step); }
  private unhook() { const p = this.phys; if (!p) return; const i = p.onStep.indexOf(this.step); if (i >= 0) p.onStep.splice(i, 1); this.phys = null; }
  private clamp(b: RAPIER.RigidBody) {
    const v = b.linvel(), l = Math.hypot(v.x, v.y, v.z); if (l > MAX_LIN) b.setLinvel({ x: v.x * MAX_LIN / l, y: v.y * MAX_LIN / l, z: v.z * MAX_LIN / l }, true);
    const w = b.angvel(), a = Math.hypot(w.x, w.y, w.z); if (a > MAX_ANG) b.setAngvel({ x: w.x * MAX_ANG / a, y: w.y * MAX_ANG / a, z: w.z * MAX_ANG / a }, true);
    const t = b.translation(), g = this.kit.ground(t.x, t.z, t.y - 1) + 0.04; if (t.y < g && g - t.y < 1) { b.setTranslation({ x: t.x, y: g, z: t.z }, true); const u = b.linvel(); if (u.y < 0) b.setLinvel({ x: u.x, y: 0, z: u.z }, true); }
  }
  private step = () => { for (const r of this.rags) if (r.live) for (const b of r.bodies) if (b) this.clamp(b); };
  private sync(slot: number): number {
    const rag = this.rags[slot], data = this.pose.data, row = slot * ROW; let fast = 0;
    for (let i = 0; i < PARTS.length; i++) {
      const b = rag.bodies[i], bone = PARTS[i][0]; if (!b) continue; const t = b.translation(), q = b.rotation(), v = b.linvel(), rest = REST[bone]; fast = Math.max(fast, Math.hypot(v.x, v.y, v.z));
      _m.compose(_p.set(t.x - rag.anchor.x, t.y - rag.anchor.y, t.z - rag.anchor.z), _q.set(q.x, q.y, q.z, q.w), ONE).multiply(_t.makeTranslation(-rest.x, -rest.y, -rest.z)); writeBone(data, row + bone * 12, _m);
    }
    for (const [bone, up] of WITH) data.copyWithin(row + bone * 12, row + up * 12, row + up * 12 + 12);
    for (let i = 0; i < PARTS.length; i++) if (!rag.bodies[i] && PARTS[i][1] >= 0) { const at = row + PARTS[i][0] * 12, up = row + PARTS[PARTS[i][1]][0] * 12; data.copyWithin(at, up, up + 12); }
    this.pose.tex.needsUpdate = true; return fast;
  }
  private free(rag: Rag) { if (this.phys) for (const b of rag.bodies) if (b) this.phys.world.removeRigidBody(b); rag.bodies.length = 0; rag.live = false; }
  /** A ragdoll becomes one of the sixty. */
  private bake(slot: number) {
    const rag = this.rags[slot]; if (!rag.live) return; const to = this.corpseSlot(); this.pose.data.copyWithin(to * ROW, slot * ROW, slot * ROW + ROW);
    this.put(to, rag.look, rag.flags, _m.makeTranslation(rag.anchor.x, rag.anchor.y, rag.anchor.z), 0.8); this.bodies.show(slot, false); this.free(rag);
  }
  update(dt: number) {
    for (let i = 0; i < RAGS; i++) { const r = this.rags[i]; if (!r.live) continue; r.age += dt; const fast = this.sync(i); if (r.age > FREEZE_SEC || (r.age > 1.2 && fast < 0.15)) this.bake(i); }
  }
  /** Everything that fell; with `props` the furniture too. */
  clear(props = false) {
    for (const r of this.rags) this.free(r); for (let i = 0; i < RAGS + CORPSES + (props ? PROPS : 0); i++) this.bodies.show(i, false); this.next = 0; if (props) { this.props = 0; this.posed.length = 0; } this.rnd = seeded(11);
  }
  dispose() { for (const r of this.rags) this.free(r); this.unhook(); this.bodies.dispose(); this.pose.tex.dispose(); }
}
