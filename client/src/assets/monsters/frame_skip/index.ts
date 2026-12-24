// The Frame-Skip: rags, long hands and a plaster mask that are only ever somewhere, never on the way there. Its picture changes four
// times a second, the place it stands included, while everything around it runs on. Twelve metres off an eye loses it; a camera does not.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { ArchetypeBody, ArchetypeModel, BodyCtx } from '../../../horror/types';
import type { MonsterPose } from '../../../net/MonsterPose';
import { type Near, Puppet, bodyMaterial, clay, clothe, dials, dice, face, faceMaterial, mouth, scene, sizeOf, skin, smooth } from '../hollow/kit';
import bodyUrl from './body.glb?url';
import faceUrl from './face.glb?url';
import colUrl from './a_col.webp?url';
import norUrl from './a_nor.webp?url';
import ormUrl from './a_orm.webp?url';

/** Seconds a picture stands. */
export const STEP = 0.25;
/** Metres: until here an eye sees all of it, from there on only a smear. */
const CLEAR = 9.5, LOST = 12.5, SMEAR = 0.13;
const HIGH = 2.1;

/** One picture out of an endless roll. reach 0..1 = how much it wants you, open 0..1 = the mouth, hurt = thrown back. */
export function strike(p: Puppet, mask: THREE.Mesh, n: number, reach: number, open: number, hurt: boolean, walk: number): void {
  const d = (k: number) => dice(n * 7.3 + k) * 2 - 1, r = reach, f = walk ? (n & 1 ? 1 : -1) * walk : 0;
  p.turn('hips', 0.04 * d(1), 0.22 * d(2) * (1 - r), 0.07 * d(3)); p.shift('hips', 0.05 * d(4), -0.03 * dice(n) - 0.05 * walk, 0);
  p.turn('spine_02', hurt ? -0.75 + 0.15 * d(5) : 0.10 + 0.20 * r + 0.10 * d(5), 0.25 * d(6), 0.14 * d(7));
  // The head is never where the last picture had it, and never upright.
  p.turn('head', hurt ? -0.7 : -0.12 - 0.12 * r + 0.16 * d(8), 0.35 * d(9) * (1 - 0.7 * r), hurt ? 0.5 * d(10) : (d(10) > 0 ? 1 : -1) * (0.22 + 0.38 * dice(n + 0.5)));
  for (const [s, k] of [['l', 1], ['r', -1]] as const) {
    const up = hurt ? 0.4 + 0.5 * dice(n + k) : r * (1.05 + 0.5 * d(11 + k)), out = hurt ? 1.1 + 0.4 * d(12 + k) : 0.10 + 0.22 * dice(n * 3 + k) + 0.25 * r * dice(n + 3 * k);
    p.turn(`upperArm_${s}`, hurt ? up : -up - 0.12 * f * k, 0.3 * d(13 + k), k * out); p.turn(`forearm_${s}`, -(0.15 + 0.35 * dice(n * 5 + k)) - 0.9 * r * dice(n * 2 + k) - (hurt ? 0.8 : 0), 0, k * 0.1 * d(14 + k)); p.turn(`hand_${s}`, 0.35 * d(15 + k) + 0.5 * r, k * -0.4 * r, k * 0.25 * d(16 + k));
    p.turn(`thigh_${s}`, -0.42 * f * k, 0, k * 0.03); p.turn(`shin_${s}`, 0.35 * Math.max(0, f * k) + 0.08, 0, 0);
  }
  mouth(mask, open);
}

export async function load(): Promise<ArchetypeModel> {
  const [src, c, look] = await Promise.all([scene(bodyUrl), clay(faceUrl, 4), skin(colUrl, norUrl, ormUrl)]), size = sizeOf(src);
  const make = (near: boolean) => {
    const d = dials(), body = SkeletonUtils.clone(src), p = new Puppet(body), m = bodyMaterial(d, size), fm = faceMaterial(look, d), mask = face(c, near, fm, 1.24); clothe(body, m, HIGH, !near); mask.position.set(0, 0.205, 0.046); p.bone('head').add(mask); return { d, body, p, m, fm, mask };
  };
  return {
    body(): ArchetypeBody {
      const { d, body, p, m, fm, mask } = make(false), root = new THREE.Group(), held = new THREE.Group(), jaw = new THREE.Object3D(); root.add(held); held.add(body); jaw.position.set(0, 0.12, 0.14); p.bone('head').add(jaw);
      const at = new THREE.Vector3(); let yaw = 0, tick = -1, id = 0, far = 1; root.userData.stepped = 0;
      return {
        root, mouth: jaw,
        update(pose: MonsterPose, ctx: BodyCtx) {
          const now = Math.floor(ctx.time / STEP + dice(pose.id)); if (now !== tick || pose.id !== id) {
            const fresh = pose.id !== id || now - tick > 4; tick = now; id = pose.id; at.copy(root.position); yaw = root.rotation.y; root.userData.stepped = performance.now();
            const s = pose.state, near = Math.hypot(ctx.eye.x - at.x, ctx.eye.z - at.z), hunts = s === 'chase' || s === 'windup' || s === 'attack' || s === 'grab', reach = s === 'attack' || s === 'grab' ? 1 : s === 'windup' ? 0.9 : hunts ? 0.35 + 0.5 * smooth(9 - near, 0, 7) : 0;
            strike(p, mask, now + pose.id * 31, reach, s === 'recoil' ? 1 : Math.max(pose.voice, s === 'attack' || s === 'grab' ? 1 : hunts ? 0.35 * dice(now) : 0), s === 'recoil', pose.speed > 0.3 && !fresh ? Math.min(1, pose.speed / 3) : 0); d.tick.value = now % 97;
          }
          // Haunters.ts moves the root every frame. What is seen stays where the last picture was taken.
          const x = at.x - root.position.x, z = at.z - root.position.z, a = root.rotation.y, sn = Math.sin(a), cs = Math.cos(a); held.position.set(x * cs - z * sn, at.y - root.position.y, x * sn + z * cs); held.rotation.y = yaw - a;
          far = 1 - (1 - SMEAR) * smooth(Math.hypot(ctx.eye.x - at.x, ctx.eye.y - at.y - 1.5, ctx.eye.z - at.z), CLEAR, LOST); d.fade.value = far;
        },
        lens(feed: boolean) { d.fade.value = feed ? 1 : far; },
        dispose() { m.dispose(); fm.dispose(); },
      };
    },
    close() { const { body, p, mask, d } = make(true), g = new THREE.Group(); g.add(body); g.userData = { puppet: p, face: mask, dials: d, nose: new THREE.Vector3(0, 0.205 - 0.02 * 1.24, 0.046 + 0.0995 * 1.24) } satisfies Near; body.traverse(o => { o.frustumCulled = false; }); return g; },
  };
}
