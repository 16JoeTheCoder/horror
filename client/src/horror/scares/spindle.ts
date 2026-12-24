// The Spindle in your face: two hands take hold of the edges of the picture, and what they belong to hangs its head in from above.
import * as THREE from 'three';
import { luck, smooth, snap, type Figure } from '../../assets/monsters/confessor/kit';
import type { ScareScript } from '../types';

const HEAD = 2.9, HAND = 2.0, { lerp } = THREE.MathUtils, FINGERS = ['a', 'b', 'c'] as const;
export const scare: ScareScript = {
  id: 'spindle', ms: 820,
  build(model) {
    const near = model.close(), f = near.userData.figure as Figure, b = f.bones, root = new THREE.Group(); root.add(near); b.neck.scale.setScalar(HEAD); for (const s of ['L', 'R']) { b[`hand${s}`].rotation.order = 'ZYX'; b[`hand${s}`].scale.setScalar(HAND); }
    return {
      root,
      at(ms, view, gentle, seed) {
        const t = ms / 1000, live = gentle ? 0.25 : 1, side = luck(seed) < 0.5 ? -1 : 1, drop = snap(118, 262, ms), crack = snap(232, 266, ms), wide = snap(262, 330, ms), gone = smooth(570, 740, ms), up = gone * gone, rage = wide * (1 - gone);
        // 22 times a second, like its teeth in the sound.
        const chatter = Math.sin(t * 6.2832 * 22) * live * rage, buzz = (a: number) => Math.sin(t * a + seed) * live * rage, peak = smooth(270, 460, ms);
        // Upside down: the neck comes in from above. First it hangs askew, then it snaps straight.
        const roll = Math.PI + side * (0.95 * (1 - crack) - 0.10 * crack - 0.12 * peak) + 0.03 * buzz(97), y = lerp(1.5, -0.045, drop) + 0.030 * peak + 0.008 * buzz(171) + 2.3 * up, z = lerp(-1.15, -0.76, drop) + 0.055 * peak - 0.25 * up; root.visible = true;
        // The bone that is moved is the root of the neck, 0.62 above the face; what turns is the face, so the neck is laid out from it.
        const hx = side * 0.02 * peak + 0.005 * buzz(143), n = f.rest.neck2.length() + f.rest.head.length(); b.neck.position.set(hx - Math.sin(roll) * -n * HEAD * 0.35, y + n * HEAD * 0.985, z - 0.10); b.neck.rotation.set(0, 0, Math.PI); b.neck2.rotation.set(0.10 * (1 - crack), 0, (roll - Math.PI) * 0.45); b.head.rotation.set(lerp(0.55, -0.02, crack) + 0.06 * buzz(113), side * 0.10 * peak + 0.03 * buzz(61), (roll - Math.PI) * 0.55);
        const open = 0.06 + 0.42 * snap(200, 278, ms) + 0.36 * wide + 0.09 * chatter; b.jaw.rotation.set(open, 0.05 * buzz(83), 0); b.jaw.position.set(0, f.rest.jaw.y - 0.020 * wide - 0.022 * peak, f.rest.jaw.z + 0.022 * wide); b.tongue.rotation.set(-0.35 * wide + 0.12 * buzz(53), 0.25 * buzz(41), 0);
        const aspect = (near.parent?.parent?.userData.aspect as number | undefined) ?? 16 / 9, d = 0.56, edge = Math.tan(view.fov * Math.PI / 360) * d * aspect;
        for (const s of ['L', 'R'] as const) {
          // The left one a moment before the right one. They hold on while everything else shakes.
          const q = s === 'L' ? 1 : -1, from = (q === side ? 0 : 38), hit = snap(from, from + 62, ms), let_ = smooth(575 + (q === side ? 30 : 0), 700, ms), press = Math.exp(-Math.max(0, ms - from - 60) / 60) * hit, h = b[`hand${s}`];
          h.position.set(q * (edge + lerp(0.42, -0.01, hit) + 0.75 * let_ * let_), lerp(0.20, 0.10, hit) + q * side * 0.09 + 0.02 * let_ + 0.004 * buzz(131 + q * 9), -d + lerp(-0.12, 0, hit) - 0.10 * let_); h.rotation.set(-0.10 * press, q * lerp(0.7, 0.14, hit), q * (-Math.PI / 2 - 0.20 + 0.10 * press + 0.25 * let_));
          for (let i = 0; i < 5; i++) { const tap = Math.max(0, Math.sin(ms / 34 - i * 1.1 + q)) * 0.10 * rage * live, lift = 0.75 * (1 - snap(from + 26 + i * 9, from + 70 + i * 12, ms)) + 0.6 * let_; for (let j = 0; j < 3; j++) b[`f${i}${FINGERS[j]}${s}`].rotation.set(lift * [0.6, 0.35, 0.2][j] - (1 - lift) * [0.02, 0.10, 0.22][j] - (j === 1 ? tap : 0), 0, j || !i ? 0 : -q * (i - 2.5) * 0.13 * hit); }
        }
        view.dark = Math.max(0.40 * snap(0, 60, ms), 0.88 * drop) * (1 - smooth(690, 815, ms)); view.shake = Math.max(0.75 * Math.exp(-ms / 45), ms > 38 ? 0.6 * Math.exp(-(ms - 38) / 45) : 0, ms > 256 ? Math.max(Math.exp(-(ms - 256) / 80), 0.55 * rage) : 0) * (1 - gone);
        view.roll = side * (0.10 * crack - 0.05 * peak) * (1 - gone); view.pitch = (0.05 * drop - 0.03 * peak) * (1 - gone); Object.assign(view.chin, { color: 0xdcf5d2, intensity: 0.30 + 0.30 * drop * (1 - gone) + (gentle ? 0 : 0.10 * chatter) - 0.1 * up, x: side * 0.17, y: lerp(-0.20, -0.09, drop), z: -0.345 });
      },
    };
  },
};
