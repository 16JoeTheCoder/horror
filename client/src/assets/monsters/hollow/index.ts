// The Hollow: one of you, too tall, head on one side, a torch in the hand and not a single footstep. The clothes are the squad's own
// (the ranger's skin, read from the public folder, put on one skeleton in one draw call). Under the hat is a second face.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { ArchetypeBody, ArchetypeModel, BodyCtx } from '../../../horror/types';
import type { MonsterPose } from '../../../net/MonsterPose';
import { KIND, type Near, Puppet, bodyMaterial, clay, clothe, dials, face, faceMaterial, mix, mouth, scene, skin, smooth } from './kit';
import faceUrl from './face.glb?url';
import aCol from './a_col.webp?url';
import aNor from './a_nor.webp?url';
import aOrm from './a_orm.webp?url';
import bCol from './b_col.webp?url';
import bNor from './b_nor.webp?url';
import bOrm from './b_orm.webp?url';

/** The master rig's own joints, metres. `skull` = everything of a teammate's head but the hat: it shrinks to nothing when the mask comes off. */
const JOINTS: readonly (readonly [string, string, number, number, number])[] = [['hips', '', 0, 0.94, 0], ['spine_01', 'hips', 0, 0.12, 0], ['spine_02', 'spine_01', 0, 0.2, 0], ['neck', 'spine_02', 0, 0.24, 0], ['head', 'neck', 0, 0.085, 0], ['skull', 'head', 0, 0, 0],
  ['clavicle_l', 'spine_02', 0.035, 0.185, 0], ['upperArm_l', 'clavicle_l', 0.165, 0, 0], ['forearm_l', 'upperArm_l', 0, -0.3, 0], ['hand_l', 'forearm_l', 0, -0.27, 0], ['clavicle_r', 'spine_02', -0.035, 0.185, 0], ['upperArm_r', 'clavicle_r', -0.165, 0, 0], ['forearm_r', 'upperArm_r', 0, -0.3, 0], ['hand_r', 'forearm_r', 0, -0.27, 0],
  ['thigh_l', 'hips', 0.095, 0.01, 0], ['shin_l', 'thigh_l', 0, -0.44, 0], ['foot_l', 'shin_l', 0, -0.44, 0], ['thigh_r', 'hips', -0.095, 0.01, 0], ['shin_r', 'thigh_r', 0, -0.44, 0], ['foot_r', 'shin_r', 0, -0.44, 0]];
const TALL = 1.15, HIGH = 2.07, TILT = 0.61;
/** Where the man's face sits on the head bone, and how much larger it is than life. */
const FACE = { y: 0.118, z: 0.012, scale: 1.13 };

// ---------- the coat for the close-up ----------
type V3 = [number, number, number];
/** One sewn piece: u goes round, v from the top down, both 0..1. Colour is linear; on = up to two joints and how much of the first. */
interface Piece { nu: number; nv: number; at(u: number, v: number): V3; dye(u: number, v: number, p: V3): readonly [V3, number, number]; on(p: V3, v: number): readonly [string, string, number] }
const KHAKI: V3 = [0.300, 0.215, 0.095], FELT: V3 = [0.250, 0.165, 0.075], GREEN: V3 = [0.022, 0.085, 0.034], STRAP: V3 = [0.060, 0.030, 0.013];
/** Height, half width, half depth: read off a smooth curve through the rows. */
function row(rows: readonly (readonly number[])[], v: number, k: number): number { const x = v * (rows.length - 1), i = Math.min(rows.length - 2, Math.floor(x)), f = x - i, g = (j: number) => rows[Math.min(rows.length - 1, Math.max(0, j))][k], a = g(i - 1), b = g(i), c = g(i + 1), d = g(i + 2); return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a))); }
const near = (x: number, at: number, wide: number) => Math.exp(-(((x - at) / wide) ** 2)), box = (x: number, a: number, b: number, soft: number) => smooth(x, a - soft, a) * (1 - smooth(x, b, b + soft));
const CHEST = [[1.535, 0.058, 0.060], [1.508, 0.088, 0.074], [1.482, 0.146, 0.088], [1.446, 0.196, 0.102], [1.375, 0.200, 0.120], [1.290, 0.184, 0.127], [1.190, 0.163, 0.117], [1.080, 0.150, 0.107], [0.980, 0.156, 0.110], [0.890, 0.164, 0.114]], SLEEVE = [[1.484, 0.000, 0.000], [1.481, 0.030, 0.034], [1.463, 0.052, 0.058], [1.425, 0.064, 0.070], [1.360, 0.066, 0.071], [1.270, 0.064, 0.066], [1.160, 0.058, 0.061], [1.080, 0.056, 0.057], [0.960, 0.049, 0.051], [0.890, 0.046, 0.048], [0.872, 0.044, 0.046]];
const POCKET = (x: number, y: number) => box(Math.abs(x), 0.040, 0.082, 0.004) * box(y, 1.225, 1.318, 0.004);
const COAT: Piece = { nu: 76, nv: 44, on: p => p[1] > 1.18 ? ['spine_02', 'spine_01', smooth(p[1], 1.18, 1.32)] : ['spine_01', 'hips', smooth(p[1], 0.98, 1.12)],
  at(u, v) {
    const a = u * Math.PI * 2, y = row(CHEST, v, 0), rx = row(CHEST, v, 1), rz = row(CHEST, v, 2), c = Math.cos(a), s = Math.sin(a), q = 0.86, x0 = Math.sign(c) * Math.abs(c) ** q, z0 = Math.sign(s) * Math.abs(s) ** q, x = rx * x0, f = s > 0 ? 1 : 0;
    // Cloth hangs from the shoulders and is pulled in under the arms: long soft folds, never the same left and right.
    const sag = 0.0055 * Math.sin(a * 5 + y * 21 + 1.3) * box(y, 1.0, 1.36, 0.1) + 0.0045 * Math.sin(a * 9 - y * 34) * near(y, 1.12, 0.10) + 0.006 * near(Math.sin(x * 38 + y * 46 + 0.6 * Math.sign(x)), 1, 0.45) * box(Math.abs(x), 0.06, 0.2, 0.05) * near(y, 1.385, 0.055);
    const put = f * (0.0035 * box(x, -0.017, 0.017, 0.003) + 0.0045 * POCKET(x, y) + 0.003 * POCKET(x, y) * box(y, 1.292, 1.32, 0.004)), k = 1 + (sag * (1 - 0.8 * f * POCKET(x, y)) + put) / Math.max(0.05, Math.hypot(rx * x0, rz * z0)); return [x * k, y + 0.012 * Math.abs(x0) * near(y, 1.47, 0.05), rz * z0 * k + 0.004];
  },
  dye(_u, _v, p) { const f = p[2] > 0 ? 1 : 0, [x, y] = p; const edge = f * (near(Math.abs(x), 0.018, 0.004) + near(POCKET(x, y), 0.5, 0.35) + POCKET(x, y) * near(y, 1.290, 0.005)), k = 1 - 0.55 * Math.min(1, edge) - 0.35 * smooth(Math.abs(x), 0.14, 0.2) * near(y, 1.36, 0.08); return [[KHAKI[0] * k, KHAKI[1] * k, KHAKI[2] * k], 0.9, KIND.cloth]; } };
const sleeve = (e: 1 | -1): Piece => { const s = e > 0 ? 'l' : 'r'; return { nu: 26, nv: 38, on: p => p[1] > 1.38 ? ['spine_02', `upperArm_${s}`, 0.75 * smooth(p[1], 1.38, 1.47)] : [`upperArm_${s}`, `forearm_${s}`, smooth(p[1], 1.10, 1.19)],
  at(u, v) { const a = u * Math.PI * 2, y = row(SLEEVE, v, 0), c = Math.cos(a), z = Math.sin(a), w = 0.0045 * Math.sin(y * 105 + a * 2 + e) * near(y, 1.15, 0.075) + 0.0035 * Math.sin(y * 62 - a * 3 + e * 2) * box(y, 1.2, 1.42, 0.05) + 0.003 * box(y, 0.88, 0.925, 0.004); return [e * (0.200 - 0.030 * smooth(y, 1.41, 1.484)) + (row(SLEEVE, v, 1) + w) * c, y, (row(SLEEVE, v, 2) + w) * z]; },
  dye(_u, _v, p) { const k = 1 - 0.4 * near(p[1], 0.927, 0.005) - 0.25 * near(p[1], 1.15, 0.02); return [[KHAKI[0] * k, KHAKI[1] * k, KHAKI[2] * k], 0.9, KIND.cloth]; } }; };
/** Folded over the scarf, open in front. */
const COLLAR: Piece = { nu: 60, nv: 10, on: () => ['spine_02', 'neck', 0.6], at(u, v) { const a = Math.PI * (0.5 + 0.13) + u * Math.PI * (2 - 0.26), r = v < 0.4 ? mix(0.064, 0.074, v / 0.4) : mix(0.074, 0.102, (v - 0.4) / 0.6), y = v < 0.4 ? mix(1.500, 1.552, v / 0.4) : mix(1.552, 1.492, (v - 0.4) / 0.6), front = smooth(Math.sin(a), 0.2, 0.95); return [r * 1.04 * Math.cos(a), y - 0.034 * front * (v < 0.4 ? v / 0.4 : 1), r * Math.sin(a) + 0.012 * front]; }, dye: (_u, v) => [[KHAKI[0] * (v > 0.9 ? 0.6 : 1.1), KHAKI[1] * (v > 0.9 ? 0.6 : 1.1), KHAKI[2] * (v > 0.9 ? 0.6 : 1.1)], 0.9, KIND.cloth] };
const SCARF: Piece = { nu: 48, nv: 14, on: () => ['neck', 'spine_02', 0.6], at(u, v) { const a = u * Math.PI * 2, b = v * Math.PI * 2, f = 0.012 + 0.002 * Math.sin(a * 7 + b * 2) + 0.006 * near(Math.cos(a - Math.PI / 2), 1, 0.05), r = 0.060 + f * Math.cos(b); return [r * Math.cos(a), 1.527 + 1.5 * f * Math.sin(b) - 0.016 * Math.sin(a), r * Math.sin(a) + 0.004]; }, dye: () => [GREEN, 0.85, KIND.cloth] };
/** A ranger's hat: the edge rolls, the crown is pinched in four places. Rows are radius and height over the head bone. */
const RIM = [[0.090, 0.200], [0.130, 0.198], [0.172, 0.200], [0.194, 0.205], [0.199, 0.209], [0.194, 0.212], [0.172, 0.207], [0.130, 0.206], [0.106, 0.210], [0.103, 0.222], [0.102, 0.238], [0.098, 0.262], [0.086, 0.296], [0.062, 0.322], [0.030, 0.330], [0.002, 0.326]];
const HAT: Piece = { nu: 60, nv: 40, on: () => ['head', 'head', 1], at(u, v) { const a = u * Math.PI * 2, r0 = row(RIM, v, 0), y = row(RIM, v, 1), out = smooth(r0, 0.105, 0.2) * (v < 0.6 ? 1 : 0), up = smooth(y, 0.245, 0.31), r = r0 * (1 - 0.20 * up * Math.max(0, Math.cos(2 * a)) ** 2 - 0.10 * up * Math.max(0, Math.sin(2 * a)) ** 6 + 0.006 * Math.sin(a * 3 + 1) * out); return [r * Math.cos(a) * 0.96, 1.585 + y + out * (0.011 * Math.cos(2 * a) + 0.003 * Math.sin(a * 5 + 0.7) - 0.006 * Math.sin(a)), r * Math.sin(a)]; },
  dye(_u, v, p) { const y = p[1] - 1.585; return v > 0.52 && y > 0.209 && y < 0.240 ? [STRAP, 0.5, KIND.leather] : [FELT, 0.95, KIND.cloth]; } };
/** What the coat replaces. The world body keeps the squad's own blocks: from ten metres that is exactly the disguise. */
const REPLACED = /_(shell_(spine_0[12]|clavicle_[lr]|upperArm_[lr]|forearm_[lr])|hat_head|neckerchief_neck|backpack_spine_02)/;

/** The squad's clothes on one skeleton. close = with the sewn coat and hat, for a face length away. */
function tailor(suit: THREE.Object3D, close: boolean): THREE.Object3D {
  const bones = JOINTS.map(([n]) => { const b = new THREE.Bone(); b.name = n; return b; }), at = JOINTS.map(() => new THREE.Vector3()), num = (n: string) => JOINTS.findIndex(j => j[0] === n), out = new THREE.Group();
  JOINTS.forEach(([, up, x, y, z], i) => { bones[i].position.set(x, y, z); if (up) { bones[num(up)].add(bones[i]); at[i].copy(at[num(up)]); } else out.add(bones[i]); at[i].add(new THREE.Vector3(x, y, z)); });
  const pos: number[] = [], nor: number[] = [], paint: number[] = [], fin: number[] = [], who: number[] = [], wt: number[] = [], idx: number[] = [], v = new THREE.Vector3();
  const add = (g: THREE.BufferGeometry, m: THREE.Matrix4, joint: number, c: THREE.Color, kind: number, rough: number, metal: number) => {
    const p = g.attributes.position, n = g.attributes.normal, first = pos.length / 3, turn = new THREE.Matrix3().getNormalMatrix(m); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m).add(at[joint]); pos.push(v.x, v.y, v.z); v.fromBufferAttribute(n, i).applyMatrix3(turn).normalize(); nor.push(v.x, v.y, v.z); paint.push(Math.sqrt(c.r) * 255, Math.sqrt(c.g) * 255, Math.sqrt(c.b) * 255, rough * 255); fin.push(metal * 255, 235, kind, 0); who.push(joint, 0, 0, 0); wt.push(255, 0, 0, 0); }
    const k = g.index; for (let i = 0; i < (k ? k.count : p.count); i++) idx.push(first + (k ? k.getX(i) : i)); };
  const sew = ({ nu, nv, at: f, dye, on }: Piece) => {
    const first = pos.length / 3, a = new THREE.Vector3(), b = new THREE.Vector3(), E = 1e-3;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = i / nu, w = j / nv, p = f(u, w), [c, rough, kind] = dye(u, w, p), [n0, n1, k] = on(p, w), w0 = Math.min(w, 1 - E), w1 = Math.max(w, E); a.fromArray(f(u, w0 + E)).sub(v.fromArray(f(u, w1 - E))); b.fromArray(f(u + E, w)).sub(v.fromArray(f(u - E, w))); a.cross(b); if (a.lengthSq() < 1e-16) a.set(0, 1, 0); a.normalize();
      pos.push(...p); nor.push(a.x, a.y, a.z); paint.push(Math.sqrt(c[0]) * 255, Math.sqrt(c[1]) * 255, Math.sqrt(c[2]) * 255, rough * 255); fin.push(0, 245, kind, 0); const k0 = Math.round(k * 255); who.push(num(n0), num(n1), 0, 0); wt.push(k0, 255 - k0, 0, 0);
      if (i < nu && j < nv) { const q = first + j * (nu + 1) + i, d = q + nu + 1; idx.push(q, d, q + 1, q + 1, d, d + 1); }
    } };
  if (close) {
    for (const p of [COAT, sleeve(1), sleeve(-1), COLLAR, SCARF, HAT]) sew(p);
    const stud = (x: number, y: number, z: number, r: number, c: number, kind: number) => { const g = new THREE.SphereGeometry(r, 10, 6); g.scale(1, 1, 0.45); add(g, new THREE.Matrix4().makeTranslation(x, y - at[num('spine_02')].y, z), num('spine_02'), new THREE.Color(c), kind, 0.35, 0); };
    for (const y of [1.44, 1.375, 1.31, 1.245, 1.18]) { let z = 0; for (let j = 0; j < 200; j++) { const p = COAT.at(0.25, j / 200); if (p[1] >= y) z = p[2]; } stud(0, y, z + 0.001, 0.0065, 0x3a2412, KIND.nail); } stud(0.062, 1.352, 0.131, 0.016, 0xb08a3a, KIND.steel);
  }
  suit.updateMatrixWorld(true); suit.traverse(o => {
    const mesh = o as THREE.Mesh; if (!mesh.isMesh || (close && (REPLACED.test(mesh.name) || REPLACED.test(mesh.parent?.name ?? '')))) return; let b: THREE.Object3D | null = o; while (b && num(b.name) < 0) b = b.parent; if (!b) return; const part = `${mesh.name} ${mesh.parent?.name}`, head = b.name === 'head' && !/_hat_/.test(part);
    const mat = mesh.material as THREE.MeshStandardMaterial, c = mat.color.clone().multiplyScalar(0.62), kind = /skin/.test(mat.name) ? KIND.skin : /shoe|brown/.test(mat.name) ? KIND.leather : KIND.cloth; add(mesh.geometry, new THREE.Matrix4().copy(b.matrixWorld).invert().multiply(mesh.matrixWorld), num(head ? 'skull' : b.name), c, kind, 0.75, 0); });
  const lamp = (r0: number, r1: number, l: number, y: number, c: number, metal: number, kind: number) => add(new THREE.CylinderGeometry(r0, r1, l, 10), new THREE.Matrix4().makeTranslation(0, y, 0.035), num('hand_r'), new THREE.Color(c), kind, 0.4, metal); lamp(0.016, 0.016, 0.16, -0.10, 0x2a2b2e, 0.6, KIND.steel); lamp(0.018, 0.028, 0.05, -0.20, 0x303236, 0.6, KIND.steel); lamp(0.024, 0.024, 0.004, -0.227, 0xfff3d6, 0, KIND.nail);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('_paint', new THREE.BufferAttribute(new Uint8Array(paint), 4, true)); g.setAttribute('_finish', new THREE.BufferAttribute(new Uint8Array(fin), 4, true)); g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(who), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(wt), 4, true)); g.setIndex(idx);
  const s = new THREE.SkinnedMesh(g); out.add(s); out.updateMatrixWorld(true); s.bind(new THREE.Skeleton(bones)); return out;
}

/** The beam of a torch that is not there: no light, only the haze in it. */
function beam(): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const g = new THREE.CylinderGeometry(0.03, 2.7, 6.5, 28, 1, true); g.translate(0, -3.25, 0); g.rotateX(-Math.PI / 2);
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uPower: { value: 1 } },
    vertexShader: 'varying float vL; varying vec3 vN; varying vec3 vV; void main() { vL = position.z / 6.5; vec4 p = modelViewMatrix * vec4( position, 1.0 ); vN = normalMatrix * normal; vV = - p.xyz; gl_Position = projectionMatrix * p; }',
    fragmentShader: 'varying float vL; varying vec3 vN; varying vec3 vV; uniform float uPower; void main() { float e = abs( dot( normalize( vN ), normalize( vV ) ) ), f = 1.0 - vL; gl_FragColor = vec4( vec3( 1.0, 0.90, 0.72 ) * uPower * 0.16 * pow( e, 1.6 ) * f * f * smoothstep( 0.0, 0.03, vL ), 1.0 ); }' });
  const b = new THREE.Mesh(g, m); b.name = 'beam'; b.renderOrder = 5; return b;
}

export async function load(): Promise<ArchetypeModel> {
  const [suit, c, man, thing] = await Promise.all([scene('/assets/characters/skins/ranger.glb'), clay(faceUrl, 4), skin(aCol, aNor, aOrm), skin(bCol, bNor, bOrm)]), far = tailor(suit, false), sewn = tailor(suit, true);
  const make = (near: boolean) => {
    const d = dials(), body = SkeletonUtils.clone(near ? sewn : far), p = new Puppet(body), m = bodyMaterial(d, 1), fm = faceMaterial(man, d, thing), f = face(c, near, fm, FACE.scale); clothe(body, m, HIGH, !near); f.position.set(0, FACE.y, FACE.z); p.bone('head').add(f); return { d, body, p, m, fm, f };
  };
  return {
    body(): ArchetypeBody {
      const { d, body, p, m, fm, f } = make(false), root = new THREE.Group(), jaw = new THREE.Object3D(), light = beam(); root.add(body); body.add(light); body.scale.y = TALL; jaw.position.set(0, 0.06, 0.13); p.bone('head').add(jaw); let phase = 0, blend = 0, turn = 0, hunt = 0, back = 0, id = 0;
      return {
        root, mouth: jaw,
        update(pose: MonsterPose, ctx: BodyCtx) {
          const dt = Math.min(0.1, ctx.dt), ease = (r: number) => 1 - Math.exp(-r * dt), s = pose.state, hidden = pose.phase >= 0.5, t = ctx.time + pose.id; if (id !== pose.id) { id = pose.id; turn = hidden ? 0 : 1; hunt = back = blend = 0; }
          turn += ((hidden ? 0 : 1) - turn) * ease(9); hunt += ((!hidden && (s === 'chase' || s === 'windup' || s === 'attack' || s === 'grab') ? 1 : 0) - hunt) * ease(8); back += ((s === 'recoil' ? 1 : 0) - back) * ease(16);
          const v = pose.speed; phase += v * dt * 2.9; blend += (Math.min(1, v / 2.2) - blend) * ease(8); const st = Math.sin(phase), co = Math.cos(phase), g = blend, a = hunt, b = back, hit = s === 'attack' || s === 'windup' ? 1 : 0;
          // It walks as you walk. Only its head never comes upright, and when it has stopped pretending the arms stay where they are.
          p.shift('hips', 0.012 * co * g, -0.03 * Math.abs(st) * g, 0); p.turn('hips', 0.04 * g, 0.12 * st * g, 0); p.turn('spine_01', 0.04 + 0.16 * a - 0.35 * b, -0.06 * st * g, 0); p.turn('spine_02', 0.02 + 0.16 * a - 0.45 * b, -0.10 * st * g, 0.02 * Math.sin(t * 0.9)); p.turn('neck', -0.10 * a, 0, -TILT * 0.4); p.turn('head', -0.10 * a - 0.5 * b, 0.05 * Math.sin(t * 0.37), -TILT * 0.6 + 0.35 * b * Math.sin(t * 23));
          for (const [k, e] of [['l', 1], ['r', -1]] as const) { const w = st * e; p.turn(`thigh_${k}`, -0.55 * w * g, 0, e * 0.02); p.turn(`shin_${k}`, 0.12 * g + 0.75 * Math.max(0, co * e) * g, 0, 0); p.turn(`foot_${k}`, 0.12 * w * g, 0, 0); }
          p.turn('upperArm_l', mix(0.35 * st * g, -0.15 - 1.2 * hit, a) - 0.3 * b, 0, mix(0.08, 0.16, a) + 1.0 * b); p.turn('forearm_l', mix(-0.25 - 0.2 * g, -0.15 - 0.4 * hit, a), 0, 0); p.turn('upperArm_r', mix(-0.35 + 0.05 * st * g, -0.05 - 1.4 * hit, a) - 0.3 * b, 0, mix(-0.10, -0.16, a) - 1.0 * b); p.turn('forearm_r', mix(-1.18, -0.12 - 0.5 * hit, a), 0, 0);
          const off = turn > 0.04; f.visible = off; p.bone('skull').scale.setScalar(off ? 0.0001 : 1); d.turn.value = turn; mouth(f, off ? Math.min(1, Math.max(0.42 + 0.06 * Math.sin(t * 1.3), pose.voice, 0.75 * a, b, hit) * turn) : 0);
          const on = (1 - turn) * (1 - b); light.visible = on > 0.02; if (light.visible) { light.material.uniforms.uPower.value = on * (0.94 + 0.06 * Math.sin(t * 11)); light.position.set(-0.23, 1.16 - 0.02 * Math.abs(st) * g, 0.50); light.rotation.set(0.10 + 0.03 * Math.sin(phase * 2) * g + 0.02 * Math.sin(t * 0.7), 0.05 * st * g + 0.10 * Math.sin(t * 0.31), 0); }
        },
        dispose() { m.dispose(); fm.dispose(); light.geometry.dispose(); light.material.dispose(); },
      };
    },
    close() { const { d, body, p, f } = make(true), g = new THREE.Group(); g.add(body); body.traverse(o => { o.frustumCulled = false; }); p.bone('skull').scale.setScalar(0.0001); g.userData = { puppet: p, face: f, dials: d, nose: new THREE.Vector3(0, FACE.y - 0.01, FACE.z + 0.096 * FACE.scale) } satisfies Near; return g; },
  };
}
