// The Warden in your face: two gauntlets close on the harness, you are pulled off your feet and over on your side, and behind the grate
// something with no eyelids tells you to go to bed.
import * as THREE from 'three';
import { Stage, dice, mix, mouth, smooth } from '../../assets/monsters/hollow/kit';
import { ember } from '../../assets/monsters/warden';
import type { ScareScript } from '../types';

const LEAN = 35 * Math.PI / 180;
export const scare: ScareScript = {
  id: 'warden', ms: 820,
  build(model) {
    const set = new Stage(model.close()), { puppet: p, face, sparks } = set.near, fly = sparks!, at = fly.geometry.attributes.position as THREE.BufferAttribute, col = fly.geometry.attributes.color as THREE.BufferAttribute, N = at.count; set.root.add(fly);
    return { root: set.root, at(ms, v, gentle, seed) {
      const side = seed & 1 ? 1 : -1, grab = smooth(ms, 0, 95), yank = smooth(ms, 118, 262), roar = smooth(ms, 255, 335), off = smooth(ms, 570, 700), t = ms / 1000, rage = roar * (1 - off), live = rage * (gentle ? 0.3 : 1);
      p.turn('hips', 0.10 + 0.10 * yank); p.turn('spine_02', 0.20 + 0.16 * yank - 0.25 * off); p.turn('head', -0.22 - 0.16 * yank + 0.04 * live * Math.sin(t * 83), 0.03 * live * Math.sin(t * 57), 0.05 * live * Math.sin(t * 67)); mouth(face, 0.15 * grab + 0.85 * roar * (0.94 + 0.06 * Math.sin(t * 70)) * (1 - 0.5 * off));
      // The world goes over with you; he goes over against it, because it is he who turns you.
      const lean = side * LEAN * yank * (1 - 0.35 * off); set.root.rotation.z = lean; v.roll = lean; v.pitch = -0.55 * off * off;
      set.put(0, mix(0.06, 0.035, yank) + 0.75 * off * off, -(mix(mix(1.35, 0.82, grab), 0.36, yank) + 0.5 * off), mix(1.1, 1.75, yank)); const rattle = 0.006 * live * Math.sin(t * 101);
      for (const [k, e] of [['l', 1], ['r', -1]] as const) set.reach(k, e * (mix(0.60, 0.42, grab) + 0.05 * yank + 0.12 * off), mix(-0.75, -0.36, grab) - 0.05 * yank + e * rattle + 0.55 * off * off, mix(-0.85, -0.50, grab) + 0.06 * yank - 0.30 * off, -1.75 - 0.25 * grab, e * 0.25, e * -0.45, 0.9);
      // Sparks off the lower edge, thrown up and across: each has its own second, so any moment can be asked for.
      for (let i = 0; i < N; i++) {
        const d = (k: number) => dice(i * 3.7 + k + (seed % 50)), born = 0.262 + 0.30 * d(1), a = (t - born) / (0.10 + 0.22 * d(2)); if (a < 0 || a > 1) { col.setXYZ(i, 0, 0, 0); at.setXYZ(i, 0, -9, 0); continue; }
        const s = t - born, vx = (d(3) - 0.5) * 2.6 - side * 0.5, vy = 0.9 + 1.3 * d(4); at.setXYZ(i, side * -0.12 + (d(5) - 0.5) * 0.30 + vx * s, -0.34 + vy * s - 3.2 * s * s, -0.30 - 0.16 * d(6) + 0.5 * s * (d(7) - 0.4)); ember(col, i, a, (gentle ? 0.35 : 1) * (1 - off));
      } at.needsUpdate = col.needsUpdate = true;
      v.shake = Math.max(0.45 * grab * (1 - smooth(ms, 95, 200)), 0.7 * yank * (1 - roar), rage) * (1 - off); v.dark = mix(0.35 * grab, 0.82, yank) * (1 - off); Object.assign(v.chin, { color: 0xffd9b0, intensity: mix(1.6, 1.9, yank) * (1 + 0.5 * live * Math.max(0, Math.sin(t * 77))) * (1 - 0.9 * off), x: side * 0.10, y: -0.25, z: -0.42 });
    } };
  },
};
