// The night guard. He died in this uniform, and only the cameras still see him: he is in the scene for the length of one security picture and for no eye.
import * as THREE from 'three';
import type { Make } from '../../horror/events/types';
import { baked, plain, type Part } from '../ward';

/** Seconds until he looks at you, once he has begun to turn. */
const TURN = 2.6, NECK = 1.56;
const M = (x: number, y: number, z: number, pitch = 0, roll = 0, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, 0, roll)), new THREE.Vector3(sx, sy, sz));
const SKIN = [0.74, 0.78, 0.70] as const, CLOTH = [0.15, 0.17, 0.20] as const, DARK = [0.05, 0.055, 0.06] as const, BRASS = [0.95, 0.88, 0.62] as const, SHIRT = [0.62, 0.64, 0.60] as const, HOLE = [0.012, 0.013, 0.014] as const;
const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z), tube = (a: number, b: number, l: number) => new THREE.CylinderGeometry(a, b, l, 9), ball = (r: number) => new THREE.SphereGeometry(r, 12, 9);

/** He faces +Z, feet on the ground. The jacket is a size too large by now. */
function body(): THREE.BufferGeometry {
  const p: Part[] = [{ g: tube(0.20, 0.235, 0.62), m: M(0, 1.17, 0, 0, 0, 1, 1, 0.62), c: CLOTH }, { g: box(0.44, 0.09, 0.2), m: M(0, 1.455, 0), c: CLOTH }, { g: tube(0.05, 0.06, 0.14), m: M(0, 1.53, 0), c: SKIN }, { g: box(0.13, 0.17, 0.02), m: M(0, 1.4, 0.115, -0.1), c: SHIRT }, { g: box(0.036, 0.3, 0.022), m: M(0, 1.33, 0.13, -0.05), c: DARK }, { g: box(0.40, 0.05, 0.27), m: M(0, 0.93, 0), c: DARK }, { g: box(0.05, 0.045, 0.01), m: M(0, 0.93, 0.14), c: BRASS }, { g: box(0.055, 0.065, 0.012), m: M(0.115, 1.35, 0.137), c: BRASS }];
  for (const y of [1.02, 1.11, 1.2]) p.push({ g: ball(0.012), m: M(0.055, y, 0.148), c: BRASS });
  for (const s of [-1, 1]) p.push({ g: tube(0.055, 0.045, 0.6), m: M(s * 0.255, 1.17, 0.01, -0.06, s * 0.09), c: CLOTH }, { g: ball(0.045), m: M(s * 0.285, 0.83, 0.03, 0, 0, 0.8, 1.7, 0.6), c: SKIN }, { g: tube(0.085, 0.07, 0.86), m: M(s * 0.1, 0.49, 0), c: CLOTH }, { g: box(0.1, 0.08, 0.27), m: M(s * 0.105, 0.04, 0.05), c: DARK }, { g: box(0.09, 0.012, 0.08), m: M(s * 0.19, 1.507, 0), c: BRASS });
  p.push({ g: tube(0.018, 0.018, 0.26), m: M(-0.3, 0.76, 0.1, 1.25), c: DARK }); return baked(p); // the lamp in his hand has been out for years
}
function head(): THREE.BufferGeometry {
  const p: Part[] = [{ g: ball(0.105), m: M(0, 0.13, 0.01, 0, 0, 0.88, 1.22, 1), c: SKIN }, { g: box(0.028, 0.05, 0.035), m: M(0, 0.12, 0.112), c: SKIN }, { g: box(0.07, 0.009, 0.01), m: M(0, 0.055, 0.1), c: HOLE }, { g: tube(0.14, 0.11, 0.07), m: M(0, 0.235, 0), c: CLOTH }, { g: tube(0.112, 0.112, 0.03), m: M(0, 0.195, 0), c: DARK }, { g: box(0.17, 0.01, 0.08), m: M(0, 0.182, 0.125, 0.25), c: DARK }, { g: box(0.04, 0.04, 0.01), m: M(0, 0.235, 0.128), c: BRASS }];
  for (const s of [-1, 1]) p.push({ g: ball(0.026), m: M(s * 0.038, 0.14, 0.092, 0, 0, 1, 0.8, 0.6), c: HOLE }); return baked(p);
}
function glint(): THREE.BufferGeometry { return baked([-1, 1].map(s => ({ g: ball(0.0085), m: M(s * 0.038, 0.142, 0.112), c: [3.4, 3.6, 3.0] as const, flat: true }))); }

export const make: Make = stage => {
  const root = new THREE.Group(), face = new THREE.Group(), eyes = new THREE.Mesh(glint(), plain); root.name = 'night_guard'; root.visible = false; face.position.y = NECK; face.rotation.order = 'YXZ'; face.add(new THREE.Mesh(head(), plain), eyes); root.add(new THREE.Mesh(body(), plain), face); stage.scene.add(root);
  let cam = 0, k = 0; const lens = new THREE.Vector3(), _v = new THREE.Vector3();
  return {
    clear() { cam = 0; k = 0; root.visible = false; },
    update(dt) {
      const s = stage.shift, w = stage.world; if (!s || !w || !s.guard_cam) { cam = 0; k = 0; return; }
      const fresh = s.guard_cam !== cam; if (fresh) { cam = s.guard_cam; k = 0; const l = w.landmarks.find(l => l.key === `cam_${String(cam).padStart(2, '0')}`); if (l) lens.fromArray(l.p); }
      _v.fromArray(s.guard_p); if (fresh || root.position.distanceToSquared(_v) > 9) { root.position.copy(_v); root.rotation.y = s.guard_yaw; } else { const e = 1 - Math.exp(-6 * dt), d = s.guard_yaw - root.rotation.y; root.position.lerp(_v, e); root.rotation.y += Math.atan2(Math.sin(d), Math.cos(d)) * (1 - Math.exp(-1.6 * dt)); }
      k = THREE.MathUtils.clamp(k + (s.guard_looks ? dt : -dt) / TURN, 0, 1); const e = k * k * (3 - 2 * k);
      // A neck goes further than it should, but not all the way round.
      _v.copy(lens).sub(root.position); const yaw = Math.atan2(_v.x, _v.z) - root.rotation.y, turn = THREE.MathUtils.clamp(Math.atan2(Math.sin(yaw), Math.cos(yaw)), -1.9, 1.9), up = Math.atan2(_v.y - NECK - 0.14, Math.hypot(_v.x, _v.z));
      face.rotation.set(0.12 + (-up - 0.12) * e, turn * e, (1 - e) * 0.07); eyes.visible = k > 0.7;
    },
    lens(feed, of) { root.visible = feed && of === cam && cam > 0 && stage.world?.map_id === 'st_jude'; if (root.visible) root.updateMatrixWorld(true); }, // the picture updates no matrices of its own
  };
};
