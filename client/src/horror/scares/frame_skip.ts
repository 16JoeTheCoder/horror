// The Frame-Skip in your face: four pictures and nothing between them. Far, near, here, gone. It never moves; you only ever see that it has.
import { Stage, dice, mouth } from '../../assets/monsters/hollow/kit';
import { strike } from '../../assets/monsters/frame_skip';
import type { ScareScript } from '../types';

/** When each picture starts, ms. The last one is empty. */
const CUTS = [0, 250, 500, 750] as const;
export const scare: ScareScript = {
  id: 'frame_skip', ms: 820,
  build(model) {
    const set = new Stage(model.close()), { puppet: p, face, dials } = set.near;
    return { root: set.root, at(ms, v, gentle, seed) {
      const n = ms >= CUTS[3] ? 3 : ms >= CUTS[2] ? 2 : ms >= CUTS[1] ? 1 : 0, side = seed & 1 ? 1 : -1, cut = ms - CUTS[n]; set.it.visible = n < 3; dials.fade.value = 1; dials.tick.value = n * 7 + seed % 11;
      strike(p, face, seed % 97 + n * 3, 0, 0, false, 0); set.it.rotation.set(0, 0, 0);
      if (n === 0) { p.turn('head', 0.10, side * 0.25, side * -0.42); set.put(side * 0.16, 0.02, -2.5, 1.25); }
      else if (n === 1) { p.turn('hips', 0.18, side * 0.12, 0); p.turn('spine_02', 0.30, 0, side * 0.10); p.turn('head', -0.42, side * -0.18, side * 0.62); set.put(side * -0.10, 0.03, -1.1, 1.4); set.reach('l', 0.34, -0.26, -0.60, -1.75, 0, -0.2); set.reach('r', -0.30, -0.44, -0.95, -1.2, 0, 0.3); }
      else { p.turn('hips', 0.10); p.turn('spine_02', 0.22); p.turn('head', -0.28, 0, side * 0.16 + 0.02 * dice(seed)); mouth(face, 1); set.put(0, 0.05, -0.36, 1.95); set.reach('l', 0.225, 0.03, -0.37, -2.75, 0.5, -0.35); set.reach('r', -0.215, -0.10, -0.35, -2.45, -0.5, 0.4); } // both hands beside the lens, as if round your head
      // One hard jolt with every cut, and then it is perfectly still again.
      const jolt = Math.max(0, 1 - cut / 70); v.fov = ((set.root.parent?.userData.base as number | undefined) ?? 68) + [0, 6, 20, 0][n]; v.shake = n < 3 ? [0.15, 0.5, 1][n] * jolt + (n === 2 ? 0.22 : 0) : 0; v.dark = [0.25, 0.6, 0.86, 0][n]; v.roll = n === 2 ? side * 0.05 : 0; Object.assign(v.chin, { color: 0xdfe9ff, intensity: [9, 3.2, 1.0, 0][n] * (gentle ? 0.7 : 1), x: side * [0.2, 0.15, 0.10, 0][n], y: [-0.5, -0.4, -0.24, 0][n], z: [-4.6, -1.5, -0.42, -1][n] });
    } };
  },
};
