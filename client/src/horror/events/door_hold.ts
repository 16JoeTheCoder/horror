// Something leans on the other side of this door. It gives a hand's breadth, and is slammed. The sound of it is in audio/events/jude.ts.
import * as THREE from 'three';
import type { BreakableInit } from '../../../../shared/protocol';
import { Fixtures } from '../../world/Fixtures';
import { Hint } from '../../world/props/gear';
import type { Make } from './types';

/** How far it gives, seconds until it has, and how fast it is back. */
const CRACK = 15 * Math.PI / 180, GIVE = 0.62, SLAM = 0.07, OVER = 1.5;
/** From how near you can push, and how far a push of yours alone moves it. */
const NEAR = 2.0, PUSH = 1.6 * Math.PI / 180;
interface Held { b: BreakableInit; node: THREE.Object3D | null; need: number; /** Since it gave, -1 = it stands. */ t: number; slammed: boolean; angle: number }
const UP = new THREE.Vector3(0, 1, 0), _v = new THREE.Vector3(), _h = new THREE.Vector3();

export const make: Make = stage => {
  const batch = Fixtures.of(stage.scene).batch, held = new Map<number, Held>(), hint = new Hint(stage.ui, 'door-hint'); let time = 0;
  /** The leaf is an instance that follows a node (Breakables.ts), and a shut one stands exactly in its frame. */
  const leaf = (b: BreakableInit) => (batch as unknown as { nodes: (THREE.Object3D | null)[] }).nodes.find(n => n && Math.abs(n.position.x - b.p[0]) < 0.06 && Math.abs(n.position.z - b.p[2]) < 0.06 && Math.abs(n.position.y - b.p[1]) < 0.06) ?? null;
  // Round the same hinges as when it is really opened.
  const hang = (o: Held, a: number) => {
    if (!o.node || a === o.angle) return; o.angle = a; const b = o.b; _v.set(b.half[0], 0, b.half[2]).applyAxisAngle(UP, a).add(_h.set(-b.half[0], 0, -b.half[2])).applyAxisAngle(UP, b.yaw); o.node.position.set(b.p[0] + _v.x, b.p[1] + _v.y, b.p[2] + _v.z); o.node.rotation.set(0, b.yaw + a, 0); o.node.updateMatrixWorld(true); batch.dirty = true;
  };
  const rest = (o: Held) => { if (o.angle) hang(o, 0); held.delete(o.b.id); };
  return {
    clear() { for (const o of [...held.values()]) rest(o); hint.hide(); },
    event(e) {
      if (e.kind !== 'door_hold' || stage.mode !== 'playing') return; let o = held.get(e.door);
      // Let go: from here on Breakables.ts hangs it where it belongs.
      if (!e.need) { if (o) rest(o); return; }
      if (!o) { const b = stage.world?.breakables.find(b => b.id === e.door); if (!b) return; held.set(b.id, o = { b, node: leaf(b), need: e.need, t: -1, slammed: false, angle: 0 }); }
      o.need = e.need; if (e.cracked && o.t < 0) { o.t = 0; o.slammed = false; }
    },
    snapshot(s) { if (s.breakables) for (const d of s.breakables) { const o = held.get(d.id); if (o && (d.hp <= 0 || d.on)) held.delete(d.id); } },
    update(dt) {
      time += dt; hint.update(dt); const me = stage.me, c = stage.camera.position;
      for (const o of held.values()) {
        const b = o.b, d = Math.hypot(b.p[0] - c.x, b.p[2] - c.z), near = !!me && stage.fps.alive && d < NEAR && Math.abs(b.p[1] + 1.4 - c.y) < 1.6, push = near && stage.input.held('KeyF'); if (near) hint.say(o.need > 1 ? `NEED ${o.need} TO PUSH` : 'SHOOT OR FLARE');
        let a = 0; const shake = stage.gentle ? 0.4 : 1;
        if (o.t >= 0) {
          o.t += dt; const k = Math.min(1, o.t / GIVE);
          if (o.t < GIVE) a = CRACK * (k * k * (3 - 2 * k)) * (0.90 + 0.10 * Math.sin(o.t * 71) * shake); // in jerks, against a weight
          else { a = CRACK * Math.max(0, 1 - (o.t - GIVE) / SLAM); if (!a) { if (!o.slammed) { o.slammed = true; stage.fps.jolt(Math.max(0, 1 - d / 9) * 2.2); } a = 0.020 * Math.exp(-(o.t - GIVE - SLAM) * 7) * Math.abs(Math.sin(o.t * 58)); } }
          if (o.t > OVER) { o.t = -1; a = 0; }
        } else if (push) a = PUSH * (0.45 + 0.35 * Math.sin(time * 43) * shake + 0.2 * Math.sin(time * 9));
        hang(o, Math.max(0, a));
      }
    },
  };
};
