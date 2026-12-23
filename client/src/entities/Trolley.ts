// The ore trolley of the Hollow Mine as everybody sees it: a tenth of a second in the past, on the same clock as Interp and
// Mule.ts. Its wheels turn with its speed, it rattles over the joints of the rail, and a fuse core glows in it when it has one.
import * as THREE from 'three';
import type { Snapshot, TrolleySnap } from '../../../shared/protocol';
import { TICK_HZ } from '../../../shared/protocol';
import { loadGroups } from '../world/Fixtures';
import type { PartBatch } from './PartBatch';
import type { Toys } from './Toys';

/** Height of the axles, where they sit, their radius, and where a core stands (trolley.sculta). */
const AXLE = 0.27, AT = [-0.48, 0.48], WHEEL = 0.17, BED = 0.45, DELAY = 0.1, KEEP = 24, JOINT = 5;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), clamp = THREE.MathUtils.clamp;
interface Unit { root: THREE.Object3D; tub: THREE.Object3D; axles: THREE.Object3D[]; core: THREE.Object3D | null; spin: number; way: number; jolt: number; v: number; seen: number }

export class Trolleys {
  readonly ready: Promise<void>;
  private units = new Map<number, Unit>(); private buf: { tick: number; list: readonly TrolleySnap[] }[] = []; private offset = NaN; private frame = 0; private geo: [THREE.BufferGeometry, THREE.BufferGeometry] | null = null; private paint = new THREE.MeshStandardMaterial({ roughness: 0.6 });
  constructor(private scene: THREE.Object3D, private toys: Toys, private parts: PartBatch) { this.paint.name = 'toy_painted'; this.ready = loadGroups('/assets/world/trolley.glb').then(take => { this.geo = [take('body')!, take('axle')!]; for (const g of this.geo) parts.batch.geometryId(g); }); } // uploaded now, not when the first one rolls in
  /** On every WorldInit. */
  build() { this.clear(); }
  /** Every snapshot, with the same clock value that Interp gets. */
  push(s: Snapshot, now: number) {
    const L = this.buf, last = L[L.length - 1]; if (last && s.tick < last.tick) return; const e = L.length >= KEEP ? L.shift()! : { tick: 0, list: s.trolleys }; e.tick = s.tick; e.list = s.trolleys; L.push(e);
    const o = now - s.tick / TICK_HZ; if (Number.isNaN(this.offset) || Math.abs(o - this.offset) > 1) this.offset = o; else this.offset += (o - this.offset) * (o < this.offset ? 0.25 : 0.02);
  }
  update(now: number, dt: number) {
    this.frame++; const L = this.buf; if (!L.length || !this.geo) return; const t = (now - this.offset - DELAY) * TICK_HZ; let b = 0; while (b < L.length - 1 && L[b].tick < t) b++;
    const B = L[b], A = L[b > 0 ? b - 1 : 0], span = B.tick - A.tick, k = span > 0 ? clamp((t - A.tick) / span, 0, 1) : 1;
    for (let i = 0; i < B.list.length; i++) {
      const v = B.list[i]; let u = this.units.get(v.id), from = v; if (!u) this.units.set(v.id, u = this.spawn(v.id)); for (let n = 0; n < A.list.length; n++) if (A.list[n].id === v.id) from = A.list[n];
      _a.fromArray(from.p); _b.fromArray(v.p); if (_a.distanceToSquared(_b) > 9) from = v; u.seen = this.frame; const turn = Math.atan2(Math.sin(v.yaw - from.yaw), Math.cos(v.yaw - from.yaw));
      u.root.position.fromArray(from.p).lerp(_b, k); u.root.rotation.set(-(from.pitch + (v.pitch - from.pitch) * k), from.yaw + turn * k, 0);
      const speed = from.v + (v.v - from.v) * k, was = Math.floor(u.way / JOINT); u.way += speed * dt; u.spin = (u.spin + speed * dt / WHEEL) % (Math.PI * 2); for (const a of u.axles) a.rotation.x = u.spin;
      // Every joint is a knock, a sudden stop is a big one.
      if (Math.floor(u.way / JOINT) !== was) u.jolt = Math.min(1, u.jolt + 0.12 * Math.abs(speed)); if (Math.abs(speed - u.v) > 1.5) u.jolt = 1; u.v = speed; u.jolt *= Math.exp(-dt * 7); u.tub.position.y = 0.012 * u.jolt * Math.abs(Math.sin(u.way * 9 + u.jolt * 20)); u.tub.rotation.z = 0.012 * u.jolt * Math.sin(u.way * 7 + u.jolt * 31);
      if (v.core !== !!u.core) { if (v.core) { u.core = this.toys.core(); u.core.position.set(0.05, BED, -0.08); u.core.rotation.set(0.10, 0.7, -0.08); u.tub.add(u.core); } else { this.toys.drop(u.core!); u.core = null; } }
    }
    for (const u of this.units.values()) if (u.seen !== this.frame) u.root.visible = false; else u.root.visible = true;
  }
  /** Where one stands now, for sounds and prompts. */
  at(id: number): THREE.Vector3 | null { return this.units.get(id)?.root.position ?? null; }
  private spawn(id: number): Unit {
    const root = new THREE.Group(), tub = new THREE.Group(), [body, axle] = this.geo!; root.name = `trolley_${id}`; root.rotation.order = 'YXZ'; root.add(tub); tub.add(new THREE.Mesh(body, this.paint)); const axles = AT.map(z => { const m = new THREE.Mesh(axle, this.paint); m.position.set(0, AXLE, z); root.add(m); return m; });
    this.scene.add(root); this.parts.adopt(root); return { root, tub, axles, core: null, spin: id, way: 0, jolt: 0, v: 0, seen: 0 };
  }
  clear() { for (const u of this.units.values()) { if (u.core) this.toys.drop(u.core); this.parts.release(u.root); u.root.removeFromParent(); } this.units.clear(); this.buf.length = 0; this.offset = NaN; }
  dispose() { this.clear(); for (const g of this.geo ?? []) g.dispose(); this.paint.dispose(); }
}
