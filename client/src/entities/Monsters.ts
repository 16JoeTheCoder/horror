// The five hosts and the two bosses, and what their faces look like from the inside of their hands. Each one is a tree of plain joints; all their parts, corpses and gibs are instances of one
// RigidBatch that shares its material with the squad, so any number of them costs one call per pass.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import design from '../../../shared/game_design.json';
import type { GameEvent, WorldInit } from '../../../shared/protocol';
import type { MonsterPose } from '../net/MonsterPose';
import { BossShots } from './BossShots';
import { DEATH_SEC } from './BossMoves';
import { beamOn, Eyeshine, shineAt } from './Eyeshine';
import { HOSTS, isBoss, MonsterAnim, type HostKind } from './MonsterAnim';
import { GrabFace } from './GrabFace';
import { Omens } from './Omens';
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
  matriarch: { hips: [0.10, 0.24, 0], spine_02: [0.30, 0.30, 0.45], upperArm: [0.40, 0.095, -0.50], forearm: [0.44, 0.060, -0.52], hand: [0.16, 0.070, -0.26], thigh: [0.30, 0.10, -0.40], shin: [0.30, 0.09, -0.40] },
  abomination: { hips: [0.10, 0.42, 0], spine_02: [0.40, 0.55, 0.65], upperArm_b: [0.46, 0.12, -0.56], forearm_b: [0.46, 0.09, -0.56], hand_b: [0.10, 0.20, -0.16], upperArm: [0.30, 0.17, -0.44], forearm: [0.33, 0.14, -0.46], hand: [0.10, 0.13, -0.26], thigh: [0.20, 0.12, -0.30], shin: [0.18, 0.10, -0.26] },
};
/** Eyes in head space, for the Wrong Camera. */
const EYE: Record<HostKind, [number, number]> = { shrieker: [0.10, 0.17], lurker: [0.335, 0.13], mimic: [0.205, 0.14], crawler: [0.02, 0.24], brute: [0.17, 0.26], matriarch: [0.29, 0.30], abomination: [0.33, 0.50] };
/** Half the distance between the two points that shine, and where they are: up and forward from the joint of the head. */
const SHINE: Record<HostKind, readonly [number, number, number]> = { shrieker: [0.045, 0.10, 0.12], lurker: [0.050, 0.24, 0.12], mimic: [0.034, 0.14, 0.11], crawler: [0.040, 0.02, 0.18], brute: [0.050, 0.07, 0.20], matriarch: [0.066, 0.29, 0.22], abomination: [0.042, 0.02, 0.44] };
/** What burns behind a zip or a door, and the colour of its haze. */
const CORE: Partial<Record<HostKind, readonly [string, number, number, number]>> = { matriarch: ['gullet', 1, 0.42, 0.09], abomination: ['heart', 0.30, 1, 0.84] };
/** JSON limb name to joint. Joint names pass through. */
const LIMB: Record<string, string> = { arm_l: 'upperArm_l', arm_r: 'upperArm_r', arm_b: 'upperArm_b', leg_l: 'thigh_l', leg_r: 'thigh_r' };
const jointOf = (limb: string) => LIMB[limb] ?? limb;

export class MonsterAssets {
  /** What fills the lens of whoever it holds (GrabFace.ts). Empty until `closeReady`: a grab before that has no close-up. */
  readonly close = {} as Record<HostKind, Rig>;
  /** Resolves once `close` is filled, or has failed to load. */
  readonly closeReady: Promise<void>;
  private constructor(readonly rigs: Record<HostKind, Rig>, l: GLTFLoader) { this.closeReady = this.loadClose(l).catch(e => console.error('Monsters: close-ups did not load', e)); }
  static async load(): Promise<MonsterAssets> {
    const l = new GLTFLoader(), whole = await Promise.all(HOSTS.map(k => l.loadAsync(`/assets/monsters/${k}.glb`)));
    return new MonsterAssets(Object.fromEntries(HOSTS.map((k, i) => [k, rig(k, whole[i].scene, 'hips')])) as Record<HostKind, Rig>, l);
  }
  /** Behind the start: nobody is held in the first seconds. One rig at a time, so the title screen never stands still for all of them; `close` gets them all at once. */
  private async loadClose(l: GLTFLoader) {
    const files = await Promise.all(HOSTS.map(k => l.loadAsync(`/assets/monsters/grab_${k}.glb`))), rigs: Partial<Record<HostKind, Rig>> = {};
    for (let i = 0; i < HOSTS.length; i++) { await new Promise(done => setTimeout(done)); rigs[HOSTS[i]] = rig(HOSTS[i], files[i].scene, 'grab'); }
    Object.assign(this.close, rigs);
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
    take(o); weather(pos, nor, paint, idx, root === 'hips' ? kind === 'brute' || isBoss(kind) ? 0.11 : 0.055 : 0.026); const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geometry.setAttribute('aPaint', new THREE.Float32BufferAttribute(paint, 4)); geometry.setIndex(idx);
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

interface Unit { id: number; kind: HostKind; rig: Rig; holder: THREE.Group; joints: THREE.Object3D[]; parts: number[]; anim: MonsterAnim; lost: number; late: number; seen: number; gone: number; /** Part that burns, and how bright it was painted last. */ core: number; burnt: number; shine: number; /** Set once a boss is dead: it lies down by itself and stays. */ corpse: MonsterPose | null; fell: boolean }
const _c = new THREE.Color(), _eye = new THREE.Vector3(), _sway = new THREE.Vector3(), _q = new THREE.Quaternion(), _f = new THREE.Vector3(), _p = new THREE.Vector3(), GRACE = 0.25, CORPSES = 2;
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
  face: GrabFace; private disposed = false;
  /** What the ground does before a boss hits, and what it throws. */
  readonly omens: Omens; private shots: BossShots; private shine: Eyeshine;
  /** Every torch there is (Forest.flashlights): whoever stands in one gives the light back. */
  lamps: readonly THREE.SpotLight[] = [];
  private frame = 0;
  /** Where the player's own camera was. Frozen while the picture comes out of a monster (`eye`), or the lurker would stare at itself. */
  private self = new THREE.Vector3(); private known = false; private borrowed = -9;
  /** The monster whose eyes are borrowed. It may face away from the victim, so it is left out of its own picture. */
  private host = 0;
  /** Its head and jaws are left out as well, while GrabFace shows them larger. */
  private faceless: Unit | null = null;

  static load(): Promise<MonsterAssets> { return MonsterAssets.load(); }
  constructor(private scene: THREE.Object3D, readonly assets: MonsterAssets) {
    this.batch.name = 'monsters'; this.batch.shadowRange = 26; this.batch.coarseFrom = 20; this.batch.grain = 0.05; scene.add(this.batch);
    // Uploaded now, not when the first host walks out of the trees.
    this.upload(assets.rigs); this.upload(assets.close);
    this.face = new GrabFace(this); this.omens = new Omens(scene); this.shine = new Eyeshine(scene); this.shots = new BossShots(this.batch, (id, at) => { const u = this.units.get(id), k = u && (!this.isLost(u, 'upperArm_r') ? 'hand_r' : !this.isLost(u, 'upperArm_l') ? 'hand_l' : ''); if (!u || !k) return false; u.joints[u.rig.index[k]].getWorldPosition(at); return true; });
    if (!assets.close[HOSTS[0]]) void assets.closeReady.then(() => this.closeUp());
  }
  private upload(set: Record<HostKind, Rig>) { for (const k of HOSTS) for (const j of set[k]?.joints ?? []) this.batch.geometryId(j.geometry); }
  /** The close-ups have arrived. They are more parts of the same batch and material, so nothing compiles when one is first shown. */
  private closeUp() { if (this.disposed) return; this.upload(this.assets.close); const gentle = this.face.gentle; this.face.dispose(); this.face = new GrabFace(this); this.face.gentle = gentle; }

  /** On every WorldInit: the ground that cracks. */
  build(w: WorldInit) { this.omens.build(w); }
  set gentle(v: boolean) { this.face.gentle = this.omens.gentle = v; }

  sync(poses: readonly MonsterPose[], dt: number) {
    this.frame++; if (this.batch.viewed && this.frame - this.borrowed > 1) { this.self.copy(this.batch.viewer); this.known = true; this.unhide(); }
    for (let i = 0; i < poses.length; i++) {
      const m = poses[i]; if (this.taken.has(m.id)) { this.taken.set(m.id, this.frame); continue; }
      if (!isHost(m.kind) || (m.kind === 'mimic' && (m.phase === 1 || m.phase === 6))) continue;
      let u = this.units.get(m.id); if (u && u.kind !== m.kind) { this.remove(u); u = undefined; }
      if (!u) this.units.set(m.id, u = this.spawn(m.id, m.kind)); u.seen = this.frame; u.gone = 0; if (u.corpse) continue; if (m.state === 'dead' && isBoss(m.kind)) { this.lay(u, m); continue; }
      this.dropLate(u, m.limbs, dt);
      u.holder.position.set(m.x, m.y, m.z); u.holder.rotation.y = m.yaw;
      const seen = this.known; if (seen) { _eye.copy(this.self).sub(u.holder.position).applyQuaternion(_q.copy(u.holder.quaternion).invert()); }
      u.anim.update(m, dt, !this.isLost(u, 'thigh_l'), !this.isLost(u, 'thigh_r'), seen ? _eye : null);
    }
    for (const u of this.units.values()) if (u.corpse) { const d = u.anim.mind!.dead; if (d < DEATH_SEC + 1) u.anim.update(u.corpse, dt, true, true, null); if (!u.fell && d > 2.65) { u.fell = true; _p.set(0, 0, 2.2).applyQuaternion(u.holder.quaternion).add(u.holder.position); this.omens.dust(_p, 3.2); } }
    this.shots.update(dt); this.omens.update(dt); this.light(dt);
    // A host that left the list stays a moment, in case its death arrives after it.
    for (const u of this.units.values()) if (!u.corpse && u.seen !== this.frame && (u.gone += dt) > GRACE) this.remove(u);
    for (const [id, f] of this.taken) if (this.frame - f > 60) this.taken.delete(id);
    this.batch.dirty = true;
  }

  /** Eyes that give a torch back, and what burns inside a boss. Torches are where the last frame put them. */
  private light(dt: number) {
    this.shine.begin(); const me = this.batch.viewer, k = 1 - Math.exp(-9 * dt); for (const u of this.units.values()) {
      const s = SHINE[u.kind], head = u.joints[u.rig.index.head], far = u.holder.position.distanceTo(me); let want = 0, lit = 0; u.anim.lit = false;
      if (far < 52 && !u.corpse && !this.isLost(u, 'head') && u.id !== this.host) { head.updateWorldMatrix(true, false); _p.set(0, s[1], s[2]).applyMatrix4(head.matrixWorld); lit = beamOn(this.lamps, _p); u.anim.lit = lit > 0.4; if (lit > 0 && far > 24) { _f.set(0, 0, 1).transformDirection(head.matrixWorld); _eye.copy(me).sub(_p).normalize(); want = lit * shineAt(far) * THREE.MathUtils.smoothstep(_f.dot(_eye), 0.25, 0.6); } }
      u.shine += (want - u.shine) * k; if (u.shine > 0.02 && far > 24) { const r = 0.0021 * far, b = u.shine * 1.5; for (let e = -1; e < 2; e += 2) { _p.set(e * Math.max(s[0], 0.0019 * far), s[1], s[2]).applyMatrix4(head.matrixWorld); this.shine.dot(_p, me, r, b, b * 0.88, b * 0.58, 0.15); } }
      const c = CORE[u.kind]; if (!c || u.core < 0) continue; const g = u.anim.glow; if (Math.abs(g - u.burnt) > 0.015) { u.burnt = g; this.batch.paint(u.core, _c.setScalar(g), 0); }
      const open = u.anim.mind!.open; if (open > 0.1 && g > 0.05) { const j = u.joints[u.rig.index[c[0]]]; j.updateWorldMatrix(true, false); const h = 0.10 * g * open; this.shine.dot(_p.setFromMatrixPosition(j.matrixWorld), me, 0.95 + 0.25 * g, c[1] * h, c[2] * h, c[3] * h, 0.75); }
    } this.shine.end();
  }
  /** A boss does not become a ragdoll: it takes four seconds, and lies there. */
  private lay(u: Unit, m: MonsterPose) {
    this.reveal(u); u.anim.settle(); u.corpse = { ...m, x: u.holder.position.x, y: u.holder.position.y, z: u.holder.position.z, yaw: u.holder.rotation.y, state: 'dead', state_t: 0, speed: 0, voice: 0 }; this.omens.cancel(u.id); this.shots.cancel(u.id);
    let n = 0; for (const o of this.units.values()) if (o.corpse) n++; for (const o of this.units.values()) if (n > CORPSES && o.corpse && o !== u) { this.remove(o); n--; }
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

  /** It throws down whoever it held (`grab_end`, not saved). Only bosses make something of it. */
  fling(id: number) { const b = this.units.get(id)?.anim.mind; if (b) b.slam = 0; }
  private boss(e: Extract<GameEvent, { kind: 'boss' }>) {
    const u = this.units.get(e.id); if (u?.corpse) return; this.omens.event(e); if (!u) return; u.anim.mind?.tell(e); if (e.what === 'throw' && isBoss(u.kind)) this.shots.throw(u.kind, u.id, e.p, e.t); if (e.what === 'phase') this.omens.dust(u.holder.position, 2);
  }
  /** `boss`, `decoy` and `rattle` (and `shriek`). handle = where the handle of that door is, if the caller knows; without it the hand goes where one would be. */
  event(e: GameEvent, handle: THREE.Vector3 | null = null) {
    if (e.kind === 'boss') { this.boss(e); return; } if (e.kind === 'shriek') { this.cry(e.id); return; } if (e.kind !== 'decoy' && e.kind !== 'rattle') return; const u = this.units.get(e.id); if (!u) return;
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
    if (id === this.host) this.unhide(); const u = this.units.get(id); if (!u) return null; if (isBoss(u.kind)) { if (!u.corpse) this.lay(u, { id, kind: u.kind, x: 0, y: 0, z: 0, yaw: 0, speed: 0, state: 'dead', state_t: 0, hp: 0, limbs: this.mask(u), target: 0, phase: 0, voice: 0 }); return null; } this.reveal(u); u.anim.settle();
    const hips = u.joints[0]; this.scene.attach(hips); this.loose.set(hips, u.parts.filter(p => p >= 0));
    u.holder.removeFromParent(); this.units.delete(id); this.taken.set(id, this.frame); hips.updateMatrixWorld(true); this.batch.dirty = true; return hips;
  }

  sever(id: number, limb: string): THREE.Object3D | null {
    if (id === this.host) this.unhide(); const u = this.units.get(id); if (!u) return null; const name = jointOf(limb), at = u.rig.index[name]; if (at === undefined || at === 0 || this.isLost(u, name)) return null;
    this.reveal(u); u.anim.settle(); if (u.anim.mind) { this.omens.cancel(id); this.shots.cancel(id); } const node = u.joints[at], parts = this.cut(u, at); this.scene.attach(node); this.loose.set(node, parts);
    // One body for the whole limb: nearly straight, with a capsule that reaches from the cut to the far end.
    let far = 0; node.traverse(o => { if (o !== node) { o.quaternion.identity(); far -= o.position.y; } const c = o.userData.capsule as Capsule | undefined; if (c && o !== node) node.userData.reach = far - c.dy + c.half + c.r; });
    const reach = node.userData.reach as number | undefined; delete node.userData.reach;
    if (reach) { const r = (node.userData.capsule as Capsule).r; node.userData.capsule = { half: Math.max(0.02, reach / 2 - r), r, dy: -reach / 2 }; }
    node.updateMatrixWorld(true); this.batch.dirty = true; return node;
  }

  release(root: THREE.Object3D) { const parts = this.loose.get(root); if (!parts) return; for (const p of parts) this.batch.drop(p); this.loose.delete(root); root.removeFromParent(); this.batch.dirty = true; }
  clear() { this.face.clear(); for (const u of [...this.units.values()]) this.remove(u); for (const r of [...this.loose.keys()]) this.release(r); this.taken.clear(); this.omens.clear(); this.shots.clear(); this.shine.clear(); }
  /** Frees the GPU side of this view. The assets stay usable for the next one. */
  dispose() { this.disposed = true; this.clear(); this.face.dispose(); this.shots.dispose(); this.omens.dispose(); this.shine.dispose(); this.batch.dispose(); }

  private spawn(id: number, kind: HostKind): Unit {
    const r = this.assets.rigs[kind], holder = new THREE.Group(), shade = 0.86 + 0.28 * ((id * 0.618) % 1), warm = 0.05 * (((id * 0.377) % 1) - 0.5); _c.setRGB(shade * (1 + warm), shade, shade * (1 - warm));
    const joints = r.joints.map(j => { const o = new THREE.Object3D(); o.name = j.name; o.position.copy(j.rest); if (j.capsule) o.userData.capsule = { ...j.capsule }; if (j.knee) o.userData.knee = true; return o; });
    r.joints.forEach((j, i) => (j.parent < 0 ? holder : joints[j.parent]).add(joints[i]));
    const parts = r.joints.map((j, i) => j.geometry.index!.count ? this.batch.attachNode(joints[i], this.batch.geometryId(j.geometry), _c, 0) : -1);
    this.scene.add(holder); return { id, kind, rig: r, holder, joints, parts, anim: new MonsterAnim(kind, id, joints, r.rest, r.index), lost: 0, late: 0, seen: this.frame, gone: 0, core: CORE[kind] ? parts[r.index[CORE[kind]![0]]] : -1, burnt: -1, shine: 0, corpse: null, fell: false };
  }
  private remove(u: Unit) { this.reveal(u); for (const p of u.parts) if (p >= 0) this.batch.drop(p); u.holder.removeFromParent(); this.units.delete(u.id); }
  /** The other way round: limbs that are gone, as the wire writes it. */
  private mask(u: Unit) { let n = 0; for (let b = 0; b < u.rig.limbs.length; b++) if (this.isLost(u, jointOf(u.rig.limbs[b]))) n |= 1 << b; return n; }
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
