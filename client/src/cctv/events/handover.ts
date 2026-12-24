// Whoever sits at the desk has to be relieved. Fifteen seconds before that it says so, and when nobody came a shutter falls over both screens.
import * as THREE from 'three';
import { HANDOVER_WARN } from '../../../../shared/pacing';
import type { Make } from '../../horror/events/types';
import { h, show, text } from '../../ui/dom';
import { atDesk } from '../../ui/Watch';
import { screenPose } from '../../world/jude/fixtures';
import { strips } from '../strips';
import { planOf, Sign } from '../ward';

export const make: Make = stage => {
  const say = h('span', { role: 'status' }), left = h('b', { 'aria-hidden': 'true' }), el = h('div', { class: 'strip swap', hidden: true, 'data-qa': 'handover' }, say, left); strips(stage.ui).append(el);
  const sign = new Sign(384, 216, (g, s) => {
    g.fillStyle = '#4b5250'; g.fillRect(0, 0, 384, 216); g.fillStyle = '#2c3130'; for (let y = 0; y < 216; y += 18) g.fillRect(0, y, 384, 5);
    g.fillStyle = '#0c0f0e'; g.fillRect(34, 66, 316, 84); g.fillStyle = '#ffb45e'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = "700 38px 'Barlow Condensed', 'Arial Narrow', sans-serif"; g.fillText(s, 192, 109, 300);
  });
  // Two of them in one draw call. count 0 draws nothing, but the shader is there before the first one falls.
  const shut = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.14, 0.65), new THREE.MeshBasicMaterial({ map: sign.map, fog: false }), 2); shut.name = 'screen_shutter'; shut.count = 0; shut.visible = false; shut.frustumCulled = false; stage.scene.add(shut);
  const _m = new THREE.Matrix4(), rest: THREE.Matrix4[] = []; let k = 0;
  const lay = () => { rest.forEach((m, i) => shut.setMatrixAt(i, _m.makeTranslation(0, 0.325 * (1 - k), 0.012).scale(_s.set(1, Math.max(k, 0.001), 1)).premultiply(m))); shut.instanceMatrix.needsUpdate = true; };
  return {
    build(w) { const p = planOf(w); shut.visible = !!p; rest.length = 0; if (p) rest.push(screenPose(p, 0), screenPose(p, 1)); },
    clear() { k = 0; shut.count = 0; show(el, false); },
    update(dt) {
      const s = stage.shift, me = stage.me, locked = !!s && s.locked > 0, soon = !!s && !locked && s.handover >= 0 && s.handover <= HANDOVER_WARN; show(el, soon && !!me && !me.dead);
      if (soon && me) { text(say, atDesk(me) ? 'SWAP IN' : 'RELIEVE THE DESK'); text(left, String(Math.ceil(s!.handover))); }
      const to = locked ? 1 : 0; if (locked) sign.say(`DESK LOCKED ${Math.ceil(s!.locked)}`);
      if (k !== to) { k = stage.gentle ? to : THREE.MathUtils.clamp(k + Math.sign(to - k) * dt * 5, 0, 1); shut.count = k > 0 ? 2 : 0; lay(); }
    },
  };
};
const _s = new THREE.Vector3();
