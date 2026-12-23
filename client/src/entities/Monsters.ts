// The five hosts. Each one is a tree of plain joints; all their parts, corpses and gibs are instances of one
// RigidBatch that shares its material with the squad, so any number of them costs one call per pass.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import design from '../../../shared/game_design.json';
import type { MonsterPose } from '../net/MonsterPose';
import { HOSTS, MonsterAnim, type HostKind } from './MonsterAnim';
import { paintOf } from './partMaterial';
import { RigidBatch } from './RigidBatch';

export interface Capsule { half: number; r: number; dy: number }
interface Joint { name: string; parent: number; rest: THREE.Vector3; geometry: THREE.BufferGeometry; capsule?: Capsule; knee: boolean }
interface Rig { joints: Joint[]; index: Record<string, number>; rest: THREE.Vector3[]; limbs: string[] }

/** half, r, dy along the joint's own Y, for RagdollSystem. Joints that are missing here ride on their parent's body. */
const BODY: Record<HostKind, Record<string, [number, number, number]>> = {
  shrieker: { hips: [0.05, 0.12, 0.03], spine_02: [0.12, 0.13, 0.18], head: [0.06, 0.09, 0.17], upperArm: [0.16, 0.042, -0.21], forearm: [0.30, 0.035, -0.40], thigh: [0.18, 0.062, -0.25], shin: [0.26, 0.042, -0.33] },
  lurker: { hips: [0.03, 0.11, 0.03], spine_02: [0.14, 0.15, 0.24], head: [0.11, 0.10, 0.25], upperArm: [0.18, 0.042, -0.23], forearm: [0.19, 0.036, -0.24], hand: [0.18, 0.045, -0.24], thigh: [0.14, 0.062, -0.21], shin: [0.15, 0.048, -0.24] },
  mimic: { hips: [0.03, 0.14, 0.0], spine_02: [0.08, 0.17, 0.20], head: [0.05, 0.10, 0.18], upperArm: [0.11, 0.062, -0.17], forearm: [0.14, 0.052, -0.20], hand: [0.09, 0.036, -0.14], thigh: [0.14, 0.074, -0.22], shin: [0.17, 0.062, -0.24] },
  crawler: { hips: [0.02, 0.088, 0.0], spine_02: [0.02, 0.092, 0.0], head: [0.01, 0.062, 0.02], upperArm: [0.10, 0.032, -0.14], forearm: [0.15, 0.022, -0.19], thigh: [0.11, 0.036, -0.15], shin: [0.14, 0.024, -0.18] },
  brute: { hips: [0.04, 0.27, -0.02], spine_02: [0.20, 0.42, 0.48], head: [0.05, 0.13, 0.12], upperArm: [0.20, 0.17, -0.34], forearm: [0.30, 0.20, -0.53], thigh: [0.12, 0.18, -0.24], shin: [0.16, 0.15, -0.30] },
};
/** Eyes in head space, for the Wrong Camera. */
const EYE: Record<HostKind, [number, number]> = { shrieker: [0.18, 0.16], lurker: [0.31, 0.15], mimic: [0.20, 0.14], crawler: [0.05, 0.16], brute: [0.15, 0.28] };
/** JSON limb name to joint. Joint names pass through. */
const LIMB: Record<string, string> = { arm_l: 'upperArm_l', arm_r: 'upperArm_r', leg_l: 'thigh_l', leg_r: 'thigh_r' };
const jointOf = (limb: string) => LIMB[limb] ?? limb;

export class MonsterAssets {
  private constructor(readonly rigs: Record<HostKind, Rig>) {}
  static async load(): Promise<MonsterAssets> {
    const l = new GLTFLoader(), scenes = await Promise.all(HOSTS.map(k => l.loadAsync(`/assets/monsters/${k}.glb`)));
    return new MonsterAssets(Object.fromEntries(HOSTS.map((k, i) => [k, rig(k, scenes[i].scene)])) as Record<HostKind, Rig>);
  }
  dispose() { for (const r of Object.values(this.rigs)) for (const j of r.joints) j.geometry.dispose(); }
}

/** GLB groups become joints. All meshes of one joint merge into one geometry whose colours and finish sit in `aPaint`. */
function rig(kind: HostKind, scene: THREE.Object3D): Rig {
  scene.updateMatrixWorld(true); const joints: Joint[] = [], index: Record<string, number> = {}, color = new THREE.Color();
  const visit = (o: THREE.Object3D, parent: number) => {
    const at = joints.length, pos: number[] = [], nor: number[] = [], paint: number[] = [], idx: number[] = [], inv = o.matrixWorld.clone().invert(), v = new THREE.Vector3(), m = new THREE.Matrix4(), n3 = new THREE.Matrix3(), side = o.name.replace(/_[lr]$/, ''), body = BODY[kind][side];
    const take = (c: THREE.Object3D) => {
      const mesh = c as THREE.Mesh; if (mesh.isMesh) {
        const g = mesh.geometry, p = g.attributes.position, n = g.attributes.normal, base = pos.length / 3, finish = paintOf(mesh.material as THREE.Material, mesh.name, color); m.multiplyMatrices(inv, mesh.matrixWorld); n3.getNormalMatrix(m);
        for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m); pos.push(v.x, v.y, v.z); v.fromBufferAttribute(n, i).applyMatrix3(n3).normalize(); nor.push(v.x, v.y, v.z); paint.push(color.r, color.g, color.b, finish); }
        if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(base + g.index.getX(i)); else for (let i = 0; i < p.count; i++) idx.push(base + i);
        g.dispose(); (mesh.material as THREE.Material).dispose();
      }
      for (const k of c.children) if ((k as THREE.Mesh).isMesh) take(k);
    };
    take(o); const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geometry.setAttribute('aPaint', new THREE.Float32BufferAttribute(paint, 4)); geometry.setIndex(idx);
    index[o.name] = at; joints.push({ name: o.name, parent, rest: o.position.clone(), geometry, capsule: body && { half: body[0], r: body[1], dy: body[2] }, knee: side === 'shin' && kind !== 'crawler' });
    for (const c of o.children) if (!(c as THREE.Mesh).isMesh) visit(c, at);
  };
  const hips = scene.getObjectByName('hips'); if (!hips) throw new Error(`${kind}.glb has no hips`); visit(hips, -1);
  return { joints, index, rest: joints.map(j => j.rest), limbs: design.enemies[kind].limbs };
}

interface Unit { id: number; kind: HostKind; rig: Rig; holder: THREE.Group; joints: THREE.Object3D[]; parts: number[]; anim: MonsterAnim; lost: number; late: number; seen: number; gone: number }
const _c = new THREE.Color(), _eye = new THREE.Vector3(), _sway = new THREE.Vector3(), _q = new THREE.Quaternion(), GRACE = 0.25;
const _held = {} as { kind: HostKind; root: THREE.Object3D; jaw: THREE.Object3D };
const isHost = (k: string): k is HostKind => k in BODY;

export class MonsterView {
  readonly batch = new RigidBatch(640, 24000);
  private units = new Map<number, Unit>();
  /** Bodies and limbs that belong to the ragdolls now, and the instances they still show. */
  private loose = new Map<THREE.Object3D, number[]>();
  /** Detached ids, until the server stops sending them. */
  private taken = new Map<number, number>();
  private frame = 0;
  /** Where the player's own camera was. Frozen while the picture comes out of a monster (`eye`), or the lurker would stare at itself. */
  private self = new THREE.Vector3(); private known = false; private borrowed = -9;
  /** The monster whose eyes are borrowed. It may face away from the victim, so it is left out of its own picture. */
  private host = 0;

  static load(): Promise<MonsterAssets> { return MonsterAssets.load(); }
  constructor(private scene: THREE.Object3D, private assets: MonsterAssets) {
    this.batch.name = 'monsters'; this.batch.shadowRange = 26; scene.add(this.batch);
    // Uploaded now, not when the first host walks out of the trees.
    for (const k of HOSTS) for (const j of assets.rigs[k].joints) this.batch.geometryId(j.geometry);
  }

  sync(poses: readonly MonsterPose[], dt: number) {
    this.frame++; if (this.batch.viewed && this.frame - this.borrowed > 1) { this.self.copy(this.batch.viewer); this.known = true; this.unhide(); }
    for (let i = 0; i < poses.length; i++) {
      const m = poses[i]; if (this.taken.has(m.id)) { this.taken.set(m.id, this.frame); continue; }
      if (!isHost(m.kind) || (m.kind === 'mimic' && m.phase === 1)) continue;
      let u = this.units.get(m.id); if (u && u.kind !== m.kind) { this.remove(u); u = undefined; }
      if (!u) this.units.set(m.id, u = this.spawn(m.id, m.kind)); u.seen = this.frame; u.gone = 0;
      this.dropLate(u, m.limbs, dt);
      u.holder.position.set(m.x, m.y, m.z); u.holder.rotation.y = m.yaw;
      const seen = this.known; if (seen) { _eye.copy(this.self).sub(u.holder.position).applyQuaternion(_q.copy(u.holder.quaternion).invert()); }
      u.anim.update(m, dt, !this.isLost(u, 'thigh_l'), !this.isLost(u, 'thigh_r'), seen ? _eye : null);
    }
    // A host that left the list stays a moment, in case its death arrives after it.
    for (const u of this.units.values()) if (u.seen !== this.frame && (u.gone += dt) > GRACE) this.remove(u);
    for (const [id, f] of this.taken) if (this.frame - f > 60) this.taken.delete(id);
    this.batch.dirty = true;
  }

  /** The head, or the chest once the head is off. */
  anchor(id: number): THREE.Object3D | null { const u = this.units.get(id); return u ? u.joints[u.rig.index[this.isLost(u, 'head') ? 'spine_02' : 'head']] : null; }
  /** The Wrong Camera's view: at the victim (feet; without it, where the player's own camera last was), nearly level, with a tenth of the head's sway. */
  eye(id: number, pos: THREE.Vector3, dir: THREE.Vector3, victim?: THREE.Vector3): boolean {
    const u = this.units.get(id), h = this.anchor(id); if (!u || !h) return false; const [y, z] = EYE[u.kind]; this.borrowed = this.frame;
    if (this.host !== id) { this.unhide(); this.host = id; for (const p of u.parts) if (p >= 0) this.batch.show(p, false); }
    h.updateWorldMatrix(true, false); _sway.set(0, 0, 1).applyQuaternion(h.getWorldQuaternion(_q)); pos.set(0, y, 0).applyMatrix4(h.matrixWorld);
    if (victim) dir.copy(victim).sub(pos).setY(victim.y + 1.2 - pos.y); else if (this.known) dir.copy(this.self).sub(pos).setY(this.self.y - 0.4 - pos.y); else dir.set(0, 0, 1).applyQuaternion(u.holder.quaternion);
    const flat = Math.max(0.3, Math.hypot(dir.x, dir.z)); dir.y = THREE.MathUtils.clamp(dir.y, -0.45 * flat, 0.35 * flat); dir.normalize();
    dir.addScaledVector(_sway.addScaledVector(dir, -_sway.dot(dir)), 0.1).normalize(); pos.addScaledVector(dir, z); return true;
  }
  /** For Grab.ts: the body that holds somebody. `jaw` is the joint they hang from. The object is reused by the next call. */
  holder(id: number): { kind: HostKind; root: THREE.Object3D; jaw: THREE.Object3D } | null { const u = this.units.get(id); if (!u) return null; _held.kind = u.kind; _held.root = u.holder; _held.jaw = u.joints[u.rig.index.head]; return _held; }
  /** Arms round a victim, for the next frame only: whoever wants more asks again. */
  hold(id: number, drag: boolean) { const u = this.units.get(id); if (u) { u.anim.hold = drag ? 2 : 1; u.anim.held = 2; } }
  /** Beyond the contract: a scream, for the `shriek` event. Head back, jaw to the sternum. */
  cry(id: number, seconds = 1.6) { const u = this.units.get(id); if (u) u.anim.cry = seconds; }

  private unhide() { const u = this.units.get(this.host); this.host = 0; if (u) for (const p of u.parts) if (p >= 0) this.batch.show(p, true); }

  detach(id: number): THREE.Object3D | null {
    if (id === this.host) this.unhide(); const u = this.units.get(id); if (!u) return null;
    const hips = u.joints[0]; this.scene.attach(hips); this.loose.set(hips, u.parts.filter(p => p >= 0));
    u.holder.removeFromParent(); this.units.delete(id); this.taken.set(id, this.frame); hips.updateMatrixWorld(true); this.batch.dirty = true; return hips;
  }

  sever(id: number, limb: string): THREE.Object3D | null {
    if (id === this.host) this.unhide(); const u = this.units.get(id); if (!u) return null; const name = jointOf(limb), at = u.rig.index[name]; if (at === undefined || at === 0 || this.isLost(u, name)) return null;
    const node = u.joints[at], parts = this.cut(u, at); this.scene.attach(node); this.loose.set(node, parts);
    // One body for the whole limb: nearly straight, with a capsule that reaches from the cut to the far end.
    let far = 0; node.traverse(o => { if (o !== node) { o.quaternion.identity(); far -= o.position.y; } const c = o.userData.capsule as Capsule | undefined; if (c && o !== node) node.userData.reach = far - c.dy + c.half + c.r; });
    const reach = node.userData.reach as number | undefined; delete node.userData.reach;
    if (reach) { const r = (node.userData.capsule as Capsule).r; node.userData.capsule = { half: Math.max(0.02, reach / 2 - r), r, dy: -reach / 2 }; }
    node.updateMatrixWorld(true); this.batch.dirty = true; return node;
  }

  release(root: THREE.Object3D) { const parts = this.loose.get(root); if (!parts) return; for (const p of parts) this.batch.drop(p); this.loose.delete(root); root.removeFromParent(); this.batch.dirty = true; }
  clear() { for (const u of [...this.units.values()]) this.remove(u); for (const r of [...this.loose.keys()]) this.release(r); this.taken.clear(); }
  /** Frees the GPU side of this view. The assets stay usable for the next one. */
  dispose() { this.clear(); this.batch.dispose(); }

  private spawn(id: number, kind: HostKind): Unit {
    const r = this.assets.rigs[kind], holder = new THREE.Group(), shade = 0.86 + 0.28 * ((id * 0.618) % 1), warm = 0.05 * (((id * 0.377) % 1) - 0.5); _c.setRGB(shade * (1 + warm), shade, shade * (1 - warm));
    const joints = r.joints.map(j => { const o = new THREE.Object3D(); o.name = j.name; o.position.copy(j.rest); if (j.capsule) o.userData.capsule = { ...j.capsule }; if (j.knee) o.userData.knee = true; return o; });
    r.joints.forEach((j, i) => (j.parent < 0 ? holder : joints[j.parent]).add(joints[i]));
    const parts = r.joints.map((j, i) => j.geometry.index!.count ? this.batch.attachNode(joints[i], this.batch.geometryId(j.geometry), _c, 0) : -1);
    this.scene.add(holder); return { id, kind, rig: r, holder, joints, parts, anim: new MonsterAnim(kind, id, joints, r.rest, r.index), lost: 0, late: 0, seen: this.frame, gone: 0 };
  }
  private remove(u: Unit) { for (const p of u.parts) if (p >= 0) this.batch.drop(p); u.holder.removeFromParent(); this.units.delete(u.id); }
  private isLost(u: Unit, joint: string) { const at = u.rig.index[joint]; return at !== undefined && (u.lost & (1 << at)) !== 0; }
  /** Takes a joint and everything below it out of a unit. Dummies take their place, so poses need no special case. */
  private cut(u: Unit, at: number): number[] {
    const out: number[] = []; for (let i = at; i < u.joints.length; i++) {
      let k = i; while (k > at) k = u.rig.joints[k].parent; if (k !== at) continue;
      if (u.parts[i] >= 0) out.push(u.parts[i]); u.parts[i] = -1; u.lost |= 1 << i; if (i !== at) u.joints[i] = new THREE.Object3D();
    }
    u.joints[at] = new THREE.Object3D(); return out;
  }
  /** Limbs the snapshot says are gone although no event came for them: they vanish without a gib. */
  private dropLate(u: Unit, mask: number, dt: number) {
    let open = 0; for (let b = 0; b < u.rig.limbs.length; b++) if (mask & (1 << b) && !this.isLost(u, jointOf(u.rig.limbs[b]))) open |= 1 << b;
    u.late = open ? u.late + dt : 0; if (u.late < GRACE) return;
    for (let b = 0; b < u.rig.limbs.length; b++) if (open & (1 << b)) { const at = u.rig.index[jointOf(u.rig.limbs[b])]; if (at === undefined) continue; const node = u.joints[at]; for (const p of this.cut(u, at)) this.batch.drop(p); node.removeFromParent(); }
  }
}
