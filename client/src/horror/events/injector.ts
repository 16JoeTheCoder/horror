// Alone, down, and one needle left: hold F. It comes up into the light, turns over and goes into the thigh.
import * as THREE from 'three';
import { glass } from '../../fps/Glass';
import { Gear, piece, solid } from '../../world/props/gear';
import type { Make } from './types';

/** How far the needle is (`me.revive`), then the fist before the camera in metres and its turn. The point is at -Y. */
const PATH = [
  [0.00, 0.17, -0.40, -0.40, 0.35, 0.10, 0.35], [0.16, 0.055, -0.045, -0.40, 0.20, 0.30, 1.25], [0.30, 0.045, -0.035, -0.39, 0.15, 0.55, 1.42], [0.38, 0.10, 0.045, -0.42, -0.25, 0.10, 0.10], [0.42, 0.085, -0.115, -0.47, -0.42, 0.00, -0.06], [0.90, 0.085, -0.120, -0.47, -0.42, 0.00, -0.06], [1.00, 0.12, -0.03, -0.44, -0.20, 0.05, 0.15],
] as const;
/** From when to when the thumb goes down, and how far. */
const IN = 0.46, EMPTY = 0.88, STROKE = 0.052, HIT = 0.42;
export const make: Make = stage => {
  const gear = Gear.of(stage.scene), root = gear.add(new THREE.Group()), glove = [0.030, 0.031, 0.030] as const;
  const rod = (r: number, l: number) => new THREE.CapsuleGeometry(r, l, 4, 10);
  const shell = piece(solid([
    { g: new THREE.CylinderGeometry(0.0135, 0.0135, 0.026, 16), c: [0.62, 0.66, 0.66], kind: 'eye', at: [0, 0.040, 0] }, { g: new THREE.CylinderGeometry(0.0135, 0.0135, 0.012, 16), c: [0.62, 0.66, 0.66], kind: 'eye', at: [0, -0.046, 0] }, { g: new THREE.CylinderGeometry(0.022, 0.022, 0.004, 16), c: [0.70, 0.36, 0.02], rough: 0.4, at: [0, 0.055, 0] }, { g: new THREE.CylinderGeometry(0.0145, 0.006, 0.016, 14), c: [0.70, 0.36, 0.02], rough: 0.4, at: [0, -0.059, 0] }, { g: new THREE.CylinderGeometry(0.0009, 0.0009, 0.055, 6), c: [0.75, 0.78, 0.80], kind: 'metal', rough: 0.2, at: [0, -0.094, 0] },
    // The fist: four fingers round the barrel, the back of the hand, and the sleeve it comes out of.
    ...[0, 1, 2, 3].map(i => ({ g: rod(0.0098, 0.030).rotateZ(Math.PI / 2), c: glove, kind: 'leather' as const, at: [-0.004, 0.027 - i * 0.0195, -0.0215] as const, turn: [0, 0.10, 0.05] as const })), { g: rod(0.024, 0.040).scale(0.82, 1, 1.1), c: glove, kind: 'leather', at: [0.026, -0.004, 0.006] }, { g: rod(0.026, 0.030), c: glove, kind: 'leather', at: [0.045, -0.010, 0.040], turn: [1.1, 0, -0.5] }, { g: new THREE.CylinderGeometry(0.034, 0.046, 0.30, 16), c: [0.075, 0.085, 0.070], kind: 'cloth', at: [0.118, -0.050, 0.170], turn: [-1.15, 0, 0.42] },
  ])), juice = piece(solid([{ g: new THREE.CylinderGeometry(0.0128, 0.0128, 0.068, 16).translate(0, 0.034, 0), c: [0.95, 0.42, 0.05], kind: 'glow' }])), rodOf = piece(solid([{ g: new THREE.CylinderGeometry(0.0055, 0.0055, 0.060, 10), c: [0.55, 0.58, 0.58], kind: 'metal', at: [0, 0.085, 0] }, { g: new THREE.CylinderGeometry(0.0165, 0.0165, 0.005, 16), c: [0.70, 0.36, 0.02], rough: 0.4, at: [0, 0.116, 0] }, { g: rod(0.0105, 0.016), c: glove, kind: 'leather', at: [0.006, 0.126, 0.002], turn: [0.1, 0, 1.25] }, { g: rod(0.0110, 0.088), c: glove, kind: 'leather', at: [0.029, 0.074, 0.006], turn: [0, 0, 0.16] }]));
  root.add(shell, juice, rodOf); const c = new THREE.Color(), e = new THREE.Euler(), q = new THREE.Quaternion(), p = new THREE.Vector3(); let k = 0, was = 0, up = 0, stuck = false;
  const off = () => { root.visible = false; k = was = up = 0; stuck = false; };
  return {
    clear() { off(); gear.sleep(); },
    event(ev) { if (ev.kind === 'injector' && ev.target === stage.id && ev.what === 'saved') { glass.flood = Math.max(glass.flood, 0.30); } },
    update(dt) {
      const me = stage.me, alone = !!me && stage.scaling?.players === 1 && me.downed && !me.dead, cam = stage.camera;
      // While the body still falls the picture hangs behind it: no hands there.
      const own = alone && Math.hypot(cam.position.x - stage.fps.feet.x, cam.position.z - stage.fps.feet.z) < 0.7; if (!me || !own) { if (root.visible || k) off(); gear.tick(); return; }
      const on = me.revive > 0.001; // which key to hold is said by Hud.ts
      k += (me.revive - k) * (1 - Math.exp(-(me.revive >= k ? 14 : 5) * dt)); up += ((on ? 1 : 0) - up) * (1 - Math.exp(-9 * dt)); if (!on && up < 0.02) { off(); gear.tick(); return; }
      if (k >= HIT && was < HIT && !stuck) { stuck = true; stage.fps.jolt(1.6); } if (k < 0.2) stuck = false; was = k;
      let i = 1; while (i < PATH.length - 1 && k > PATH[i][0]) i++; const a = PATH[i - 1], b = PATH[i], s = THREE.MathUtils.smoothstep(k, a[0], b[0]), at = (n: 1 | 2 | 3 | 4 | 5 | 6) => a[n] + (b[n] - a[n]) * s, push = THREE.MathUtils.smoothstep(k, IN, EMPTY), shiver = k > HIT && k < 0.95 ? 0.0016 : 0.0007, t = performance.now() / 1000;
      p.set(at(1) + shiver * Math.sin(t * 47), at(2) + shiver * Math.sin(t * 53 + 1) - (1 - up) * 0.3, at(3)); root.visible = true; root.position.copy(p).applyQuaternion(cam.quaternion).add(cam.position); root.quaternion.copy(cam.quaternion).multiply(q.setFromEuler(e.set(at(4), at(5), at(6))));
      rodOf.position.y = -STROKE * push; juice.position.y = -0.040; juice.scale.y = Math.max(0.02, 1 - push); gear.tint(juice, c.setScalar(0.55 + 0.12 * Math.sin(t * 5))); gear.tick();
    },
  };
};
