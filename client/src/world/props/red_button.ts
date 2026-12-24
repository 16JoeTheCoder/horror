// The one that nobody should press. It always clicks; once a match it does something.
import * as THREE from 'three';
import { glass } from '../../fps/Glass';
import type { Make } from '../../horror/events/types';
import { Gear, piece, solid } from './gear';

/** Metres the cap goes in, seconds down and up again, and how far the light of a real one is blinding. */
const DEEP = 0.020, DOWN = 0.05, UP = 0.38, BLIND = 18;
export const make: Make = stage => {
  const gear = Gear.of(stage.scene), stripe = (x: number) => ({ g: new THREE.BoxGeometry(0.020, 0.052, 0.003), c: [0.010, 0.010, 0.011] as const, at: [x, 0.086, 0.0215] as const, turn: [0, 0, -0.6] as const });
  const box = solid([
    { g: new THREE.BoxGeometry(0.22, 0.22, 0.040), c: [0.72, 0.42, 0.015], kind: 'gunpaint', rough: 0.5 }, stripe(-0.075), stripe(-0.025), stripe(0.025), stripe(0.075),
    { g: new THREE.CylinderGeometry(0.076, 0.082, 0.026, 28).rotateX(Math.PI / 2), c: [0.16, 0.165, 0.17], kind: 'metal', rough: 0.35, at: [0, -0.018, 0.030] }, ...[[-1, -1], [1, -1]].map(([x, y]) => ({ g: new THREE.CylinderGeometry(0.007, 0.007, 0.004, 8).rotateX(Math.PI / 2), c: [0.3, 0.3, 0.3] as const, kind: 'metal' as const, at: [x * 0.093, y * 0.093, 0.022] as const })),
  ]), cap = solid([{ g: new THREE.SphereGeometry(0.060, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.42, 1).rotateX(Math.PI / 2), c: [0.75, 0.012, 0.010], kind: 'glow', at: [0, 0, 0.026] }, { g: new THREE.CylinderGeometry(0.060, 0.060, 0.028, 28, 1, true).rotateX(Math.PI / 2), c: [0.45, 0.008, 0.008], kind: 'eye', at: [0, 0, 0.012] }]);
  interface One { id: number; node: THREE.Group; cap: THREE.Mesh; t: number } let list: One[] = [], time = 0; const lit = new THREE.Color();
  return {
    build(w) {
      for (const o of list) o.node.removeFromParent(); list = [];
      for (const i of w.interacts) if (i.kind === 'red_button') { const node = gear.add(new THREE.Group()), top = piece(cap); node.add(piece(box), top); top.position.set(0, -0.018, 0.040); node.position.fromArray(i.p); node.rotation.y = i.yaw; list.push({ id: i.id, node, cap: top, t: 9 }); }
    },
    clear() { for (const o of list) { o.node.visible = false; o.t = 9; } glass.flood = 0; gear.sleep(); },
    event(e) {
      if (e.kind !== 'red_button') return; const o = list.find(o => o.id === e.id); if (o) o.t = 0;
      if (e.real && stage.me && !stage.me.dead) { const c = stage.camera.position, d = Math.hypot(e.p[0] - c.x, e.p[1] - c.y, e.p[2] - c.z); if (d < BLIND) glass.flood = Math.max(glass.flood, 1 - 0.5 * d / BLIND); }
    },
    update(dt) {
      time += dt; for (const o of list) {
        o.node.visible = true; o.t = Math.min(9, o.t + dt); const k = o.t < DOWN ? o.t / DOWN : o.t < UP ? 1 - (o.t - DOWN) / (UP - DOWN) : 0; o.cap.position.z = 0.040 - DEEP * k;
        // It breathes, slowly, and blinks when it has been pressed.
        gear.tint(o.cap, lit.setScalar(o.t < 1.4 ? (Math.sin(o.t * 40) > 0 ? 1.8 : 0.5) : 0.62 + 0.30 * Math.sin(time * 1.7)));
      }
      gear.tick();
    },
  };
};
