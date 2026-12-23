// Bear traps. The snapshot says which are open; the jaws take care of getting there: shut in two frames, with a rattle,
// and open slowly, by hand. All of them are instances of PartBatch, so there is no draw call per trap or per state.
import * as THREE from 'three';
import type { GameEvent, PlayerSnap, TrapSnap, WorldInit } from '../../../shared/protocol';
import { heightAt } from '../world/terrain';
import type { PartBatch } from './PartBatch';
import type { Toys } from './Toys';

/** Angle of a jaw off upright: armed, empty, and round a shin. */
const OPEN = 1.40, SHUT = 0.02, SHIN = 0.24, REACH = 0.62;
const _n = new THREE.Vector3(), _q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
interface Unit { id: number; root: THREE.Object3D; a: THREE.Object3D; b: THREE.Object3D; set: boolean; angle: number; v: number; bit: number; seen: number; still: boolean }

export class Traps {
  private units = new Map<number, Unit>(); private w: WorldInit | null = null; private run = 0;
  constructor(private scene: THREE.Object3D, private toys: Toys, private parts: PartBatch) {}
  /** On every WorldInit. */
  build(w: WorldInit) { this.clear(); this.w = w; }

  /** With every snapshot that has a list. */
  sync(list: readonly TrapSnap[]) {
    this.run++;
    for (const t of list) {
      let u = this.units.get(t.id); if (!u) { u = this.spawn(t); this.units.set(t.id, u); }
      u.seen = this.run; if (u.set !== t.set) { u.set = t.set; u.still = false; }
    }
    for (const u of this.units.values()) if (u.seen !== this.run) { this.parts.release(u.root); u.root.removeFromParent(); this.units.delete(u.id); }
  }
  /** The `trap` event: a snap closes the jaws at once, on a leg if it has a target. */
  event(e: GameEvent) { if (e.kind !== 'trap') return; const u = this.units.get(e.id); if (!u) return; if (e.what === 'snap') { u.set = false; u.still = false; u.v = -26; u.bit = e.target ? 2.5 : 0; } else if (e.what === 'arm') { u.set = true; u.still = false; u.bit = 0; } }

  update(dt: number) {
    const h = Math.min(dt, 0.033);
    for (const u of this.units.values()) {
      if (u.bit > 0 && (u.bit -= dt) <= 0) u.still = false; if (u.still) continue;
      const to = u.set ? OPEN : u.bit > 0 ? SHIN : SHUT;
      if (u.set) { u.v = 0; u.angle += (to - u.angle) * (1 - Math.exp(-5 * h)); }
      else { u.v -= 420 * h; u.angle += u.v * h; if (u.angle < to) { u.angle = to; u.v = Math.abs(u.v) > 3 ? -u.v * 0.22 : 0; } }
      if (Math.abs(u.angle - to) < 2e-3 && Math.abs(u.v) < 0.5) { u.angle = to; u.v = 0; u.still = true; } this.lay(u);
    }
  }
  /** The plate that holds this player, for Avatar.snare. */
  under(p: PlayerSnap): THREE.Vector3 | null {
    if (p.snare_t <= 0) return null; let best: THREE.Vector3 | null = null, d = REACH * REACH;
    for (const u of this.units.values()) { if (u.set) continue; const q = u.root.position, r = (q.x - p.p[0]) ** 2 + (q.z - p.p[2]) ** 2; if (r < d) { d = r; best = q; } } return best;
  }

  private lay(u: Unit) { u.a.rotation.x = u.angle; u.b.rotation.x = -u.angle; }
  private spawn(t: TrapSnap): Unit {
    const root = this.toys.jaws(); root.name = `trap_${t.id}`; root.position.fromArray(t.p);
    if (this.w) { const w = this.w, x = t.p[0], z = t.p[2], r = 0.3; _n.set(heightAt(w, x - r, z) - heightAt(w, x + r, z), 2 * r, heightAt(w, x, z - r) - heightAt(w, x, z + r)).normalize(); root.quaternion.setFromUnitVectors(UP, _n); } root.quaternion.multiply(_q.setFromAxisAngle(UP, t.yaw));
    const u: Unit = { id: t.id, root, a: root.getObjectByName('jaw_a')!, b: root.getObjectByName('jaw_b')!, set: t.set, angle: t.set ? OPEN : SHUT, v: 0, bit: 0, seen: 0, still: true }; this.lay(u); this.scene.add(root); this.parts.adopt(root); return u;
  }
  clear() { for (const u of this.units.values()) { this.parts.release(u.root); u.root.removeFromParent(); } this.units.clear(); }
  dispose() { this.clear(); }
}
