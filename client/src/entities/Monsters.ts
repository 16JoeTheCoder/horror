// The five hosts, and what their faces look like from the inside of their hands. Each one is a tree of plain joints; all their parts, corpses and gibs are instances of one
// RigidBatch that shares its material with the squad, so any number of them costs one call per pass.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import design from '../../../shared/game_design.json';
import type { GameEvent } from '../../../shared/protocol';
import type { MonsterPose } from '../net/MonsterPose';
import { HOSTS, MonsterAnim, type HostKind } from './MonsterAnim';
import { GrabFace } from './GrabFace';
import { KINDS, paintOf } from './partMaterial';
import { RigidBatch } from './RigidBatch';

export interface Capsule { half: number; r: number; dy: number }
export interface Joint { name: string; parent: number; rest: THREE.Vector3; geometry: THREE.BufferGeometry; capsule?: Capsule; knee: boolean }
export interface Rig { joints: Joint[]; index: Record<string, number>; rest: THREE.Vector3[]; limbs: string[] }

/** half, r, dy along the joint's own Y, for RagdollSystem. Joints that are missing here ride on their parent's body. A name with its side goes first. */
const BODY: Record<HostKind, Record<string, [number, number, number]>> = {
  shrieker: { hips: [0.04, 0.10, 0.0], spine_02: [0.09, 0.12, 0.25], neck: [0.18, 0.042, 0.23], head: [0.04, 0.085, 0.09], upperArm: [0.17, 0.036, -0.22], forearm: [0.32, 0.032, -0.40], thigh: [0.17, 0.056, -0.23], shin: [0.26, 0.036, -0.31] },
  lurker: { hips: [0.03, 0.10, 0.0], spine_02: [0.12, 0.13, 0.24], head: [0.15, 0.085, 0.24], upperArm_l: [0.21, 0.040, -0.26], upperArm_r: [0.15, 0.036, -0.20], forearm_l: [0.22, 0.034, -0.27], forearm_r: [0.16, 0.030, -0.21], hand_l: [0.19, 0.045, -0.25], hand_r: [0.13, 0.040, -0.18], thigh: [0.15, 0.052, -0.21], shin: [0.15, 0.044, -0.24] },
  mimic: { hips: [0.03, 0.13, 0.0], spine_02: [0.08, 0.16, 0.21], head: [0.06, 0.095, 0.18], upperArm: [0.12, 0.058, -0.18], forearm: [0.15, 0.048, -0.21], hand: [0.10, 0.034, -0.15], thigh: [0.14, 0.070, -0.22], shin: [0.17, 0.058, -0.24] },
  crawler: { hips: [0.02, 0.080, 0.01], spine_02: [0.02, 0.092, 0.01], head: [0.01, 0.060, 0.0], upperArm: [0.10, 0.030, -0.14], forearm: [0.15, 0.022, -0.19], thigh: [0.11, 0.034, -0.15], shin: [0.14, 0.024, -0.18] },
  brute: { hips: [0.04, 0.26, -0.04], spine_02: [0.26, 0.42, 0.60], head: [0.05, 0.12, 0.14], upperArm_l: [0.18, 0.12, -0.28], upperArm_r: [0.20, 0.16, -0.32], forearm_l: [0.38, 0.085, -0.50], forearm_r: [0.28, 0.17, -0.48], thigh: [0.12, 0.15, -0.24], shin: [0.18, 0.125, -0.28] },
};
/** Eyes in head space, for the Wrong Camera. */
const EYE: Record<HostKind, [number, number]> = { shrieker: [0.10, 0.17], lurker: [0.335, 0.13], mimic: [0.205, 0.14], crawler: [0.02, 0.24], brute: [0.17, 0.26] };
/** JSON limb name to joint. Joint names pass through. */
const LIMB: Record<string, string> = { arm_l: 'upperArm_l', arm_r: 'upperArm_r', leg_l: 'thigh_l', leg_r: 'thigh_r' };
const jointOf = (limb: string) => LIMB[limb] ?? limb;

export class MonsterAssets {
  /** `close` = what fills the lens of whoever it holds (GrabFace.ts). */
  private constructor(readonly rigs: Record<HostKind, Rig>, readonly close: Record<HostKind, Rig>) {}
  static async load(): Promise<MonsterAssets> {
    const l = new GLTFLoader(), get = (pre: string) => Promise.all(HOSTS.map(k => l.loadAsync(`/assets/monsters/${pre}${k}.glb`))), [whole, close] = await Promise.all([get(''), get('grab_')]);
    const all = (list: typeof whole, root: string) => Object.fromEntries(HOSTS.map((k, i) => [k, rig(k, list[i].scene, root)])) as Record<HostKind, Rig>;
    return new MonsterAssets(all(whole, 'hips'), all(close, 'grab'));
  }
  dispose() { for (const r of [...Object.values(this.rigs), ...Object.values(this.close)]) for (const j of r.joints) j.geometry.dispose(); }
}

/** GLB groups become joints. All meshes of one joint merge into one geometry whose colours and finish sit in `aPaint`. */
function rig(kind: HostKind, scene: THREE.Object3D, root: string): Rig {
  scene.updateMatrixWorld(true); const joints: Joint[] = [], index: Record<string, number> = {}, color = new THREE.Color();
  const visit = (o: THREE.Object3D, parent: number) => {
    const at = joints.length, pos: number[] = [], nor: number[] = [], paint: number[] = [], idx: number[] = [], inv = o.matrixWorld.clone().invert(), v = new THREE.Vector3(), m = new THREE.Matrix4(), n3 = new THREE.Matrix3(), side = o.name.replace(/_[lr]$/, ''), body = root === 'hips' ? BODY[kind][o.name] ?? BODY[kind][side] : undefined;
    const take = (c: THREE.Object3D) => {
      const mesh = c as THREE.Mesh; if (mesh.isMesh) {
        const g = mesh.geometry, p = g.attributes.position, n = g.attributes.normal, base = pos.length / 3, finish = paintOf(mesh.material as THREE.Material, mesh.name, color); m.multiplyMatrices(inv, mesh.matrixWorld); n3.getNormalMatrix(m);
        for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m); pos.push(v.x, v.y, v.z); v.fromBufferAttribute(n, i).applyMatrix3(n3).normalize(); nor.push(v.x, v.y, v.z); paint.push(color.r, color.g, color.b, finish); }
        if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(base + g.index.getX(i)); else for (let i = 0; i < p.count; i++) idx.push(base + i);
        g.dispose(); (mesh.material as THREE.Material).dispose();
      }
      for (const k of c.children) if ((k as THREE.Mesh).isMesh) take(k);
    };
    take(o); weather(pos, nor, paint, idx, root === 'hips' ? kind === 'brute' ? 0.11 : 0.055 : 0.026); const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geometry.setAttribute('aPaint', new THREE.Float32BufferAttribute(paint, 4)); geometry.setIndex(idx);
    index[o.name] = at; joints.push({ name: o.name, parent, rest: o.position.clone(), geometry, capsule: body && { half: body[0], r: body[1], dy: body[2] }, knee: side === 'shin' && kind !== 'crawler' });
    for (const c of o.children) if (!(c as THREE.Mesh).isMesh) visit(c, at);
  };
  const top = scene.getObjectByName(root); if (!top) throw new Error(`${kind}.glb has no ${root}`); visit(top, -1);
  return { joints, index, rest: joints.map(j => j.rest), limbs: design.enemies[kind].limbs };
}

const FLESH = ['flesh', 'skin', 'bone', 'cloth', 'leather'].map(k => KINDS.indexOf(k as (typeof KINDS)[number])), GORE = KINDS.indexOf('gore'), BONE = KINDS.indexOf('bone');
/** Baked once per part, so it costs a frame nothing: folds, sockets and the gaps between ribs go dark (light from the faces around a vertex that look at it),
 *  whatever lies against raw meat is stained by it, and skin turns black towards the claws. R = how far away a face still counts. */
function weather(pos: number[], nor: number[], paint: number[], idx: number[], R: number) {
  const n = pos.length / 3, tris = idx.length / 3, T = new Float32Array(tris * 7), tag = new Uint8Array(tris), grid = new Map<number, number[]>(), near: number[][] = [], key = (x: number, y: number, z: number) => (Math.floor(x / R) + 512) * 1048576 + (Math.floor(y / R) + 512) * 1024 + Math.floor(z / R) + 512;
  for (let i = 0; i < tris; i++) {
    const a = idx[i * 3] * 3, b = idx[i * 3 + 1] * 3, c = idx[i * 3 + 2] * 3, ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1e-9, o = i * 7, kind = Math.floor(paint[a / 3 * 4 + 3]);
    T[o] = (pos[a] + pos[b] + pos[c]) / 3; T[o + 1] = (pos[a + 1] + pos[b + 1] + pos[c + 1]) / 3; T[o + 2] = (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3; T[o + 3] = nx / l; T[o + 4] = ny / l; T[o + 5] = nz / l; T[o + 6] = l / 2;
    // Claws are bone as well, only darker than any tooth.
    tag[i] = kind === GORE ? 1 : kind === BONE && paint[a / 3 * 4] < 0.05 ? 2 : 0; const k = key(T[o], T[o + 1], T[o + 2]), g = grid.get(k); if (g) g.push(i); else grid.set(k, [i]);
  }
  let last = NaN; for (let v = 0; v < n; v++) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2], nx = nor[v * 3], ny = nor[v * 3 + 1], nz = nor[v * 3 + 2], kind = Math.floor(paint[v * 4 + 3]); let shut = 0, blood = 0, black = 0;
    // Neighbours in the list mostly share a cell, so its surroundings are gathered once.
    const cell = key(x, y, z); if (cell !== last) { last = cell; near.length = 0; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) { const g = grid.get(key(x + i * R, y + j * R, z + k * R)); if (g) near.push(g); } }
    for (let c = 0; c < near.length; c++) {
      const g = near[c]; for (let e = 0; e < g.length; e++) { const q = g[e];
        const o = q * 7, dx = T[o] - x, dy = T[o + 1] - y, dz = T[o + 2] - z, d2 = dx * dx + dy * dy + dz * dz; if (d2 > R * R) continue; const d = Math.sqrt(d2) + 1e-6, close = 1 - d / R;
        if (tag[q] === 1) blood = Math.max(blood, close); else if (tag[q] === 2) black = Math.max(black, close);
        const c1 = (nx * dx + ny * dy + nz * dz) / d; if (c1 > 0.05) shut += T[o + 6] * c1 * Math.abs(T[o + 3] * dx + T[o + 4] * dy + T[o + 5] * dz) / d / (Math.PI * Math.max(d2, R * R * 0.02)) * close;
      }
    }
    const o = v * 4, lit = 1 / (1 + 5 * shut); paint[o] *= lit; paint[o + 1] *= lit; paint[o + 2] *= lit;
    if (FLESH.includes(kind)) { const b = Math.min(0.92, blood * (kind === BONE ? 1.1 : 0.85)), k = 1 - 0.8 * black; paint[o] = (paint[o] * (1 - b) + 0.050 * b) * k; paint[o + 1] = (paint[o + 1] * (1 - b) + 0.007 * b) * k; paint[o + 2] = (paint[o + 2] * (1 - b) + 0.006 * b) * k; }
  }
}

interface Unit { id: number; kind: HostKind; rig: Rig; holder: THREE.Group; joints: THREE.Object3D[]; parts: number[]; anim: MonsterAnim; lost: number; late: number; seen: number; gone: number }
const _c = new THREE.Color(), _eye = new THREE.Vector3(), _sway = new THREE.Vector3(), _q = new THREE.Quaternion(), GRACE = 0.25;
const _pose = { x: 0, y: 0, z: 0, yaw: 0 }, _held = {} as { kind: HostKind; root: THREE.Object3D; jaw: THREE.Object3D };
const isHost = (k: string): k is HostKind => k in BODY;

export class MonsterView {
  readonly batch = new RigidBatch(640, 90000);
  private units = new Map<number, Unit>();
  /** Bodies and limbs that belong to the ragdolls now, and the instances they still show. */
  private loose = new Map<THREE.Object3D, number[]>();
  /** Detached ids, until the server stops sending them. */
  private taken = new Map<number, number>();
  /** What the local player sees while one of them lifts him: `face.show(kind, k, camera)` every frame, `face.clear()` when it is over. */
  readonly face: GrabFace;
  private frame = 0;
  /** Where the player's own camera was. Frozen while the picture comes out of a monster (`eye`), or the lurker would stare at itself. */
  private self = new THREE.Vector3(); private known = false; private borrowed = -9;
  /** The monster whose eyes are borrowed. It may face away from the victim, so it is left out of its own picture. */
  private host = 0;
  /** Its head and jaws are left out as well, while GrabFace shows them larger. */
  private faceless: Unit | null = null;

  static load(): Promise<MonsterAssets> { return MonsterAssets.load(); }
  constructor(private scene: THREE.Object3D, readonly assets: MonsterAssets) {
    this.batch.name = 'monsters'; this.batch.shadowRange = 26; scene.add(this.batch);
    // Uploaded now, not when the first host walks out of the trees.
    for (const set of [assets.rigs, assets.close]) for (const k of HOSTS) for (const j of set[k].joints) this.batch.geometryId(j.geometry);
    this.face = new GrabFace(this);
  }

  sync(poses: readonly MonsterPose[], dt: number) {
    this.frame++; if (this.batch.viewed && this.frame - this.borrowed > 1) { this.self.copy(this.batch.viewer); this.known = true; this.unhide(); }
    for (let i = 0; i < poses.length; i++) {
      const m = poses[i]; if (this.taken.has(m.id)) { this.taken.set(m.id, this.frame); continue; }
      if (!isHost(m.kind) || (m.kind === 'mimic' && (m.phase === 1 || m.phase === 6))) continue;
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

  /** `decoy` and `rattle` (and `shriek`). handle = where the handle of that door is, if the caller knows; without it the hand goes where one would be. */
  event(e: GameEvent, handle: THREE.Vector3 | null = null) {
    if (e.kind === 'shriek') { this.cry(e.id); return; } if (e.kind !== 'decoy' && e.kind !== 'rattle') return; const u = this.units.get(e.id); if (!u) return;
    if (e.kind === 'decoy') { u.anim.beatT = 0; u.anim.rattleT = 9; } else { _pose.x = u.holder.position.x; _pose.y = u.holder.position.y; _pose.z = u.holder.position.z; _pose.yaw = u.holder.rotation.y; u.anim.rattle(e.beat, _pose, handle); u.anim.beatT = 9; }
  }
  /** For GrabFace: leaves out the head of the one of this kind that holds somebody nearest to `at`. null = heads are back. */
  behead(kind: HostKind | null, at: THREE.Vector3) {
    let best: Unit | null = null, d = 4; if (kind) for (const u of this.units.values()) if (u.kind === kind && u.anim.held > 0) { const k = u.holder.position.distanceToSquared(at); if (k < d) { d = k; best = u; } }
    if (best === this.faceless) return; if (this.faceless) this.heads(this.faceless, true); this.faceless = best; if (best) this.heads(best, false);
  }
  private heads(u: Unit, on: boolean) { if (on && u.id === this.host) return; for (let i = u.rig.index.head; i < u.parts.length; i++) { let k = i; while (k > u.rig.index.head) k = u.rig.joints[k].parent; if (k === u.rig.index.head && u.parts[i] >= 0) this.batch.show(u.parts[i], on); } }
  /** Before parts change hands: they must not stay unseen in a corpse. */
  private reveal(u: Unit) { if (this.faceless === u) { this.heads(u, true); this.faceless = null; } }

  private unhide() { const u = this.units.get(this.host); this.host = 0; if (u) for (const p of u.parts) if (p >= 0) this.batch.show(p, true); }

  detach(id: number): THREE.Object3D | null {
    if (id === this.host) this.unhide(); const u = this.units.get(id); if (!u) return null; this.reveal(u);
    const hips = u.joints[0]; this.scene.attach(hips); this.loose.set(hips, u.parts.filter(p => p >= 0));
    u.holder.removeFromParent(); this.units.delete(id); this.taken.set(id, this.frame); hips.updateMatrixWorld(true); this.batch.dirty = true; return hips;
  }

  sever(id: number, limb: string): THREE.Object3D | null {
    if (id === this.host) this.unhide(); const u = this.units.get(id); if (!u) return null; const name = jointOf(limb), at = u.rig.index[name]; if (at === undefined || at === 0 || this.isLost(u, name)) return null;
    this.reveal(u); const node = u.joints[at], parts = this.cut(u, at); this.scene.attach(node); this.loose.set(node, parts);
    // One body for the whole limb: nearly straight, with a capsule that reaches from the cut to the far end.
    let far = 0; node.traverse(o => { if (o !== node) { o.quaternion.identity(); far -= o.position.y; } const c = o.userData.capsule as Capsule | undefined; if (c && o !== node) node.userData.reach = far - c.dy + c.half + c.r; });
    const reach = node.userData.reach as number | undefined; delete node.userData.reach;
    if (reach) { const r = (node.userData.capsule as Capsule).r; node.userData.capsule = { half: Math.max(0.02, reach / 2 - r), r, dy: -reach / 2 }; }
    node.updateMatrixWorld(true); this.batch.dirty = true; return node;
  }

  release(root: THREE.Object3D) { const parts = this.loose.get(root); if (!parts) return; for (const p of parts) this.batch.drop(p); this.loose.delete(root); root.removeFromParent(); this.batch.dirty = true; }
  clear() { this.face.clear(); for (const u of [...this.units.values()]) this.remove(u); for (const r of [...this.loose.keys()]) this.release(r); this.taken.clear(); }
  /** Frees the GPU side of this view. The assets stay usable for the next one. */
  dispose() { this.clear(); this.face.dispose(); this.batch.dispose(); }

  private spawn(id: number, kind: HostKind): Unit {
    const r = this.assets.rigs[kind], holder = new THREE.Group(), shade = 0.86 + 0.28 * ((id * 0.618) % 1), warm = 0.05 * (((id * 0.377) % 1) - 0.5); _c.setRGB(shade * (1 + warm), shade, shade * (1 - warm));
    const joints = r.joints.map(j => { const o = new THREE.Object3D(); o.name = j.name; o.position.copy(j.rest); if (j.capsule) o.userData.capsule = { ...j.capsule }; if (j.knee) o.userData.knee = true; return o; });
    r.joints.forEach((j, i) => (j.parent < 0 ? holder : joints[j.parent]).add(joints[i]));
    const parts = r.joints.map((j, i) => j.geometry.index!.count ? this.batch.attachNode(joints[i], this.batch.geometryId(j.geometry), _c, 0) : -1);
    this.scene.add(holder); return { id, kind, rig: r, holder, joints, parts, anim: new MonsterAnim(kind, id, joints, r.rest, r.index), lost: 0, late: 0, seen: this.frame, gone: 0 };
  }
  private remove(u: Unit) { this.reveal(u); for (const p of u.parts) if (p >= 0) this.batch.drop(p); u.holder.removeFromParent(); this.units.delete(u.id); }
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
