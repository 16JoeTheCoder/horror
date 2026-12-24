// The Seamstress in your face: for 0.3 s nothing happens. She is simply there and listens whether you are. Then the jaws.
import * as THREE from 'three';
import { luck, smooth, snap, type Figure } from '../../assets/monsters/confessor/kit';
import type { ScareScript } from '../types';

/** When she goes off: the same moment as in audio/scares/seamstress.ts. After it her jaws shut three times, as they do there. */
const NOW = 300, BITES = [385, 455, 515], SIZE = 2.9, { lerp } = THREE.MathUtils, FINGERS = ['a', 'b', 'c'] as const;
export const scare: ScareScript = {
  id: 'seamstress', ms: 820,
  build(model) {
    const near = model.close(), f = near.userData.figure as Figure, b = f.bones, root = new THREE.Group(), it = new THREE.Group(); it.scale.setScalar(SIZE); it.add(near); root.add(it); for (const s of ['L', 'R']) b[`hand${s}`].rotation.order = 'ZYX';
    return {
      root,
      at(ms, view, gentle, seed) {
        const t = ms / 1000, live = gentle ? 0.25 : 1, side = luck(seed) < 0.5 ? -1 : 1, lean = snap(0, 115, ms), hear = smooth(70, 285, ms), go = snap(NOW, NOW + 38, ms), lunge = snap(NOW, NOW + 110, ms), gone = smooth(575, 760, ms), rage = go * (1 - gone), buzz = (a: number) => Math.sin(t * a + seed) * live * rage;
        // Shut in 25 ms, open again in 40.
        let bite = 0; for (const at of BITES) bite = Math.max(bite, ms < at ? smooth(at - 26, at, ms) : 1 - smooth(at + 6, at + 44, ms));
        // The quiet: a breath that lifts the linen, a nostril, and a head that tips over as slowly as nothing alive does.
        const sniff = Math.max(0, Math.sin((ms - 50) / 200 * Math.PI)) * (ms > 50 && ms < 250 ? 1 : 0), jerk = gone > 0 ? side * (0.10 * (ms > 585 ? 1 : 0) - 0.17 * (ms > 625 ? 1 : 0) + 0.24 * (ms > 670 ? 1 : 0)) * live : 0;
        it.position.set(jerk + 0.006 * buzz(149), lerp(-0.12, 0.030, lean) + 0.100 * lunge + 0.006 * buzz(181), lerp(-1.35, -0.77, lean) + 0.006 * sniff + 0.075 * lunge - 0.02 * bite * rage - 1.5 * gone * gone); it.rotation.set(-0.02 - 0.06 * lunge, side * (0.10 * hear * (1 - go)) + 0.03 * buzz(71) - jerk * 1.6, side * (0.24 * hear * (1 - 0.65 * go)) + 0.03 * buzz(103) + jerk * 0.9);
        b.neck.rotation.set(0, 0, 0); b.head.rotation.set(lerp(0.30, 0.04, lean) - 0.02 * sniff - 0.18 * go + 0.10 * bite * go, side * 0.06 * hear, side * 0.05 * Math.sin(ms / 31) * smooth(200, 214, ms) * (1 - smooth(226, 240, ms)));
        const open = 0.045 + 0.012 * sniff + (1.06 - 0.92 * bite) * go * (1 - 0.7 * gone); b.jaw.rotation.set(open + 0.03 * buzz(137), side * 0.05 * go, side * 0.07 * go * (1 - bite)); b.jaw.position.set(0, f.rest.jaw.y - 0.036 * go * (1 - bite), f.rest.jaw.z + 0.010 * go); b.tongue.rotation.set(-0.32 * go + 0.12 * buzz(59), 0.2 * buzz(43), 0); b.wrap.scale.set(1 + 0.006 * sniff, 1, 1 + 0.010 * sniff + 0.005 * Math.sin(ms / 9) * (ms > 150 && ms < 178 ? 1 : 0)); b.thread.rotation.set(0.30 * lunge + 0.10 * buzz(31), 0, -side * (0.16 * hear + 0.25 * lunge) - jerk * 2);
        for (const s of ['L', 'R'] as const) {
          // Ten needles, from both sides, past the jaws and at the lens.
          const q = s === 'L' ? 1 : -1, come = snap(NOW + (q === side ? 0 : 22), NOW + (q === side ? 75 : 100), ms) * (1 - gone), h = b[`hand${s}`], stab = Math.max(0, Math.sin((ms - NOW) / 23 + q)) * rage * live; h.visible = ms > NOW - 5;
          h.position.set(q * lerp(0.62, 0.262, come), lerp(-0.42, -0.085, come) + q * side * 0.022 + 0.010 * stab, lerp(-0.16, 0.055, come) + 0.018 * stab); h.rotation.set(0.42 - 0.2 * stab, Math.PI - q * 0.55, q * (Math.PI + lerp(0.15, 0.62, come)));
          for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) b[`f${i}${FINGERS[j]}${s}`].rotation.set(-lerp(0.5, 0.20, come) * [0.6, 1, 0.9][j] - 0.12 * stab * (j ? 1 : 0), 0, j || !i ? 0 : q * (i - 2.5) * 0.12 * come);
        }
        const up = 1 - (1 - THREE.MathUtils.clamp((ms - NOW) / 130, 0, 1)) ** 3; view.fov = ((root.parent?.userData.base as number | undefined) ?? 68) + 20 * up * (1 - smooth(585, 800, ms));
        view.dark = Math.max(0.80 * lean, 0.92 * go) * (1 - smooth(700, 815, ms)); view.shake = Math.max(go * Math.exp(-Math.max(0, ms - NOW) / 160), 0.7 * bite * rage, 0.42 * rage) * (1 - gone); view.roll = side * 0.09 * lunge * (1 - gone); view.pitch = -0.06 * go * (1 - gone);
        Object.assign(view.chin, { color: 0xffe4c4, intensity: 0.17 * lean + 0.012 * sniff + 0.44 * rage + (gentle ? 0 : 0.12 * rage * Math.sign(Math.sin(t * 83))) - 0.12 * gone, x: -0.09 * side, y: lerp(-0.24, -0.12, go), z: -0.345 });
      },
    };
  },
};
