// The Confessor in your face: it comes to a stop behind its gauze, takes hold of it with both hands, and there is far too much mouth behind it.
import * as THREE from 'three';
import { Ink, luck, smooth, snap, type Figure } from '../../assets/monsters/confessor/kit';
import type { ScareScript } from '../types';

/** It is made two and a half times as large and set back by as much: the same picture, but the light under its chin has room in front of it. */
const SIZE = 2.5, R = 17, C = 13, { lerp } = THREE.MathUtils;
const FINGERS = ['a', 'b', 'c'] as const, _g = new THREE.Vector3();

export const scare: ScareScript = {
  id: 'confessor', ms: 820,
  build(model) {
    const near = model.close(), f = near.userData.figure as Figure, b = f.bones, root = new THREE.Group(), it = new THREE.Group(), ink = new Ink(); it.scale.setScalar(SIZE); it.add(near); root.add(it, ink.mesh); for (const s of ['L', 'R']) b[`hand${s}`].rotation.order = 'ZYX';
    // Two halves of gauze, two layers each. They are bent here and not by bones: cloth that is torn open runs together where it is held.
    const g = new THREE.BufferGeometry(), n = R * C, pos = new THREE.BufferAttribute(new Float32Array(n * 12), 3), uv = new Float32Array(n * 8), idx: number[] = [];
    for (let h = 0; h < 4; h++) for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) { const i = h * n + r * C + c; uv.set([c / (C - 1) * 0.45 + (h & 1) * 0.5 + (h >> 1) * 0.23, 0.18 + 0.82 * r / (R - 1)], i * 2); if (r + 1 < R && c + 1 < C) idx.push(i, i + C, i + C + 1, i, i + C + 1, i + 1); }
    g.setAttribute('position', pos); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx); const veil = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xa3a19a, map: near.userData.gauze as THREE.Texture, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, roughness: 0.95 })); veil.renderOrder = 2; it.add(veil);
    return {
      root,
      at(ms, view, gentle, seed) {
        const t = ms / 1000, live = gentle ? 0.25 : 1, come = snap(0, 120, ms), hook = snap(60, 135, ms), rip = snap(138, 270, ms), jaw = snap(205, 278, ms), peak = smooth(278, 430, ms), gone = smooth(570, 760, ms), back = gone * gone, side = luck(seed) < 0.5 ? -1 : 1;
        const rage = jaw * (1 - gone), buzz = (a: number) => Math.sin(t * a + seed) * live * rage;
        it.position.set(0.004 * buzz(143), lerp(-0.16, 0.02, come) + 0.11 * peak + 0.004 * buzz(171) + 0.10 * back, lerp(-1.9, -0.72, come) + 0.075 * peak - 1.9 * back); it.rotation.set(-0.05 * peak - 0.5 * back, 0.05 * buzz(37), side * (0.05 * rip + 0.10 * peak) + 0.02 * buzz(97)); it.visible = ms < 745;
        b.neck.rotation.set(0, 0, 0); b.head.rotation.set(lerp(0.42, 0.02, come) - 0.10 * jaw - 0.12 * peak + 0.02 * buzz(121), side * 0.12 * (1 - rip), side * 0.05 * buzz(29));
        // 48 degrees when the gauze is open, then further than any joint allows: the hinge itself comes down.
        const open = 0.05 + 0.80 * jaw + 0.18 * peak + 0.035 * buzz(139); b.jaw.rotation.set(open * (1 - 0.6 * gone), 0, side * 0.05 * peak + 0.02 * buzz(83)); b.jaw.position.set(0, f.rest.jaw.y - 0.052 * jaw - 0.026 * peak, f.rest.jaw.z + 0.012 * jaw); b.tongue.rotation.set(-0.30 * jaw + 0.10 * buzz(61), 0.16 * buzz(47), 0);
        for (const s of ['L', 'R'] as const) {
          const q = s === 'L' ? 1 : -1, late = snap(s === 'L' ? 138 : 150, s === 'L' ? 268 : 280, ms), out = late * (1 - 0.25 * back), h = b[`hand${s}`];
          h.position.set(q * (lerp(0.32, 0.105, hook) + 0.110 * out), lerp(-0.42, -0.150, hook) + 0.050 * out + 0.004 * buzz(113 + q * 9), lerp(0.02, 0.120, hook) - 0.075 * out - 0.05 * back); h.rotation.set(0.20 - 0.25 * out, Math.PI - q * 0.35 * out, q * (Math.PI + lerp(0.45, 0.85, hook) - 0.80 * out));
          const curl = lerp(0.15, 0.55, hook) + 0.16 * out; for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) b[`f${i}${FINGERS[j]}${s}`].rotation.set(-curl * (i ? [0.55, 0.9, 0.7][j] : 0.45) - 0.05 * buzz(131 + i * 7) , 0, j || !i ? 0 : q * (i - 2.5) * 0.10 * out);
        }
        for (let k = 0; k < 4; k++) {
          const q = k & 1 ? -1 : 1, layer = k >> 1, h = b[`hand${q > 0 ? 'L' : 'R'}`], late = snap(q > 0 ? 138 : 150, q > 0 ? 268 : 280, ms); _g.set(h.position.x - q * 0.052 * (1 - late) - q * 0.02 * late, h.position.y + 0.165, h.position.z + 0.016);
          for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
            const u = c / (C - 1), v = r / (R - 1), a = u * 1.35, sway = Math.sin(v * 5 + t * 9 + k) * 0.006 * v, len = layer ? 0.44 : 0.56, x0 = q * (Math.sin(a) * (0.118 + 0.03 * v) - 0.003), y0 = 0.150 - len * v - 0.05 * u * u, z0 = Math.cos(a) * 0.122 + 0.010 + layer * 0.010 + 0.008 * Math.sin(u * 15 + v * 4 + k * 2) * smooth(0.05, 0.4, v) + sway;
            // What the hand holds goes with it; what is above tears off the hood and what is below swings after it.
            const hold = Math.exp(-(((v - 0.42) / 0.34) ** 2)) * (1 - 0.72 * u), pull = hold * Math.max(hook * 0.25, late), wide = late * (0.115 * smooth(0, 0.35, v) + 0.12 * v) * (1 - 0.65 * u), pleat = late * 0.014 * Math.sin(u * 27 + v * 6 + k) * (1 - u);
            pos.setXYZ(k * n + r * C + c, lerp(x0, _g.x + q * u * 0.075, pull) + q * wide * (1 - pull), lerp(y0, _g.y - (v - 0.42) * 0.30, pull) + 0.03 * late * (1 - v) * (1 - u), lerp(z0, _g.z + 0.004 * layer, pull) + pleat + 0.05 * late * v * Math.sin(t * 21 + k + v * 3) * 0.6);
          }
        } pos.needsUpdate = true; g.computeVertexNormals(); (veil.material as THREE.MeshStandardMaterial).opacity = 0.96 * (1 - smooth(600, 740, ms));
        ink.at((ms - 565) / 255, seed, 0, 0.04, 0.78);
        view.dark = Math.max(0.55 * come, 0.86 * rip) * (1 - smooth(700, 815, ms)); view.shake = Math.max(0.35 * (1 - smooth(0, 160, ms)) * come, 0.55 * Math.exp(-Math.max(0, ms - 140) / 70) * (ms > 138 ? 1 : 0), jaw * (0.95 - 0.35 * peak)) * (1 - gone);
        view.roll = side * -0.05 * rip * (1 - gone); view.pitch = 0.05 * peak * (1 - gone); Object.assign(view.chin, { color: 0x9fe6f2, intensity: lerp(0.14, 0.34, come) + 0.36 * rip * (1 - gone) - 0.2 * back + (gentle ? 0 : 0.10 * rage * Math.sign(Math.sin(t * 71))), x: 0.03 * side, y: -0.27, z: -0.345 });
      },
    };
  },
};
