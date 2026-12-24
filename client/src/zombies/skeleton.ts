// The bones of the horde: the rig's names and offsets (so its clips fit), plus a jaw and a gas mask hose. A pose is one row of 3x4 matrices
// relative to the rest pose, which is what the body shader, the ragdolls and the corpses all speak.
import * as THREE from 'three';

type Def = readonly [name: string, parent: string | null, x: number, y: number, z: number];
const SIDES = [['l', 1], ['r', -1]] as const;
const DEFS: readonly Def[] = [
  ['root', null, 0, 0, 0], ['hips', 'root', 0, 0.94, 0], ['spine_01', 'hips', 0, 0.12, 0], ['spine_02', 'spine_01', 0, 0.2, 0], ['neck', 'spine_02', 0, 0.24, 0], ['head', 'neck', 0, 0.085, 0],
  ['jaw', 'head', 0, 0.07, 0.015], ['hose', 'head', 0, 0.06, 0.1],
  ...SIDES.flatMap(([s, k]): Def[] => [
    [`clavicle_${s}`, 'spine_02', 0.035 * k, 0.185, 0], [`upperArm_${s}`, `clavicle_${s}`, 0.165 * k, 0, 0], [`forearm_${s}`, `upperArm_${s}`, 0, -0.3, 0], [`hand_${s}`, `forearm_${s}`, 0, -0.27, 0],
    [`thigh_${s}`, 'hips', 0.095 * k, 0.01, 0], [`shin_${s}`, `thigh_${s}`, 0, -0.44, 0], [`foot_${s}`, `shin_${s}`, 0, -0.44, 0],
  ]),
];
/** The bones a vertex can hang on, in the order of a pose row. */
export const BONES = ['hips', 'spine_01', 'spine_02', 'neck', 'head', 'jaw', 'hose', 'upperArm_l', 'forearm_l', 'hand_l', 'upperArm_r', 'forearm_r', 'hand_r', 'thigh_l', 'shin_l', 'foot_l', 'thigh_r', 'shin_r', 'foot_r'] as const;
export type Bone = typeof BONES[number];
export const B = Object.fromEntries(BONES.map((n, i) => [n, i])) as Record<Bone, number>;
export const N = BONES.length, ROW = N * 12;
/** Where each bone sits in the rest pose. */
export const REST: THREE.Vector3[] = BONES.map(name => { const at = new THREE.Vector3(); for (let n: string | null = name; n;) { const d: Def = DEFS.find(d => d[0] === n)!; at.x += d[2]; at.y += d[3]; at.z += d[4]; n = d[1]; } return at; });

const _m = new THREE.Matrix4(), _t = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
/** Writes one bone of a row: the three upper rows of `m`. */
export function writeBone(out: Float32Array, at: number, m: THREE.Matrix4) {
  const e = m.elements; for (let r = 0; r < 3; r++) { out[at++] = e[r]; out[at++] = e[r + 4]; out[at++] = e[r + 8]; out[at++] = e[r + 12]; }
}
export function readBone(from: Float32Array, at: number, m: THREE.Matrix4): THREE.Matrix4 {
  return m.set(from[at], from[at + 1], from[at + 2], from[at + 3], from[at + 4], from[at + 5], from[at + 6], from[at + 7], from[at + 8], from[at + 9], from[at + 10], from[at + 11], 0, 0, 0, 1);
}

export class Skeleton {
  readonly root: THREE.Object3D; readonly nodes: Record<string, THREE.Object3D> = {};
  private tracks = new Map<THREE.AnimationClip, { node: THREE.Object3D; turn: boolean; at: THREE.Interpolant }[]>();
  constructor() {
    for (const [name, parent, x, y, z] of DEFS) { const o = this.nodes[name] = new THREE.Object3D(); o.name = name; o.position.set(x, y, z); if (parent) this.nodes[parent].add(o); }
    this.root = this.nodes['root'];
  }
  rest() { for (const [name, , x, y, z] of DEFS) { const o = this.nodes[name]; o.position.set(x, y, z); o.quaternion.identity(); } }
  /** The clip at `phase` 0..1, on top of the rest pose. Sampled by hand: a mixer would not rewrite what was turned afterwards. */
  clip(c: THREE.AnimationClip | undefined, phase: number) {
    if (!c) return; let list = this.tracks.get(c);
    if (!list) {
      list = []; for (const t of c.tracks) { const [bone, prop] = t.name.split('.'), node = this.nodes[bone]; if (node && (prop === 'quaternion' || prop === 'position')) list.push({ node, turn: prop === 'quaternion', at: (t as unknown as { createInterpolant(): THREE.Interpolant }).createInterpolant() }); }
      this.tracks.set(c, list);
    }
    for (const t of list) { const v = t.at.evaluate(phase * c.duration) as unknown as number[]; if (t.turn) t.node.quaternion.fromArray(v).normalize(); else t.node.position.fromArray(v); }
  }
  /** Turns a bone on top of what it has. */
  turn(bone: string, x: number, y = 0, z = 0) { this.nodes[bone].quaternion.multiply(_q.setFromEuler(_e.set(x, y, z))); }
  /** Sets a bone, whatever the clip had. */
  set(bone: string, x: number, y = 0, z = 0) { this.nodes[bone].quaternion.setFromEuler(_e.set(x, y, z)); }
  write(out: Float32Array, row: number) {
    this.root.updateMatrixWorld(true);
    for (let i = 0; i < N; i++) { const r = REST[i]; writeBone(out, row * ROW + i * 12, _m.multiplyMatrices(this.nodes[BONES[i]].matrixWorld, _t.makeTranslation(-r.x, -r.y, -r.z))); }
  }
}
