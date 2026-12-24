// Fire drill: a strip that counts down, and then amber lamps that turn under every red one while the doors stand open.
import * as THREE from 'three';
import { DRILL_WARN } from '../../../../shared/pacing';
import type { Make } from '../../horror/events/types';
import { cls, h, show, text } from '../../ui/dom';
import { mmss, strips } from '../strips';
import { planOf } from '../ward';

/** Metres a beam reaches, and turns in rad/s. */
const REACH = 5.5, SPIN = 4.2;
/** A dome and two beams opposite each other, dark at their far ends. No lamp: the number of lamps is compiled into every shader. */
function shape(): THREE.BufferGeometry {
  const at: number[] = [], ink: number[] = [], add = (x: number, y: number, z: number, k: number) => { at.push(x, y, z); ink.push(1.5 * k, 0.62 * k, 0.06 * k); };
  const dome = new THREE.SphereGeometry(0.11, 10, 7).toNonIndexed(), p = dome.attributes.position; for (let i = 0; i < p.count; i++) add(p.getX(i), p.getY(i), p.getZ(i), 1); dome.dispose();
  for (const s of [-1, 1]) for (const flat of [false, true]) { const w = 0.9, a = flat ? [w, 0] : [0, w]; add(0, 0, 0, 0.5); add(-a[0], -a[1], s * REACH, 0); add(a[0], a[1], s * REACH, 0); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(ink, 3)); return g;
}

export const make: Make = stage => {
  const say = h('span', { role: 'status' }), left = h('b', { 'aria-hidden': 'true' }), el = h('div', { class: 'strip drill', hidden: true, 'data-qa': 'drill' }, say, left); strips(stage.ui).append(el);
  const lamps = new THREE.InstancedMesh(shape(), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, fog: false }), 16); lamps.name = 'drill_lamps'; lamps.count = 0; lamps.visible = false; lamps.frustumCulled = false; stage.scene.add(lamps);
  let spots: readonly THREE.Vector3[] = [], t = 0; const _m = new THREE.Matrix4();
  return {
    build(w) { const p = planOf(w); lamps.visible = !!p; spots = p ? p.strobes.slice(0, 16) : []; },
    clear() { lamps.count = 0; show(el, false); },
    update(dt) {
      const s = stage.shift, open = !!s && s.drill_open > 0, soon = !!s && !open && s.drill >= 0 && s.drill <= DRILL_WARN; show(el, open || soon); cls(el, 'now', open); cls(el, 'calm', stage.gentle);
      if (open) { text(say, 'FIRE DRILL. ALL DOORS OPEN'); text(left, mmss(s!.drill_open)); } else if (soon) { text(say, 'FIRE DRILL IN'); text(left, mmss(s!.drill)); }
      lamps.count = open ? spots.length : 0; if (!open) return; t += stage.gentle ? 0 : dt * SPIN;
      spots.forEach((p, i) => lamps.setMatrixAt(i, _m.makeRotationY(t + i * 1.9).setPosition(p.x, p.y - 0.2, p.z))); lamps.instanceMatrix.needsUpdate = true;
    },
  };
};
