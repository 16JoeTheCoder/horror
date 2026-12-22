// Articulated ragdolls for players and monsters, flying limbs and pooled blood. All cosmetic, client only.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Vec3 } from '../../../shared/protocol';
import { MAX_LIVE_DOLLS } from '../../../shared/protocol';
import { heightAt, type WorldShape } from '../world/terrain';
import { G_RAGDOLL, RAPIER, type Physics } from './World';

const MAX_LIN = 14, MAX_ANG = 12, LIN_DAMP = 0.15, ANG_DAMP = 0.45, FREEZE_SEC = 6, MAX_CORPSES = 12, MAX_LIMBS = 32;
/** A knock this hard (m/s in one step) takes the hat off. Skins name hat meshes `<skin>_hat_head`. */
const HAT_KNOCK = 2.6, HAT = /_hat_/, HAT_FADE = 26, GRAVITY = 14;
/** What a node below a monster carries to become a body: `userData.capsule`, metres along local Y. */
interface Capsule { half: number; r: number; dy: number }
/** loose = extra spin at the start, so arms and feet flail. small = too light for continuous collision to be worth it. */
interface Joint extends Capsule { node: THREE.Object3D; parent: number; knee: boolean; loose: number; density: number; small: boolean }
interface Part extends Capsule { bone: string; parent?: string; knee?: boolean; loose?: number }
// A player's capsules along local Y. Every bone hangs down from its joint except the torso and head.
const PARTS: Part[] = [
  { bone: 'hips', half: 0.05, r: 0.13, dy: 0.06 },
  { bone: 'spine_02', parent: 'hips', half: 0.07, r: 0.15, dy: 0.10 },
  { bone: 'head', parent: 'spine_02', half: 0.03, r: 0.105, dy: 0.10 },
  ...(['l', 'r'] as const).flatMap((s): Part[] => [
    { bone: `upperArm_${s}`, parent: 'spine_02', half: 0.09, r: 0.05, dy: -0.15 },
    { bone: `forearm_${s}`, parent: `upperArm_${s}`, half: 0.11, r: 0.045, dy: -0.17, loose: 2 },
    { bone: `hand_${s}`, parent: `forearm_${s}`, half: 0.025, r: 0.04, dy: -0.06, loose: 2 },
    { bone: `thigh_${s}`, parent: 'hips', half: 0.14, r: 0.07, dy: -0.22 },
    { bone: `shin_${s}`, parent: `thigh_${s}`, half: 0.16, r: 0.06, dy: -0.24, knee: true },
    { bone: `foot_${s}`, parent: `shin_${s}`, half: 0.015, r: 0.05, dy: -0.01, loose: 1.5 },
  ]),
];
const ONE = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0), NONE: ReadonlySet<string> = new Set();
const _v = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _q2 = new THREE.Quaternion(), _d = new THREE.Vector3();
const spread = () => 0.85 + Math.random() * 0.3, half = (n: number) => (Math.random() - 0.5) * n;

const finite = (v: { x: number; y: number; z: number }) => Number.isFinite(v.x + v.y + v.z);
/** Holds a body to the speed limits and above the terrain. False = the solver blew it up and it must go. */
function clampBody(b: RAPIER.RigidBody, ground?: WorldShape): boolean {
  const t = b.translation(), v = b.linvel(); if (!finite(t) || !finite(v) || !finite(b.angvel())) return false;
  if (ground) { const g = heightAt(ground, t.x, t.z) + 0.03; if (t.y < g) { b.setTranslation({ x: t.x, y: g, z: t.z }, true); if (v.y < 0) { v.y = 0; b.setLinvel(v, true); } } }
  const l = Math.hypot(v.x, v.y, v.z); if (l > MAX_LIN) b.setLinvel({ x: v.x * MAX_LIN / l, y: v.y * MAX_LIN / l, z: v.z * MAX_LIN / l }, true);
  const w = b.angvel(), a = Math.hypot(w.x, w.y, w.z); if (a > MAX_ANG) b.setAngvel({ x: w.x * MAX_ANG / a, y: w.y * MAX_ANG / a, z: w.z * MAX_ANG / a }, true);
  return true;
}
/** Rapier refuses degenerate shapes, and a joint chain of specks is unstable. */
const capsule = (c: Capsule) => RAPIER.ColliderDesc.capsule(Math.max(0.01, c.half), Math.max(0.02, c.r)).setTranslation(0, c.dy, 0).setCollisionGroups(G_RAGDOLL);
const capsuleOf = (o: THREE.Object3D): Capsule | null => { const c = o.userData.capsule as Capsule | undefined; return c && Number.isFinite(c.half + c.r + c.dy) ? c : null; };

/** The bones of a player's clone. A severed limb and everything below it is not simulated. */
function playerJoints(root: THREE.Object3D, severed: ReadonlySet<string>): Joint[] {
  const out: Joint[] = [], at = new Map<string, number>();
  for (const p of PARTS) {
    const node = root.getObjectByName(p.bone), parent = p.parent ? at.get(p.parent) ?? -1 : -1; if (!node || severed.has(p.bone) || (p.parent && parent < 0)) continue;
    at.set(p.bone, out.length); out.push({ node, parent, half: p.half, r: p.r, dy: p.dy, knee: !!p.knee, loose: p.loose ?? 1, density: p.parent ? 700 : 1100, small: /^(hand|foot)/.test(p.bone) });
  }
  return out;
}
/** Every node with a capsule, joined to the nearest ancestor that has one. */
function taggedJoints(root: THREE.Object3D): Joint[] {
  const out: Joint[] = [];
  const walk = (o: THREE.Object3D, parent: number, depth: number) => {
    const c = capsuleOf(o);
    if (c && (parent >= 0 || !out.length)) { out.push({ node: o, parent, half: c.half, r: c.r, dy: c.dy, knee: !!o.userData.knee, loose: depth > 1 ? 1.7 : 1, density: parent < 0 ? 1100 : 700, small: c.half + c.r < 0.08 }); parent = out.length - 1; depth++; }
    for (const k of o.children) walk(k, parent, depth);
  };
  walk(root, -1, 0); return out;
}

export class Ragdoll {
  age = 0; frozen = false;
  private limbs: { bone: THREE.Object3D; body: RAPIER.RigidBody }[] = [];
  /** Set when a knock was hard enough; RagdollSystem then throws the hat. */
  hatOff: THREE.Vector3 | null = null; hatDone = false;
  private headV = new THREE.Vector3(); private head: RAPIER.RigidBody | null = null;
  private top: THREE.Object3D; private tip: Topple | null = null;
  private readonly push = new THREE.Vector3();
  /** root is already in the scene, posed, with fresh world matrices. */
  constructor(private phys: Physics, readonly root: THREE.Object3D, private joints: Joint[], vel: THREE.Vector3, impulse: THREE.Vector3, readonly player: boolean) {
    const v = this.push.copy(vel).add(impulse).clampLength(0, MAX_LIN), bodies: RAPIER.RigidBody[] = [], at: THREE.Vector3[] = [], turn: THREE.Quaternion[] = [];
    this.top = joints[0]?.node ?? root;
    let lo = Infinity, hi = -Infinity; for (const j of joints) { const y = j.node.matrixWorld.elements[13]; lo = Math.min(lo, y); hi = Math.max(hi, y); }
    for (const p of joints) {
      p.node.matrixWorld.decompose(_p, _q, _s);
      // A monster is hit where it stands: the upper body leaves first, so it goes over instead of sliding away upright.
      const lean = player || hi - lo < 0.2 ? 1 : 0.6 + 0.6 * (_p.y - lo) / (hi - lo), spin = () => half(7) * p.loose;
      const b = phys.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(_p.x, _p.y, _p.z).setRotation(_q)
        .setLinvel(v.x * spread() * lean, v.y * spread(), v.z * spread() * lean).setAngvel({ x: spin(), y: spin(), z: spin() })
        .setLinearDamping(LIN_DAMP).setAngularDamping(ANG_DAMP).setCcdEnabled(!p.small));
      phys.world.createCollider(capsule(p).setDensity(p.density).setFriction(0.9).setRestitution(0.15), b);
      if (p.parent >= 0) {
        // Anchor in the parent body's own metres: bodies carry no scale, a bone may.
        const inv = _q2.copy(turn[p.parent]).invert(), a = _p.clone().sub(at[p.parent]).applyQuaternion(inv), o = { x: 0, y: 0, z: 0 };
        const rel = inv.multiply(_q), bend = 2 * Math.atan2(rel.x, rel.w), now = bend > Math.PI ? bend - 2 * Math.PI : bend < -Math.PI ? bend + 2 * Math.PI : bend;
        // A hinge only fits when the pose bends about X. Anything else would be snapped straight, so it gets a ball joint.
        const hinge = p.knee && Math.hypot(rel.y, rel.z) < 0.2, back = now < -0.3;
        const jd = hinge ? RAPIER.JointData.revolute(a, o, { x: 1, y: 0, z: 0 }) : RAPIER.JointData.spherical(a, o);
        if (hinge) { jd.limitsEnabled = true; jd.limits = back ? [Math.min(-2.3, now - 0.1), 0.05] : [Math.min(-0.05, now - 0.02), Math.max(2.3, now + 0.1)]; }
        phys.world.createImpulseJoint(jd, bodies[p.parent], b, true).setContactsEnabled(false);
      }
      bodies.push(b); at.push(_p.clone()); turn.push(_q.clone()); this.limbs.push({ bone: p.node, body: b }); clampBody(b);
      if (player && p.node.name === 'head') { this.head = b; const h = b.linvel(); this.headV.set(h.x, h.y, h.z); }
    }
    if (player && impulse.length() > 5) this.hatOff = v.clone();
  }
  step() {
    if (this.frozen) return;
    for (const l of this.limbs) if (!clampBody(l.body, this.phys.shape)) { this.drop(); return; }
    if (this.head) { const h = this.head.linvel(); if (!this.hatOff && Math.hypot(h.x - this.headV.x, h.y - this.headV.y, h.z - this.headV.z) > HAT_KNOCK) this.hatOff = this.headV.clone(); this.headV.set(h.x, h.y, h.z); }
  }
  /** Copies body poses onto the bones, parents first. */
  sync() {
    if (this.frozen) return;
    for (const l of this.limbs) {
      const t = l.body.translation(), r = l.body.rotation();
      l.bone.parent!.updateWorldMatrix(true, false);
      _m.compose(_p.set(t.x, t.y, t.z), _q.set(r.x, r.y, r.z, r.w), ONE).premultiply(_m2.copy(l.bone.parent!.matrixWorld).invert()).decompose(l.bone.position, l.bone.quaternion, _s);
      l.bone.updateMatrixWorld(true);
    }
  }
  hips(out: THREE.Vector3) { return this.top.getWorldPosition(out); }
  /** Eases the doll back to where the server says the player is. */
  steer(to: THREE.Vector3, dt: number) {
    const b = this.limbs[0]?.body; if (!b || this.frozen) return;
    const p = b.translation(), v = b.linvel(), k = Math.min(1, dt * 9);
    b.setLinvel({ x: v.x + ((to.x - p.x) * 5 - v.x) * k, y: v.y, z: v.z + ((to.z - p.z) * 5 - v.z) * k }, true); clampBody(b);
  }
  /** early = it lost its slot while still falling. The bodies go now, the pose finishes the fall as one stiff piece. */
  freeze(early = false) {
    if (this.frozen) return; this.sync(); const v = this.limbs[0]?.body.linvel(); if (early && v) this.tip = new Topple(this.root, this.joints, _v.set(v.x, v.y, v.z), this.push, this.phys.shape); this.drop();
  }
  /** After an early freeze: true while the pose still moves. */
  settle(dt: number) { if (this.tip && !this.tip.update(dt)) this.tip = null; return !!this.tip; }
  /** Stops simulating and keeps the last pose. */
  private drop() { this.frozen = true; this.head = null; for (const l of this.limbs) this.phys.world.removeRigidBody(l.body); this.limbs = []; }
  dispose() { this.freeze(); this.tip = null; this.root.removeFromParent(); }
}

/** Lets a frozen pose fall over and come to rest without a single body: nobody may stand or hang in the air dead. */
class Topple {
  private pts: { p: THREE.Vector3; r: number }[] = []; private pos: THREE.Vector3; private rot: THREE.Quaternion; private pivot = new THREE.Vector3(); private axis = new THREE.Vector3(1, 0, 0);
  private a = 0; private w = 0.6; private y = 0; private vy: number; private t = 0; private readonly max: number;
  constructor(private root: THREE.Object3D, joints: Joint[], v: THREE.Vector3, push: THREE.Vector3, private ground: WorldShape) {
    this.pos = root.position.clone(); this.rot = root.quaternion.clone(); this.vy = Math.min(0, v.y);
    const box = new THREE.Box3(); for (const j of joints) { const p = new THREE.Vector3(0, j.dy, 0).applyMatrix4(j.node.matrixWorld); this.pts.push({ p, r: j.r }); box.expandByPoint(p); }
    const size = box.getSize(_s), tall = size.y / Math.max(0.05, size.x, size.z); box.getCenter(this.pivot); this.pivot.y = box.min.y;
    _d.copy(v).setY(0); if (_d.lengthSq() < 0.04) _d.copy(push).setY(0); if (_d.lengthSq() < 0.01) { const a = Math.random() * 6.28; _d.set(Math.sin(a), 0, Math.cos(a)); }
    this.axis.crossVectors(UP, _d.normalize()).normalize(); this.max = tall > 0.75 ? 1.42 : 0;
  }
  update(dt: number): boolean {
    this.t += dt; if (this.a < this.max) { this.w += 7 * Math.sin(this.a + 0.35) * dt; this.a = Math.min(this.max, this.a + this.w * dt); }
    this.vy -= GRAVITY * dt; _q.setFromAxisAngle(this.axis, this.a); let low = Infinity;
    for (const s of this.pts) { _p.copy(s.p).sub(this.pivot).applyQuaternion(_q).add(this.pivot); low = Math.min(low, _p.y + this.y - s.r - heightAt(this.ground, _p.x, _p.z)); }
    const fall = Math.max(this.vy * dt, -MAX_LIN * dt); if (low + fall <= 0) { this.y -= low; this.vy = 0; } else this.y += fall;
    this.root.position.copy(this.pos).sub(this.pivot).applyQuaternion(_q).add(this.pivot).y += this.y; this.root.quaternion.multiplyQuaternions(_q, this.rot);
    return this.t < 3 && (this.a < this.max || this.vy !== 0);
  }
}

interface Limb { obj: THREE.Object3D; body: RAPIER.RigidBody | null; age: number; drip: number; owner?: Ragdoll }

export class RagdollSystem {
  readonly dolls = new Set<Ragdoll>();
  private limbs: Limb[] = [];
  readonly blood: Blood;
  /** Every root this system starts or stops showing (dolls, limbs, hats, adopted monsters), for the batch that draws them. */
  onAdd: ((root: THREE.Object3D) => void) | null = null;
  onGone: ((root: THREE.Object3D) => void) | null = null;
  constructor(private phys: Physics, private scene: THREE.Object3D) { this.blood = new Blood(scene, phys.shape); phys.onStep.push(this.step); }
  private step = () => {
    for (const d of this.dolls) d.step();
    for (const l of this.limbs) if (l.body && !clampBody(l.body, this.phys.shape)) { this.phys.world.removeRigidBody(l.body); l.body = null; l.age = 99; }
  };

  /** Ragdolls being simulated right now, never more than MAX_LIVE_DOLLS. */
  get live() { let n = 0; for (const d of this.dolls) if (!d.frozen) n++; return n; }
  /** Monster corpses lying still, never more than 12. */
  get corpses() { let n = 0; for (const d of this.dolls) if (d.frozen && !d.player) n++; return n; }

  /** A player: works on a clone, so the avatar can stand up again later. */
  spawn(src: THREE.Object3D, vel: THREE.Vector3, impulse: Vec3, severed: ReadonlySet<string> = NONE): Ragdoll {
    src.updateWorldMatrix(true, true); const root = SkeletonUtils.clone(src); root.visible = true; src.matrixWorld.decompose(root.position, root.quaternion, root.scale);
    this.scene.add(root); return this.start(root, playerJoints(root, severed), vel, impulse, true);
  }
  /** A dead monster: root itself becomes the ragdoll, one body per node that carries userData.capsule. */
  adopt(root: THREE.Object3D, vel: THREE.Vector3, impulse: Vec3): Ragdoll {
    this.own(root); return this.start(root, taggedJoints(root), vel, impulse, false);
  }
  /** One severed joint, with whatever hangs below it, as a single free body. */
  gib(root: THREE.Object3D, impulse: Vec3): void {
    this.own(root); root.updateMatrixWorld(true); root.matrixWorld.decompose(_p, _q, _s); const inv = _q.clone().invert(), at = _p.clone(), k = 0.55, up = 3 + Math.random() * 2;
    const body = this.body(at, _q, _v.set(impulse[0] * k + half(3), Math.max(up, impulse[1] * k + up), impulse[2] * k + half(3)), ANG_DAMP); let any = false;
    root.traverse(o => {
      const c = capsuleOf(o); if (!c) return; any = true; o.matrixWorld.decompose(_p, _q, _s); const rel = _q.premultiply(inv); _p.sub(at).applyQuaternion(inv).add(_d.set(0, c.dy, 0).applyQuaternion(rel));
      this.phys.world.createCollider(capsule(c).setTranslation(_p.x, _p.y, _p.z).setRotation(rel).setDensity(700).setRestitution(0.35).setFriction(0.8), body);
    });
    if (!any) this.phys.world.createCollider(RAPIER.ColliderDesc.ball(0.08).setDensity(700).setRestitution(0.35).setFriction(0.8).setCollisionGroups(G_RAGDOLL), body);
    this.throwLimb({ obj: root, body, age: 0, drip: 0 });
    this.blood.burst(at, _v.set(impulse[0] * 0.25, 2.6, impulse[2] * 0.25), 30);
  }
  /** The owner stands up again with the hat on, so the one on the ground goes soon after. */
  remove(d: Ragdoll) { if (!this.dolls.delete(d)) return; d.dispose(); this.onGone?.(d.root); for (const l of this.limbs) if (l.owner === d) l.age = Math.max(l.age, HAT_FADE); }

  private own(root: THREE.Object3D) { if (root.parent !== this.scene) { if (root.parent) this.scene.attach(root); else this.scene.add(root); } root.visible = true; }
  private start(root: THREE.Object3D, joints: Joint[], vel: THREE.Vector3, impulse: Vec3, player: boolean): Ragdoll {
    root.updateMatrixWorld(true); const free = this.room(player);
    const d = new Ragdoll(this.phys, root, joints, vel, _d.fromArray(impulse).clampLength(0, MAX_LIN).clone(), player); this.dolls.add(d); this.onAdd?.(root);
    if (!free) d.freeze(true); return d;
  }
  /** Frees one slot. The oldest monster gives way first; a player only gives way to another player. */
  private room(player: boolean): boolean {
    if (this.live < MAX_LIVE_DOLLS) return true;
    let out: Ragdoll | null = null; for (const d of this.dolls) if (!d.frozen && (!d.player || (player && !out))) { out = d; if (!d.player) break; }
    out?.freeze(true); return !!out;
  }

  /** Clones the limb's visible meshes into one free body. Call before the avatar hides the limb. */
  sever(bone: THREE.Object3D, stump: THREE.Object3D | undefined, impulse: Vec3) {
    bone.updateWorldMatrix(true, true);
    const k = 0.55, up = 3 + Math.random() * 2;
    if (!this.loose(bone, null, _v.set(impulse[0] * k + half(3), Math.max(up, impulse[1] * k + up), impulse[2] * k + half(3)), 700)) return;
    this.blood.burst((stump ?? bone).getWorldPosition(_p), _v.set(impulse[0] * 0.25, 2.6, impulse[2] * 0.25), 34);
  }
  private hat(d: Ragdoll, vel: THREE.Vector3) {
    const head = d.root.getObjectByName('head'); if (!head) return; head.updateWorldMatrix(true, true);
    const parts: THREE.Mesh[] = []; head.traverseVisible(o => { if ((o as THREE.Mesh).isMesh && HAT.test(o.name)) parts.push(o as THREE.Mesh); }); if (!parts.length) return;
    this.loose(head, parts, _v.copy(vel).multiplyScalar(0.7).add(_p.set(half(1), 1.6 + Math.random(), half(1))), 160, d); for (const m of parts) m.visible = false;
  }
  /** Copies meshes (all visible ones below the bone, or the given parts) into one free body. */
  private loose(bone: THREE.Object3D, parts: THREE.Mesh[] | null, vel: THREE.Vector3, density: number, owner?: Ragdoll): boolean {
    const o = new THREE.Group(); bone.matrixWorld.decompose(o.position, o.quaternion, _s);
    const inv = _m2.copy(bone.matrixWorld).invert().clone(), box = new THREE.Box3();
    const take = (c: THREE.Object3D) => {
      const mesh = c as THREE.Mesh; if (!mesh.isMesh) return;
      const m = new THREE.Mesh(mesh.geometry, mesh.material); _m.multiplyMatrices(inv, mesh.matrixWorld).decompose(m.position, m.quaternion, m.scale); m.castShadow = true;
      m.updateMatrix(); if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox(); box.union(mesh.geometry.boundingBox!.clone().applyMatrix4(m.matrix)); o.add(m);
    };
    if (parts) parts.forEach(take); else bone.traverseVisible(take);
    if (box.isEmpty()) return false;
    const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3()), r = Math.max(0.045, Math.min(sz.x, sz.z) * 0.42);
    const body = this.body(o.position, o.quaternion, vel, owner ? 1.5 : ANG_DAMP);
    // A hat is wide and flat, a limb is long: a box suits the first, a capsule the second.
    const shape = owner ? RAPIER.ColliderDesc.cuboid(sz.x * 0.45, sz.y * 0.45, sz.z * 0.45) : RAPIER.ColliderDesc.capsule(Math.max(0.02, sz.y / 2 - r), r);
    this.phys.world.createCollider(shape.setTranslation(c.x, c.y, c.z).setDensity(density).setRestitution(0.35).setFriction(0.8).setCollisionGroups(G_RAGDOLL), body);
    this.scene.add(o); this.throwLimb({ obj: o, body, age: 0, drip: owner ? -99 : 0, owner }); return true;
  }
  private body(at: THREE.Vector3, turn: THREE.Quaternion, vel: THREE.Vector3, damp: number) {
    return this.phys.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(at.x, at.y, at.z).setRotation(turn).setLinvel(vel.x, vel.y, vel.z)
      .setAngvel({ x: half(12), y: half(12), z: half(12) }).setLinearDamping(LIN_DAMP).setAngularDamping(damp).setCcdEnabled(true));
  }
  private throwLimb(l: Limb) { clampBody(l.body!); this.limbs.push(l); this.onAdd?.(l.obj); if (this.limbs.length > MAX_LIMBS) this.dropLimb(0); }
  private dropLimb(i: number) { const l = this.limbs.splice(i, 1)[0]; if (l.body) this.phys.world.removeRigidBody(l.body); l.obj.removeFromParent(); this.onGone?.(l.obj); }

  update(dt: number) {
    let still = 0;
    for (const d of this.dolls) {
      d.age += dt; if (d.hatOff && !d.hatDone) { d.hatDone = true; d.sync(); this.hat(d, d.hatOff); }
      if (d.frozen) d.settle(dt); else if (d.age > FREEZE_SEC) d.freeze(); else d.sync();
      if (d.frozen && !d.player) still++;
    }
    if (still > MAX_CORPSES) for (const d of this.dolls) if (d.frozen && !d.player) { this.remove(d); if (--still <= MAX_CORPSES) break; } // oldest first
    for (let i = this.limbs.length - 1; i >= 0; i--) {
      const l = this.limbs[i]; l.age += dt;
      if (l.body) {
        const t = l.body.translation(), r = l.body.rotation(); l.obj.position.set(t.x, t.y, t.z); l.obj.quaternion.set(r.x, r.y, r.z, r.w);
        if (l.age < 1.6 && (l.drip += dt) > 0.05) { l.drip = 0; this.blood.burst(l.obj.position, _v.set(0, 0.4, 0), 2); }
        if (l.age > FREEZE_SEC) { this.phys.world.removeRigidBody(l.body); l.body = null; }
      }
      if (l.age > 30) this.dropLimb(i);
    }
    this.blood.update(dt);
  }
  dispose() {
    for (const d of [...this.dolls]) this.remove(d); while (this.limbs.length) this.dropLimb(0); this.blood.dispose();
    const i = this.phys.onStep.indexOf(this.step); if (i >= 0) this.phys.onStep.splice(i, 1);
  }
}

/** Fixed pools: 320 droplets, 160 decals, at most two draw calls and none while nothing bleeds. */
class Blood {
  private static N = 320; private static D = 160;
  private drops: THREE.InstancedMesh; private decals: THREE.InstancedMesh;
  private st = Array.from({ length: Blood.N }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), s: 0, stain: false }));
  private next = 0; private nextDecal = 0;
  constructor(scene: THREE.Object3D, private ground: WorldShape) {
    this.drops = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.028, 0), new THREE.MeshLambertMaterial({ color: 0x8a0a12 }), Blood.N);
    const g = new THREE.CircleGeometry(1, 9); g.rotateX(-Math.PI / 2);
    this.decals = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ color: 0x4c0408, transparent: true, opacity: 0.88, polygonOffset: true, polygonOffsetFactor: -3, depthWrite: false }), Blood.D);
    // Empty pools stay in the scene: they cost no draw call, and their shaders are ready before the first shot.
    for (const m of [this.drops, this.decals]) { m.frustumCulled = false; m.count = 0; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m); }
    this.decals.receiveShadow = true;
  }
  burst(at: THREE.Vector3, v: THREE.Vector3, n: number) {
    for (let i = 0; i < n; i++) {
      const d = this.st[this.next = (this.next + 1) % Blood.N];
      d.p.copy(at); d.v.set(v.x + half(3.2), v.y + Math.random() * 1.6, v.z + half(3.2)); d.s = 0.5 + Math.random(); d.stain = i % 2 === 0;
    }
  }
  update(dt: number) {
    let n = 0; const g = this.ground;
    for (const d of this.st) {
      if (d.s <= 0) continue;
      d.v.y -= 12 * dt; d.p.addScaledVector(d.v, dt);
      const h = heightAt(g, d.p.x, d.p.z);
      if (d.p.y < h) {
        if (d.stain) {
          const e = 0.3, r = 0.05 + d.s * 0.07; _s.set(h - heightAt(g, d.p.x + e, d.p.z), e, h - heightAt(g, d.p.x, d.p.z + e)).normalize(); _q.setFromUnitVectors(UP, _s);
          this.decals.setMatrixAt(this.nextDecal, _m.compose(_p.set(d.p.x, h + 0.012, d.p.z), _q, _s.set(r, 1, r * (0.6 + Math.random() * 0.4))));
          this.decals.count = Math.max(this.decals.count, this.nextDecal + 1); this.nextDecal = (this.nextDecal + 1) % Blood.D; this.decals.instanceMatrix.needsUpdate = true;
        }
        d.s = 0; continue;
      }
      this.drops.setMatrixAt(n++, _m.compose(d.p, _q.identity(), _s.setScalar(d.s)));
    }
    this.drops.count = n; if (n) this.drops.instanceMatrix.needsUpdate = true;
  }
  dispose() { for (const m of [this.drops, this.decals]) { m.removeFromParent(); m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose(); } }
}
