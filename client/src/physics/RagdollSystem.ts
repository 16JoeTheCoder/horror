// Articulated ragdolls, flying limbs and pooled blood. All cosmetic, client only.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Vec3 } from '../../../shared/protocol';
import { heightAt, type WorldShape } from '../world/terrain';
import { G_RAGDOLL, RAPIER, type Physics } from './World';

const MAX_LIN = 14, MAX_ANG = 12, LIN_DAMP = 0.15, ANG_DAMP = 0.45, FREEZE_SEC = 6, MAX_DOLLS = 20, MAX_LIMBS = 32;
/** A knock this hard (m/s in one step) takes the hat off. Skins name hat meshes `<skin>_hat_head`. */
const HAT_KNOCK = 2.6, HAT = /_hat_/, HAT_FADE = 26;
/** loose = extra spin at the start, so arms and feet flail. */
interface Part { bone: string; parent?: string; half: number; r: number; dy: number; knee?: boolean; loose?: number }
// Capsules along local Y. Every bone hangs down from its joint except the torso and head.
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
const ONE = new THREE.Vector3(1, 1, 1);
const _v = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4();

const finite = (v: { x: number; y: number; z: number }) => Number.isFinite(v.x + v.y + v.z);
/** Holds a body to the speed limits and above the terrain. False = the solver blew it up and it must go. */
function clampBody(b: RAPIER.RigidBody, ground?: WorldShape): boolean {
  const t = b.translation(), v = b.linvel(); if (!finite(t) || !finite(v) || !finite(b.angvel())) return false;
  if (ground) { const g = heightAt(ground, t.x, t.z) + 0.03; if (t.y < g) { b.setTranslation({ x: t.x, y: g, z: t.z }, true); if (v.y < 0) { v.y = 0; b.setLinvel(v, true); } } }
  const l = Math.hypot(v.x, v.y, v.z); if (l > MAX_LIN) b.setLinvel({ x: v.x * MAX_LIN / l, y: v.y * MAX_LIN / l, z: v.z * MAX_LIN / l }, true);
  const w = b.angvel(), a = Math.hypot(w.x, w.y, w.z); if (a > MAX_ANG) b.setAngvel({ x: w.x * MAX_ANG / a, y: w.y * MAX_ANG / a, z: w.z * MAX_ANG / a }, true);
  return true;
}

export class Ragdoll {
  age = 0; frozen = false;
  private limbs: { bone: THREE.Object3D; body: RAPIER.RigidBody }[] = [];
  readonly root: THREE.Object3D;
  /** Set when a knock was hard enough; RagdollSystem then throws the hat. */
  hatOff: THREE.Vector3 | null = null; hatDone = false;
  private headV = new THREE.Vector3(); private head: RAPIER.RigidBody | null = null;
  constructor(private phys: Physics, scene: THREE.Object3D, src: THREE.Object3D, vel: THREE.Vector3, impulse: THREE.Vector3, severed: ReadonlySet<string>) {
    src.updateWorldMatrix(true, true);
    this.root = SkeletonUtils.clone(src); this.root.visible = true; src.matrixWorld.decompose(this.root.position, this.root.quaternion, this.root.scale);
    scene.add(this.root); this.root.updateMatrixWorld(true);
    const bodies = new Map<string, RAPIER.RigidBody>(), v = vel.clone().add(impulse).clampLength(0, MAX_LIN);
    for (const p of PARTS) {
      const bone = this.root.getObjectByName(p.bone); if (!bone) continue;
      // A severed limb and everything below it is not simulated.
      if (severed.has(p.bone) || (p.parent && !bodies.has(p.parent))) continue;
      bone.matrixWorld.decompose(_p, _q, _s);
      const spin = () => (Math.random() - 0.5) * 7 * (p.loose ?? 1);
      const b = phys.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(_p.x, _p.y, _p.z).setRotation(_q)
        .setLinvel(v.x * (0.85 + Math.random() * 0.3), v.y * (0.85 + Math.random() * 0.3), v.z * (0.85 + Math.random() * 0.3)).setAngvel({ x: spin(), y: spin(), z: spin() })
        .setLinearDamping(LIN_DAMP).setAngularDamping(ANG_DAMP).setCcdEnabled(!/^(hand|foot)/.test(p.bone)));
      phys.world.createCollider(RAPIER.ColliderDesc.capsule(p.half, p.r).setTranslation(0, p.dy, 0).setDensity(p.parent ? 700 : 1100).setFriction(0.9).setRestitution(0.15).setCollisionGroups(G_RAGDOLL), b);
      if (p.parent) {
        const par = bodies.get(p.parent)!, pb = this.root.getObjectByName(p.parent)!;
        const a = _p.clone().applyMatrix4(_m.copy(pb.matrixWorld).invert());
        const j = p.knee ? RAPIER.JointData.revolute(a, { x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }) : RAPIER.JointData.spherical(a, { x: 0, y: 0, z: 0 });
        if (p.knee) { j.limitsEnabled = true; j.limits = [-0.05, 2.3]; }
        phys.world.createImpulseJoint(j, par, b, true).setContactsEnabled(false);
      }
      bodies.set(p.bone, b); this.limbs.push({ bone, body: b }); clampBody(b);
      if (p.bone === 'head') { this.head = b; const h = b.linvel(); this.headV.set(h.x, h.y, h.z); }
    }
    if (impulse.length() > 5) this.hatOff = v.clone();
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
  hips(out: THREE.Vector3) { return this.root.getObjectByName('hips')!.getWorldPosition(out); }
  /** Eases the doll back to where the server says the player is. */
  steer(to: THREE.Vector3, dt: number) {
    const b = this.limbs[0]?.body; if (!b || this.frozen) return;
    const p = b.translation(), v = b.linvel(), k = Math.min(1, dt * 9);
    b.setLinvel({ x: v.x + ((to.x - p.x) * 5 - v.x) * k, y: v.y, z: v.z + ((to.z - p.z) * 5 - v.z) * k }, true); clampBody(b);
  }
  freeze() { if (this.frozen) return; this.sync(); this.drop(); }
  /** Stops simulating and keeps the last pose. */
  private drop() { this.frozen = true; this.head = null; for (const l of this.limbs) this.phys.world.removeRigidBody(l.body); this.limbs = []; }
  dispose() { this.freeze(); this.root.removeFromParent(); }
}

export class RagdollSystem {
  readonly dolls = new Set<Ragdoll>();
  private limbs: { obj: THREE.Object3D; body: RAPIER.RigidBody | null; age: number; drip: number; owner?: Ragdoll }[] = [];
  readonly blood: Blood;
  constructor(private phys: Physics, private scene: THREE.Object3D) {
    this.blood = new Blood(scene, phys.shape);
    phys.onStep.push(() => { for (const d of this.dolls) d.step(); for (const l of this.limbs) if (l.body && !clampBody(l.body, this.phys.shape)) { this.phys.world.removeRigidBody(l.body); l.body = null; l.age = 99; } });
  }

  spawn(src: THREE.Object3D, vel: THREE.Vector3, impulse: Vec3, severed: ReadonlySet<string>): Ragdoll {
    if (this.dolls.size >= MAX_DOLLS) this.remove(this.dolls.values().next().value!);
    const d = new Ragdoll(this.phys, this.scene, src, vel, new THREE.Vector3(...impulse).clampLength(0, MAX_LIN), severed); this.dolls.add(d); return d;
  }
  /** The owner stands up again with the hat on, so the one on the ground goes soon after. */
  remove(d: Ragdoll) { d.dispose(); this.dolls.delete(d); for (const l of this.limbs) if (l.owner === d) l.age = Math.max(l.age, HAT_FADE); }

  /** Clones the limb's visible meshes into one free body. Call before the avatar hides the limb. */
  sever(bone: THREE.Object3D, stump: THREE.Object3D | undefined, impulse: Vec3) {
    bone.updateWorldMatrix(true, true);
    const k = 0.55, up = 3 + Math.random() * 2, j = () => (Math.random() - 0.5) * 3;
    if (!this.loose(bone, null, _v.set(impulse[0] * k + j(), Math.max(up, impulse[1] * k + up), impulse[2] * k + j()), 700)) return;
    this.blood.burst((stump ?? bone).getWorldPosition(_p), new THREE.Vector3(impulse[0] * 0.25, 2.6, impulse[2] * 0.25), 34);
  }
  private hat(d: Ragdoll, vel: THREE.Vector3) {
    const head = d.root.getObjectByName('head'); if (!head) return; head.updateWorldMatrix(true, true);
    const parts: THREE.Mesh[] = []; head.traverseVisible(o => { if ((o as THREE.Mesh).isMesh && HAT.test(o.name)) parts.push(o as THREE.Mesh); }); if (!parts.length) return;
    this.loose(head, parts, _v.copy(vel).multiplyScalar(0.7).add(_p.set(Math.random() - 0.5, 1.6 + Math.random(), Math.random() - 0.5)), 160, d); for (const m of parts) m.visible = false;
  }
  /** Copies meshes (all visible ones below the bone, or the given parts) into one free body. */
  private loose(bone: THREE.Object3D, parts: THREE.Mesh[] | null, vel: THREE.Vector3, density: number, owner?: Ragdoll): boolean {
    const o = new THREE.Group(); bone.matrixWorld.decompose(o.position, o.quaternion, _s);
    const inv = _m2.copy(bone.matrixWorld).invert().clone(), box = new THREE.Box3();
    const take = (c: THREE.Object3D) => {
      const mesh = c as THREE.Mesh; if (!mesh.isMesh) return;
      const m = new THREE.Mesh(mesh.geometry, mesh.material); _m.multiplyMatrices(inv, mesh.matrixWorld).decompose(m.position, m.quaternion, m.scale); m.castShadow = true;
      m.updateMatrix(); mesh.geometry.computeBoundingBox(); box.union(mesh.geometry.boundingBox!.clone().applyMatrix4(m.matrix)); o.add(m);
    };
    if (parts) parts.forEach(take); else bone.traverseVisible(take);
    if (box.isEmpty()) return false;
    const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3()), r = Math.max(0.045, Math.min(sz.x, sz.z) * 0.42), j = () => (Math.random() - 0.5) * 12;
    const body = this.phys.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(o.position.x, o.position.y, o.position.z).setRotation(o.quaternion)
      .setLinvel(vel.x, vel.y, vel.z).setAngvel({ x: j(), y: j(), z: j() }).setLinearDamping(LIN_DAMP).setAngularDamping(owner ? 1.5 : ANG_DAMP).setCcdEnabled(true));
    // A hat is wide and flat, a limb is long: a box suits the first, a capsule the second.
    const shape = owner ? RAPIER.ColliderDesc.cuboid(sz.x * 0.45, sz.y * 0.45, sz.z * 0.45) : RAPIER.ColliderDesc.capsule(Math.max(0.02, sz.y / 2 - r), r);
    this.phys.world.createCollider(shape.setTranslation(c.x, c.y, c.z).setDensity(density).setRestitution(0.35).setFriction(0.8).setCollisionGroups(G_RAGDOLL), body);
    clampBody(body); this.scene.add(o); this.limbs.push({ obj: o, body, age: 0, drip: owner ? -99 : 0, owner });
    if (this.limbs.length > MAX_LIMBS) this.dropLimb(0);
    return true;
  }
  private dropLimb(i: number) { const l = this.limbs.splice(i, 1)[0]; if (l.body) this.phys.world.removeRigidBody(l.body); l.obj.removeFromParent(); }

  update(dt: number) {
    for (const d of this.dolls) { d.age += dt; if (d.hatOff && !d.hatDone) { d.hatDone = true; d.sync(); this.hat(d, d.hatOff); } if (d.age > FREEZE_SEC) d.freeze(); else d.sync(); }
    for (let i = this.limbs.length - 1; i >= 0; i--) {
      const l = this.limbs[i]; l.age += dt;
      if (l.body) {
        const t = l.body.translation(), r = l.body.rotation(); l.obj.position.set(t.x, t.y, t.z); l.obj.quaternion.set(r.x, r.y, r.z, r.w);
        if (l.age < 1.6 && (l.drip += dt) > 0.05) { l.drip = 0; this.blood.burst(l.obj.position, new THREE.Vector3(0, 0.4, 0), 2); }
        if (l.age > FREEZE_SEC) { this.phys.world.removeRigidBody(l.body); l.body = null; }
      }
      if (l.age > 30) this.dropLimb(i);
    }
    this.blood.update(dt);
  }
  dispose() { for (const d of [...this.dolls]) this.remove(d); while (this.limbs.length) this.dropLimb(0); this.blood.dispose(); }
}

/** Fixed pools: 320 droplets, 160 decals, two draw calls. */
class Blood {
  private static N = 320; private static D = 160;
  private drops: THREE.InstancedMesh; private decals: THREE.InstancedMesh;
  private st = Array.from({ length: Blood.N }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), s: 0 }));
  private next = 0; private nextDecal = 0;
  constructor(scene: THREE.Object3D, private ground: WorldShape) {
    this.drops = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.028, 0), new THREE.MeshLambertMaterial({ color: 0x8a0a12 }), Blood.N);
    const g = new THREE.CircleGeometry(1, 9); g.rotateX(-Math.PI / 2);
    this.decals = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ color: 0x4c0408, transparent: true, opacity: 0.88, polygonOffset: true, polygonOffsetFactor: -3, depthWrite: false }), Blood.D);
    for (const m of [this.drops, this.decals]) { m.frustumCulled = false; _m.makeScale(0, 0, 0); for (let i = 0; i < m.count; i++) m.setMatrixAt(i, _m); scene.add(m); }
    this.decals.receiveShadow = true;
  }
  burst(at: THREE.Vector3, v: THREE.Vector3, n: number) {
    for (let i = 0; i < n; i++) {
      const d = this.st[this.next = (this.next + 1) % Blood.N], j = () => (Math.random() - 0.5) * 3.2;
      d.p.copy(at); d.v.copy(v).add(_p.set(j(), Math.random() * 1.6, j())); d.s = 0.5 + Math.random();
    }
  }
  update(dt: number) {
    let dirty = false;
    this.st.forEach((d, i) => {
      if (d.s <= 0) return; dirty = true;
      d.v.y -= 12 * dt; d.p.addScaledVector(d.v, dt);
      const h = heightAt(this.ground, d.p.x, d.p.z);
      if (d.p.y < h) {
        const e = 0.3, n = _s.set(h - heightAt(this.ground, d.p.x + e, d.p.z), e, h - heightAt(this.ground, d.p.x, d.p.z + e)).normalize(), r = 0.05 + d.s * 0.07;
        if (i % 2 === 0) { this.decals.setMatrixAt(this.nextDecal = (this.nextDecal + 1) % Blood.D, _m.compose(_p.set(d.p.x, h + 0.012, d.p.z), _q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n), new THREE.Vector3(r, 1, r * (0.6 + Math.random() * 0.4)))); this.decals.instanceMatrix.needsUpdate = true; }
        d.s = 0;
      }
      this.drops.setMatrixAt(i, _m.compose(d.p, _q.identity(), _s.setScalar(d.s)));
    });
    if (dirty) this.drops.instanceMatrix.needsUpdate = true;
  }
  dispose() { for (const m of [this.drops, this.decals]) { m.removeFromParent(); m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose(); } }
}
