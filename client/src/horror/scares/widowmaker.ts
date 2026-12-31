// The Widowmaker in your face: the hood edge comes down over you, the face comes out of the dark upright and finds the
// lens with both eyes before the jaw lets go, the mouth opens over 200 ms, and two long hands come in from both sides
// and grip the edges of the picture. Cold, hard light from below left, no orange, nothing that flashes.
import * as THREE from 'three';
import { Stage, mix, mouth, smooth } from '../../assets/monsters/hollow/kit';
import type { WidowClose } from '../../assets/monsters/widowmaker';
import type { ScareScript } from '../types';

/** face-local metres to camera metres in the close-up: brow to chin about 80% of the picture at the peak. */
const K_CLOSE = 2.25, Z = new THREE.Vector3(0, 0, 1), _t = new THREE.Vector3(), _d = new THREE.Vector3();

export const scare: ScareScript = {
  id: 'widowmaker', ms: 820,
  build(model) {
    const set = new Stage(model.close()), rig = set.near as WidowClose, { face, eyeL, eyeR, handL, handR } = rig;
    set.root.add(handL, handR);
    return { root: set.root, at(ms, v, gentle, seed) {
      const side = seed & 1 ? 1 : -1, t = ms / 1000;
      // em: the face comes out of the hood. jaw: opens over 200 ms. recoil/off: it is hurt and swallowed back.
      const em = smooth(ms, 30, 235), jaw = smooth(ms, 165, 365), land = Math.exp(-ms / 85) * smooth(ms, 0, 40);
      const recoil = smooth(ms, 585, 655), off = smooth(ms, 675, 790), live = jaw * (1 - off) * (gentle ? 0.45 : 1);
      const tremor = 0.5 * Math.sin(t * 83) + 0.5 * Math.sin(t * 57 + 1);
      // upright: 5° of lean, then slowly rolling to about 22° while the mouth opens; never a sideways head
      const tilt = side * mix(0.085, 0.38, smooth(ms, 170, 400)) * (1 - 0.6 * off);
      set.it.rotation.set(mix(-0.20, 0, em) + 0.03 * recoil, 0, tilt + 0.012 * live * tremor);
      v.roll = side * -0.02 * jaw * (1 - off); v.yaw = 0.015 * live * Math.sin(t * 41); v.pitch = 0.02 * live * Math.cos(t * 31);
      v.fov = mix(mix(76, 66, em), 73, off);
      // nose bridge position in camera metres (root-local for Stage.put = camera / 2.4)
      const D = mix(0.94, 0.50, em) + 0.012 * land * Math.sin(ms * 0.02) + 0.16 * recoil + 0.32 * off;
      const px = side * 0.004, py = mix(0.15, -0.005, em) + 0.018 * recoil + 0.05 * off + 0.004 * live * Math.sin(t * 53);
      set.put(px / 2.4, py / 2.4, -D / 2.4, K_CLOSE / 2.4);
      set.root.updateMatrixWorld(true);
      // eyes: both look straight into the lens with a little saccade while the face is still coming out
      _t.set(0, 0, 0); set.it.worldToLocal(_t);
      const sac = (1 - em) * 0.05 + 0.02 * live * Math.sin(t * 13);
      for (const e of [eyeL, eyeR]) { _d.copy(_t).sub(e.position); _d.x += sac; _d.y += sac * 0.6; _d.normalize(); e.quaternion.setFromUnitVectors(Z, _d); }
      mouth(face, jaw * (0.97 + 0.03 * live * Math.sin(t * 77)));
      // two long hands slide in from beyond the edges and grip the picture at ~350 ms, then let go at the end
      const grip = smooth(ms, 300, 392), squeeze = Math.exp(-Math.max(0, ms - 402) / 95) * smooth(ms, 396, 412), letGo = smooth(ms, 690, 790);
      const vf = Math.tan(v.fov * Math.PI / 360), aspect = (set.root.parent?.userData.aspect as number | undefined) ?? 16 / 9, Dh = 0.27, hw = vf * Dh * aspect;
      for (const [g, e] of [[handL, -1], [handR, 1]] as const) {
        g.visible = ms > 296 && letGo < 0.98;
        const x = e * (hw + mix(0.46, 0.050, grip) - 0.012 * squeeze + 0.42 * letGo * letGo);
        const y = mix(-0.02, 0.022 + (e > 0 ? -0.014 : 0.010), grip) - 0.012 * squeeze + 0.012 * live * Math.sin(t * 59 + e) + 0.10 * letGo;
        g.position.set(x / 2.4, y / 2.4, -Dh / 2.4);
        g.rotation.set(0, 0, e * mix(-0.30, -0.045, grip) + 0.02 * e * squeeze);
      }
      // one hard cold light from below left, close, as if the torch had dropped; it never flashes
      const lightOn = smooth(ms, 40, 250) * (1 - 0.88 * off) * (1 - 0.35 * recoil);
      v.shake = Math.max(0.55 * land, 0.12 * em * (1 - em), 0.26 * live * Math.abs(tremor), 0.7 * recoil * (1 - off)) * (gentle ? 0.6 : 1);
      v.dark = mix(0.52, 0.88, em) * (1 - 0.85 * off);
      Object.assign(v.chin, { color: 0xf1f5ff, intensity: 0.95 * lightOn, x: -0.20, y: -0.27, z: -0.355 });
    } };
  },
};
