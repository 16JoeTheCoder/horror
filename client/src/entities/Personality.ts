// Lobby idles: procedural offsets blended onto the merged `idle` clip, one per character.
// Rig frame: +X left, +Y up, +Z forward; local bone axes equal world axes at rest.
import * as THREE from 'three';

type Bones = Record<string, THREE.Object3D>;
const _e = new THREE.Euler(), _q = new THREE.Quaternion();
const ease = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
const hash = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
/** Holds random values and snaps between them: value for time t, new pick every `every` s, reached in `snap` s. */
const darts = (t: number, every: number, snap: number, seed: number) => {
  const k = Math.floor(t / every), f = t / every - k, a = hash(k + seed) * 2 - 1, b = hash(k + 1 + seed) * 2 - 1;
  return a + (b - a) * ease((f * every - (every - snap)) / snap);
};

export function applyPersonality(charId: number, t: number, _bones: Bones, touch: (n: string) => THREE.Object3D) {
  const rot = (n: string, x: number, y = 0, z = 0) => { touch(n).quaternion.multiply(_q.setFromEuler(_e.set(x, y, z, 'YXZ'))); };
  /** Arm pose for one side: raise forward, spread outward, elbow bend, forearm turned inward. */
  const arm = (s: 'l' | 'r', fwd: number, out: number, bend: number, inward = 0) => {
    const k = s === 'l' ? 1 : -1;
    rot(`upperArm_${s}`, -fwd, 0, out * k); rot(`forearm_${s}`, -bend, 0, -inward * k);
  };
  switch (charId) {
    case 0: {                                                      // Mall cop: chest out, fists on hips, slow stern scan
      const scan = Math.sin(t * 0.55), hold = Math.sign(scan) * ease(Math.abs(scan) * 1.6) * 0.75, puff = Math.sin(t * 1.5) * 0.02;
      rot('spine_01', -0.07); rot('spine_02', -0.13 + puff, hold * 0.12); rot('head', 0.10, hold, 0);
      arm('l', -0.30, 0.72, 0.25, 1.45); arm('r', -0.30, 0.72, 0.25, 1.45);
      break;
    }
    case 1: {                                                      // Night shift: six coffees deep, nothing holds still
      const j = (f: number, s: number) => (Math.sin(t * f + s) + Math.sin(t * f * 1.73 + s * 2)) * 0.5;
      rot('spine_01', 0.10, j(3.1, 0) * 0.05, j(4.3, 1) * 0.03); rot('spine_02', 0.08);
      rot('head', -0.06 + j(23, 0) * 0.035, darts(t, 0.9, 0.09, 3) * 0.55, j(27, 2) * 0.05);
      const sip = ease(Math.sin(t * 0.9) * 3 - 1.7);
      arm('r', 0.45 + sip * 0.75 + j(29, 1) * 0.03, 0.12, 1.45 + sip * 0.55, 0.35 + sip * 0.25);
      arm('l', 0.35 + j(31, 3) * 0.04, 0.08, 1.35 + j(25, 1) * 0.06, 0.75);
      rot('shin_l', 0.05 + Math.abs(j(19, 0)) * 0.06); rot('foot_l', -Math.abs(j(19, 0)) * 0.22);
      break;
    }
    case 2: {                                                      // Ranger: heard something. And there. And THERE.
      const whip = darts(t, 0.85, 0.13, 11) * 1.15, flinch = ease(Math.sin(t * 1.3 + 2) * 5 - 4);
      rot('spine_01', 0.16 + flinch * 0.12, whip * 0.18); rot('spine_02', 0.12, whip * 0.22);
      rot('head', -0.18 - flinch * 0.1, whip * 0.75, darts(t, 0.85, 0.13, 4) * 0.12);
      arm('l', 0.75 + flinch * 0.35, -0.02, 1.75, 0.65); arm('r', 0.75 + flinch * 0.35, -0.02, 1.75, 0.65);
      break;
    }
    case 3: {                                                      // Chef: pipe tapping into the open palm, order is late
      const beat = (t * 1.55) % 1, tap = beat < 0.55 ? Math.sin(beat / 0.55 * Math.PI) : 0, sigh = ease(Math.sin(t * 0.45) * 4 - 2.8);
      rot('spine_02', -0.03 + sigh * 0.05); rot('head', 0.10 - sigh * 0.35, sigh * 0.5, 0.10);
      arm('l', 0.55, 0.06, 1.25, 0.72);
      arm('r', 0.50 + tap * 0.12, 0.14, 1.15 + tap * 0.55, 0.50);
      const foot = Math.max(0, Math.sin(t * 9.7)) * (1 - sigh); rot('foot_r', -foot * 0.28);
      break;
    }
    default: {                                                     // Exec: smug weight shift, chin up, cuff check
      const w = Math.sin(t * 0.8), lean = Math.sign(w) * ease(Math.abs(w) * 1.7) * 0.085, cuff = ease(Math.sin(t * 0.5 + 1) * 4 - 2.6);
      rot('hips', 0, 0, lean); rot('thigh_l', 0, 0, -lean); rot('thigh_r', 0, 0, -lean); rot('spine_01', 0, 0, -lean * 1.5);
      rot('spine_02', -0.09, -0.12, 0); rot('head', -0.14 + cuff * 0.42, 0.18 - cuff * 0.1, 0.10 + lean);
      arm('r', -0.28, 0.66, 0.25, 1.40);
      arm('l', 0.15 + cuff * 0.5, 0.08, 0.35 + cuff * 1.15, cuff * 0.75);
    }
  }
}
