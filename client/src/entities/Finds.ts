// Pickups that are models and not litter: the magazine somebody threw away, a fuse core, the shotgun and what goes on a gun
// (those lie in a tray that Drops.ts draws, like all the rest).
import * as THREE from 'three';
import type { PickupSnap } from '../../../shared/protocol';
import type { PartBatch } from './PartBatch';
import type { Toys } from './Toys';
import { lying } from './Weapons';

/** Black steel on black earth: the magazine is painted lighter than the one in the gun. */
const BRIGHT = new THREE.Color(2.1, 2.0, 1.8), CLEAN = new THREE.Color(1.45, 1.42, 1.35);
/** Height of the floor of the tray, metres. */
export const TRAY = 0.035;

export class Finds {
  private shown = new Map<number, { o: THREE.Object3D; core: boolean; seen: number }>(); private last: readonly PickupSnap[] | null = null; private run = 0;
  constructor(private scene: THREE.Object3D, private toys: Toys, private parts: PartBatch) {}

  /** Every frame, with the same list that Drops gets. Only a new list costs anything. */
  sync(list: readonly PickupSnap[], dt: number) {
    this.toys.breathe(this.parts, dt); if (list === this.last) return; this.last = list; this.run++;
    for (const d of list) {
      let u = this.shown.get(d.id);
      if (d.kind !== 'mag' && d.kind !== 'core') {
        if (!u) { const o = lying(d.kind); if (!o) continue; this.shown.set(d.id, u = { o, core: false, seen: 0 }); this.scene.add(o); this.parts.adopt(o); o.traverse(m => { if ((m as THREE.Mesh).isMesh) this.parts.tint(m as THREE.Mesh, CLEAN); }); o.rotation.y = d.id * 2.4 + (d.kind === 'shotgun' ? Math.PI / 2 : 0.5); o.scale.setScalar(d.kind === 'shotgun' ? 1.1 : 1.45); }
        u.seen = this.run; u.o.position.fromArray(d.p); u.o.position.y += TRAY; continue;
      }
      if (!u) {
        const core = d.kind === 'core', o = core ? this.toys.core() : this.toys.magazine(); this.shown.set(d.id, u = { o, core, seen: 0 }); this.scene.add(o); this.parts.adopt(o); if (!core) this.parts.tint(o.children[0] as THREE.Mesh, BRIGHT);
        // A magazine lies on its side, a third larger than life, or nobody would ever find it again. A core stands where it was put, a little crooked.
        if (core) o.rotation.set(0.05, d.id * 2.4, 0.04); else { o.rotation.set(0, d.id * 2.4, Math.PI / 2 - 0.12, 'YXZ'); o.scale.setScalar(1.35); }
      }
      u.seen = this.run; u.o.position.fromArray(d.p); if (!u.core) u.o.position.y += 0.012 + (u.o.userData.flat as number) * 0.675;
    }
    this.shown.forEach((u, id) => { if (u.seen !== this.run) this.gone(id); });
  }
  private gone(id: number) { const u = this.shown.get(id)!; this.parts.release(u.o); if (u.core) this.toys.drop(u.o); else u.o.removeFromParent(); this.shown.delete(id); }
  clear() { this.last = null; for (const id of [...this.shown.keys()]) this.gone(id); }
  dispose() { this.clear(); }
}
