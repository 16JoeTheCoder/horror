// The hour of the night: a red LED clock on the desk and the same time in the corner of the picture. It also tells the rest of ui/ what the shift is doing.
import * as THREE from 'three';
import { hourOf } from '../../../../shared/pacing';
import type { Make } from '../../horror/events/types';
import { h, show, text } from '../../ui/dom';
import { jude } from '../../ui/Watch';
import { Sign } from '../ward';

/** The clock moves in steps of ten minutes: one that counts seconds is a stopwatch. */
function hour(left: number, length: number): string { const m = Math.floor(hourOf(left, length) * 6 + 1e-6) * 10, o = Math.floor(m / 60); return `${o || 12}:${String(m % 60).padStart(2, '0')} AM`; }

export const make: Make = stage => {
  const corner = h('div', { class: 'hour overdesk', hidden: true, 'data-qa': 'hour' }); stage.ui.append(corner);
  const sign = new Sign(256, 80, (g, s) => { g.fillStyle = '#0a0807'; g.fillRect(0, 0, 256, 80); g.fillStyle = '#ff4a2e'; g.font = "700 50px ui-monospace, 'DejaVu Sans Mono', monospace"; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, 128, 42, 240); });
  // Named like the screens: no security picture shows it (NEVER in world/jude/Cctv.ts).
  const led = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.1375), new THREE.MeshBasicMaterial({ map: sign.map, fog: false })); led.name = 'screen_clock'; led.visible = false; led.matrixAutoUpdate = false; stage.scene.add(led);
  const tell = () => { jude.shift = stage.shift; jude.scaling = stage.scaling; };
  return {
    build(w) {
      const d = w.map_id === 'st_jude' ? w.landmarks.find(l => l.key === 'desk') : undefined; led.visible = !!d; if (!d) return;
      led.matrix.makeRotationY(Math.PI).setPosition(d.p[0], d.p[1] + 0.9 + 0.64, d.p[2] + 1.2); led.matrixWorldNeedsUpdate = true; sign.say('12:00 AM'); // on the voltmeter between the two sets
    },
    clear() { jude.shift = null; jude.scaling = null; show(corner, false); },
    snapshot() { if (stage.mode === 'playing') tell(); },
    update() {
      tell(); const s = stage.shift, m = stage.snap, on = !!s && !!m && m.mode === 'watch' && s.length > 0; show(corner, on); if (!on) return;
      const t = s!.overtime || s!.vote > 0 ? '6:00 AM' : hour(m!.match.timer, s!.length); text(corner, t); sign.say(t);
    },
  };
};
