// The Hollow: one of you, too tall, head on one side, a torch in the hand and not a single footstep. The clothes are the squad's own
// (the ranger's skin, read from the public folder, put on one skeleton in one draw call). Under the hat is a second face.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { ArchetypeBody, ArchetypeModel, BodyCtx } from '../../../horror/types';
import type { MonsterPose } from '../../../net/MonsterPose';
import { KIND, type Near, Puppet, bodyMaterial, clay, clothe, dials, face, faceMaterial, mix, mouth, scene, skin } from './kit';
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

/** The squad's clothes on one skeleton. */
function tailor(suit: THREE.Object3D): THREE.Object3D {
  const bones = JOINTS.map(([n]) => { const b = new THREE.Bone(); b.name = n; return b; }), at = JOINTS.map(() => new THREE.Vector3()), num = (n: string) => JOINTS.findIndex(j => j[0] === n), out = new THREE.Group();
  JOINTS.forEach(([, up, x, y, z], i) => { bones[i].position.set(x, y, z); if (up) { bones[num(up)].add(bones[i]); at[i].copy(at[num(up)]); } else out.add(bones[i]); at[i].add(new THREE.Vector3(x, y, z)); });
  const pos: number[] = [], nor: number[] = [], paint: number[] = [], fin: number[] = [], who: number[] = [], wt: number[] = [], idx: number[] = [], v = new THREE.Vector3();
  const add = (g: THREE.BufferGeometry, m: THREE.Matrix4, joint: number, c: THREE.Color, kind: number, rough: number, metal: number) => {
    const p = g.attributes.position, n = g.attributes.normal, first = pos.length / 3, turn = new THREE.Matrix3().getNormalMatrix(m); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m).add(at[joint]); pos.push(v.x, v.y, v.z); v.fromBufferAttribute(n, i).applyMatrix3(turn).normalize(); nor.push(v.x, v.y, v.z); paint.push(Math.sqrt(c.r) * 255, Math.sqrt(c.g) * 255, Math.sqrt(c.b) * 255, rough * 255); fin.push(metal * 255, 235, kind, 0); who.push(joint, 0, 0, 0); wt.push(255, 0, 0, 0); }
    const k = g.index; for (let i = 0; i < (k ? k.count : p.count); i++) idx.push(first + (k ? k.getX(i) : i)); };
  suit.updateMatrixWorld(true); suit.traverse(o => {
    const mesh = o as THREE.Mesh; if (!mesh.isMesh) return; let b: THREE.Object3D | null = o; while (b && num(b.name) < 0) b = b.parent; if (!b) return; const part = `${mesh.name} ${mesh.parent?.name}`, head = b.name === 'head' && !/_hat_/.test(part);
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
  const [suit, c, man, thing] = await Promise.all([scene('/assets/characters/skins/ranger.glb'), clay(faceUrl, 4), skin(aCol, aNor, aOrm), skin(bCol, bNor, bOrm)]), src = tailor(suit);
  const make = (near: boolean) => {
    const d = dials(), body = SkeletonUtils.clone(src), p = new Puppet(body), m = bodyMaterial(d, 1), fm = faceMaterial(man, d, thing), f = face(c, near, fm, FACE.scale); clothe(body, m, HIGH, !near); f.position.set(0, FACE.y, FACE.z); p.bone('head').add(f); return { d, body, p, m, fm, f };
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
