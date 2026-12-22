// Two bodies, one back. Both poses are laid over whatever the controller plays, in the frame of the person who walks:
// +X left, +Y up, +Z forward, feet at zero. Rest rotations are identity, so a hanging limb points along -Y.
import * as THREE from 'three';

type Touch = (name: string) => THREE.Object3D;
const _q = new THREE.Quaternion(), _p = new THREE.Quaternion(), _r = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), DOWN = new THREE.Vector3(0, -1, 0);

const turn = (o: THREE.Object3D, k: number, x: number, y = 0, z = 0) => { o.quaternion.slerp(_q.setFromEuler(_e.set(x, y, z, 'YXZ')), k); o.updateMatrixWorld(true); };
const nudge = (o: THREE.Object3D, x: number, y = 0, z = 0) => { o.quaternion.multiply(_q.setFromEuler(_e.set(x, y, z, 'YXZ'))); o.updateMatrixWorld(true); };
/** Points a limb along a direction given in the root's frame, whatever the spine above it does. */
function point(root: THREE.Object3D, o: THREE.Object3D, k: number, x: number, y: number, z: number) {
  _p.copy(o.parent!.getWorldQuaternion(_r)).invert().multiply(root.getWorldQuaternion(_r)); _q.setFromUnitVectors(DOWN, _v.set(x, y, z).normalize()).premultiply(_p); o.quaternion.slerp(_q, k); o.updateMatrixWorld(true);
}

/** Bent under the weight, left arm hooked round what hangs over the shoulder. The right arm keeps the pistol where it was. */
export function holdRider(root: THREE.Object3D, touch: Touch, k: number, t: number) {
  const breath = Math.sin(t * 3.1) * 0.02, lean = (0.44 + breath) * k;
  nudge(touch('spine_01'), lean * 0.55, 0, 0.05 * k); nudge(touch('spine_02'), lean * 0.45);
  nudge(touch('clavicle_r'), -lean); nudge(touch('head'), -lean * 0.72, 0, 0.16 * k);
  point(root, touch('upperArm_l'), k, 0.62, -0.74, 0.30); point(root, touch('forearm_l'), k, -0.72, 0.18, 0.66); turn(touch('hand_l'), k, 0, 0, 0);
}

/** `limp` 1: a dead weight, head and arms over the carrier's shoulder. 0: a passenger who grips with the knees and aims by `look`. */
export function ride(root: THREE.Object3D, touch: Touch, k: number, limp: number, look: number, t: number) {
  const mix = (a: number, c: number) => a + (c - a) * limp, sway = Math.sin(t * 2.3) * 0.05;
  // The hips end up on the carrier's back, whatever height the clip underneath holds them at. A dead weight slides to the left, away from the pistol.
  const hips = touch('hips'), h = hips.position; root.position.set((mix(-0.12, 0.12) - h.x) * k, (mix(1.31, 1.20) - h.y) * k, (mix(-0.30, -0.27) - h.z) * k); root.updateMatrixWorld(true);
  turn(hips, k, mix(0.16, 0.50), 0, mix(0, -0.12));
  for (const s of ['l', 'r'] as const) {
    const o = s === 'l' ? 1 : -1;
    point(root, touch(`thigh_${s}`), k, o * mix(0.62, 0.36), mix(-0.60, -0.92), mix(0.66, 0.24)); point(root, touch(`shin_${s}`), k, o * mix(-0.10, 0.06), mix(-0.97, -0.96), mix(0.02, -0.30) + sway * o * limp); turn(touch(`foot_${s}`), k, mix(0.1, 0.7));
  }
  // Alert: the controller's own weapon pose on a chest that turns as far as a chest can.
  const aim = THREE.MathUtils.clamp(look, -1.25, 1.25) * (1 - limp) * k;
  turn(touch('spine_01'), k, mix(-0.10, 0.06), aim * 0.45); if (limp < 1) nudge(touch('spine_02'), 0, aim * 0.55); if (limp > 0) turn(touch('spine_02'), limp * k, 0.14, 0, -0.06);
  if (limp > 0) {
    const w = limp * k; turn(touch('neck'), w, 0.36, 0, -0.34); turn(touch('head'), w, 0.44, 0.20, -0.36 + sway * 0.6);
    for (const s of ['l', 'r'] as const) {
      const o = s === 'l' ? 1 : -1; turn(touch(`clavicle_${s}`), w, 0);
      point(root, touch(`upperArm_${s}`), w, o * -0.12, -0.10, 1); point(root, touch(`forearm_${s}`), w, o * -0.16, -0.95, 0.22 + sway); turn(touch(`hand_${s}`), w, 0.2);
    }
  }
}
