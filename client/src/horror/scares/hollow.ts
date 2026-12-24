// The Hollow in your face: a teammate, too close, looking at you a moment too long. Then his eyes run out, the jaw goes, and he comes.
import { Stage, dice, mix, mouth, smooth } from '../../assets/monsters/hollow/kit';
import type { ScareScript } from '../types';

export const scare: ScareScript = {
  id: 'hollow', ms: 820,
  build(model) {
    const set = new Stage(model.close()), { puppet: p, face, dials } = set.near;
    return { root: set.root, at(ms, v, gentle, seed) {
      const side = seed & 1 ? 1 : -1, come = smooth(ms, 0, 110), turn = smooth(ms, 110, 285), jaw = smooth(ms, 160, 335), lunge = smooth(ms, 280, 345), gone = smooth(ms, 570, 720), t = ms / 1000, howl = lunge * (1 - gone), live = howl * (gentle ? 0.3 : 1);
      p.turn('hips', 0.06 * lunge); p.turn('spine_01', 0.06 * lunge); p.turn('spine_02', 0.04 + 0.12 * lunge, side * -0.12 * (1 - lunge)); p.turn('neck', 0, 0, side * mix(0.08, 0.20, turn)); p.turn('head', 0.02 - 0.20 * jaw + 0.05 * live * Math.sin(t * 90), side * mix(-0.20, 0, lunge), side * mix(0.09, 0.30, turn) + 0.06 * live * Math.sin(t * 71 + seed));
      dials.turn.value = turn; mouth(face, jaw * (0.93 + 0.07 * live * Math.sin(t * 60)) * (0.94 + 0.06 * dice(seed)));
      set.put(side * (mix(0.40, 0.02, come) * (1 - lunge) - 1.3 * gone * gone), mix(-0.005, 0.045, jaw) - 0.12 * gone, -(mix(mix(0.80, 0.55, come), 0.36, lunge) + 0.12 * gone), mix(1.35, 2.15, lunge));
      for (const [k, e] of [['l', 1], ['r', -1]] as const) { p.turn(`upperArm_${k}`, 0.10 - 0.25 * lunge, 0, e * (0.10 + 0.25 * lunge)); p.turn(`forearm_${k}`, -0.25); }
      v.shake = 0.85 * howl; v.dark = (0.45 * come + 0.35 * lunge) * (1 - gone); v.roll = side * -0.08 * howl; Object.assign(v.chin, { color: turn > 0.5 ? 0xdde2f4 : 0xffdcae, intensity: mix(0.55, 0.85, turn) * (1 - gone), x: side * -0.10, y: -0.26, z: -0.40 });
    } };
  },
};
