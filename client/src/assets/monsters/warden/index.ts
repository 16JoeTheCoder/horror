// The Warden: 2.6 m of man, an apron, a grate welded over his face and a chain with a bone saw at the end of it that follows him over the
// floor. The chain is two bones pulled along like a rope; where it scrapes there are sparks.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { ArchetypeBody, ArchetypeModel, BodyCtx } from '../../../horror/types';
import type { MonsterPose } from '../../../net/MonsterPose';
import { type Near, Puppet, bodyMaterial, clay, clothe, dials, dice, face, faceMaterial, mix, mouth, scene, sizeOf, skin, smooth } from '../hollow/kit';
import bodyUrl from './body.glb?url';
import faceUrl from './face.glb?url';
import colUrl from './a_col.webp?url';
import norUrl from './a_nor.webp?url';
import ormUrl from './a_orm.webp?url';

const HIGH = 2.6, SPARKS = 48, HANG = 0.4, TRAIL = 1.2;
/** Sparks: additive points, one draw call, the same few for ever. Shared look, own places. */
export function sparks(n: number, px: number): THREE.Points {
  const g = new THREE.BufferGeometry(), at = new THREE.BufferAttribute(new Float32Array(n * 3), 3), col = new THREE.BufferAttribute(new Float32Array(n * 3), 3); at.setUsage(THREE.DynamicDrawUsage); col.setUsage(THREE.DynamicDrawUsage); g.setAttribute('position', at); g.setAttribute('color', col); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 4);
  const p = new THREE.Points(g, new THREE.PointsMaterial({ size: px, vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false })); p.name = 'sparks'; p.frustumCulled = false; return p;
}
/** Colour of iron `t` 0..1 into its cooling, times how bright. */
export function ember(c: THREE.BufferAttribute, i: number, t: number, v: number): void { const k = v * (1 - t) * (1 - t); c.setXYZ(i, 3.2 * k, 1.7 * k * (1 - 0.6 * t), 0.6 * k * (1 - t) * (1 - t)); }

export async function load(): Promise<ArchetypeModel> {
  const [src, c, look] = await Promise.all([scene(bodyUrl), clay(faceUrl, 4), skin(colUrl, norUrl, ormUrl)]), size = sizeOf(src);
  const make = (near: boolean) => {
    const d = dials(), body = SkeletonUtils.clone(src), p = new Puppet(body), m = bodyMaterial(d, size), fm = faceMaterial(look, d), f = face(c, near, fm, 1.5); clothe(body, m, HIGH, !near); f.position.set(0, 0.262, 0.012); p.bone('head').add(f); return { d, body, p, m, fm, f };
  };
  return {
    body(): ArchetypeBody {
      const { body, p, m, fm, f } = make(false), root = new THREE.Group(), jaw = new THREE.Object3D(), fly = sparks(SPARKS, 0.022); root.add(body, fly); jaw.position.set(0, 0.17, 0.16); p.bone('head').add(jaw);
      const at = fly.geometry.attributes.position as THREE.BufferAttribute, col = fly.geometry.attributes.color as THREE.BufferAttribute, vel = new Float32Array(SPARKS * 3), age = new Float32Array(SPARKS).fill(9), hand = new THREE.Vector3(), drag = new THREE.Vector3(), end = new THREE.Vector3(), was = new THREE.Vector3(); let phase = 0, blend = 0, id = 0, open = 0, knees = 0, swing = 0, next = 0;
      const local = (v: THREE.Vector3) => { const x = v.x - root.position.x, z = v.z - root.position.z, a = root.rotation.y, s = Math.sin(a), cs = Math.cos(a); return [x * cs - z * s, x * s + z * cs] as const; };
      return {
        root, mouth: jaw,
        update(pose: MonsterPose, ctx: BodyCtx) {
          const dt = Math.min(0.1, ctx.dt), s = pose.state, ease = (r: number) => 1 - Math.exp(-r * dt), fresh = id !== pose.id; if (fresh) { id = pose.id; phase = blend = knees = swing = open = 0; age.fill(9); }
          // Two steps to 1.9 m: he does not hurry, the ground does. A little limp on the left.
          const v = pose.speed; phase += v * dt * Math.PI / 0.95; blend += ((v > 0.15 ? Math.min(1, 0.35 + v / 3) : 0) - blend) * ease(6); const st = Math.sin(phase), co = Math.cos(phase), breath = Math.sin(ctx.time * 1.5 + id), g = blend;
          const down = s === 'recoil' ? smooth(pose.state_t, 0, 0.55) * (1 - smooth(pose.state_t, 3.3, 4)) : 0; knees += (down - knees) * ease(12); const want = s === 'attack' || s === 'grab' ? 1 : s === 'windup' ? 0.75 : s === 'chase' ? 0.18 : 0; swing += (want - swing) * ease(s === 'attack' ? 22 : 7); open += (Math.max(pose.voice, s === 'recoil' ? 1 : s === 'attack' ? 1 : s === 'windup' ? 0.6 : s === 'chase' ? 0.15 + 0.1 * breath : 0) - open) * ease(14);
          const k = knees, w = swing, hit = s === 'attack' ? smooth(pose.state_t, 0, 0.16) : 0, shake = k * Math.sin(ctx.time * 31) * 0.03;
          p.shift('hips', 0.030 * co * g, -0.045 * Math.abs(st) * g - 0.58 * k + 0.006 * breath, 0.04 * g); p.turn('hips', 0.05 * g, 0.10 * st * g, 0.045 * co * g);
          p.turn('spine_02', 0.10 + 0.08 * g + 0.012 * breath - 0.55 * k + 0.35 * hit - 0.12 * w * (1 - hit), -0.16 * st * g, -0.05 * co * g + shake); p.turn('head', -0.04 - 0.10 * g - 0.62 * k + 0.10 * hit, 0.10 * Math.sin(ctx.time * 0.41 + id) * (1 - w), 0.10 * Math.sin(ctx.time * 0.27) + shake * 2);
          for (const [sd, e] of [['l', 1], ['r', -1]] as const) {
            const step = st * e, lift = Math.max(0, co * e), limp = e > 0 ? 0.8 : 1; p.turn(`thigh_${sd}`, mix(-0.50 * step * g * limp, -0.12, k), 0, e * (0.03 + 0.14 * k)); p.turn(`shin_${sd}`, mix(0.10 * g + 0.62 * lift * g * limp, 1.72, k), 0, 0);
            const raise = 1.95 - 1.25 * hit; // both hands go up, then they come down on you
            p.turn(`upperArm_${sd}`, mix(mix((e > 0 ? 0.40 : 0.12) * step * g - 0.06, -raise, w), 0.55, k), 0, e * (0.10 + 0.10 * w + 0.75 * k)); p.turn(`forearm_${sd}`, mix(mix(-0.28 - 0.12 * g, -0.75 + 0.35 * hit, w), -1.25, k), 0, 0); p.turn(`hand_${sd}`, 0.1 * w, 0, e * 0.06);
          }
          mouth(f, open);
          // The chain: from the right fist to the floor behind him, then along it.
          root.updateMatrixWorld(true); p.bone('hand_r').getWorldPosition(hand); hand.y -= 0.06 * Math.max(0, 1 - w); if (fresh || Math.hypot(hand.x - drag.x, hand.z - drag.z) > 5) { drag.set(hand.x - Math.sin(root.rotation.y) * HANG, 0, hand.z - Math.cos(root.rotation.y) * HANG); end.set(hand.x - Math.sin(root.rotation.y) * (HANG + TRAIL), 0, hand.z - Math.cos(root.rotation.y) * (HANG + TRAIL)); }
          was.copy(drag); const pull = (a: THREE.Vector3, b: THREE.Vector3, l: number) => { const x = a.x - b.x, z = a.z - b.z, q = Math.hypot(x, z); if (q > l) { a.x = b.x + x / q * l; a.z = b.z + z / q * l; } }; pull(drag, hand, HANG); pull(end, drag, TRAIL);
          const [hx, hz] = local(hand), [dx, dz] = local(drag), [ex, ez] = local(end), hy = Math.max(0.2, hand.y - root.position.y), c1 = p.bone('chain_1'), c2 = p.bone('chain_2'), fall = Math.hypot(dx - hx, dz - hz), len = Math.hypot(fall, hy); c1.position.set(hx, hy, hz); c1.rotation.set(0, Math.atan2(dx - hx, dz - hz), 0, 'YXZ'); c1.rotation.x = -Math.atan2(fall, hy); c1.scale.set(1, len / 0.88, 1); c2.position.set(dx, 0.02, dz); c2.rotation.y = Math.atan2(dx - ex, dz - ez);
          const rub = Math.hypot(drag.x - was.x, drag.z - was.z) / Math.max(dt, 1e-3); next -= dt * Math.min(5, rub) * 11;
          for (let i = 0; i < SPARKS; i++) {
            age[i] += dt * 2.6; if (age[i] >= 1) { if (next < 0 && rub > 0.25) { next++; const q = Math.random(), a = Math.random() * 6.283, b = 0.3 + Math.random() * 1.1; age[i] = 0; at.setXYZ(i, mix(dx, ex, q), 0.02, mix(dz, ez, q)); vel[i * 3] = Math.cos(a) * b * 0.7; vel[i * 3 + 1] = 0.5 + Math.random() * 1.5; vel[i * 3 + 2] = Math.sin(a) * b * 0.7; } else { col.setXYZ(i, 0, 0, 0); continue; } }
            vel[i * 3 + 1] -= 7 * dt; const y = at.getY(i) + vel[i * 3 + 1] * dt; if (y < 0.01) vel[i * 3 + 1] *= -0.35; at.setXYZ(i, at.getX(i) + vel[i * 3] * dt, Math.max(0.01, y), at.getZ(i) + vel[i * 3 + 2] * dt); ember(col, i, age[i], (ctx.gentle ? 0.4 : 1) * (0.5 + 0.5 * dice(i)));
          }
          at.needsUpdate = col.needsUpdate = true;
        },
        dispose() { m.dispose(); fm.dispose(); fly.geometry.dispose(); (fly.material as THREE.Material).dispose(); },
      };
    },
    close() {
      const { body, p, f, d } = make(true), g = new THREE.Group(), fly = sparks(150, 0.026); g.add(body, fly); body.traverse(o => { o.frustumCulled = false; }); for (const n of ['chain_1', 'chain_2']) p.bone(n).scale.setScalar(0); // it has both hands full of you
      g.userData = { puppet: p, face: f, sparks: fly, dials: d, nose: new THREE.Vector3(0, 0.262, 0.012 + 0.100 * 1.5) } satisfies Near; return g;
    },
  };
}
