// What the builders of St. Jude's shell write into: one Mold per wing and lamp circuit, and questions about the colliders.
import * as THREE from 'three';
import type { SolidInit, Vec3, WorldInit } from '../../../../shared/protocol';
import { bumps, Mold } from '../Mold';
import { heightAt, outside } from '../terrain';
import type { Lamp, Plan } from './plan';
import { Sight } from './Sight';
import { V } from './make';

export type Wing = 'hub' | 'a' | 'b' | 'c' | 'd' | 'deep' | 'yard';
/** A box of the server. Those that stand straight are kept in world axes, `m` only moves them. */
export interface Slab { i: number; s: SolidInit; m: THREE.Matrix4; h: Vec3; lo: THREE.Vector3; hi: THREE.Vector3; straight: boolean; role: Role }
export type Role = 'wall' | 'booth' | 'glass' | 'prop' | 'shelf' | 'boiler' | 'furnace' | 'cabinet' | 'transformer' | 'generator' | 'altar' | 'desk' | 'catwalk' | 'rail' | 'step' | 'tub';
const SIZE: readonly (readonly [Role, number, number, number])[] = [['prop', 0.36, 0.42, 0.95], ['prop', 1, 0.35, 0.5], ['prop', 0.5, 0.4, 1], ['prop', 0.38, 1, 0.34], ['prop', 0.34, 0.48, 0.36], ['tub', 0.5, 0.6, 1], ['boiler', 1.6, 1.5, 1.4], ['furnace', 0.9, 1.4, 2.2], ['cabinet', 0.3, 1, 1.1], ['transformer', 0.7, 1, 0.5], ['generator', 1.3, 0.7, 0.35], ['altar', 1.1, 0.5, 0.55], ['desk', 1.9, 0.45, 0.4], ['catwalk', 9.9, 0.08, 1.2], ['rail', 9.8, 0.05, 0.05]];
const near = (a: number, b: number) => Math.abs(a - b) < 4e-3;
function roleOf(s: SolidInit): Role {
  const [x, y, z] = s.half; for (const [r, a, b, c] of SIZE) if (near(x, a) && near(y, b) && near(z, c)) return r;
  if (y < 0.07) return 'shelf'; if (near(x, 0.25) && near(z, 1.1)) return 'step';
  if (Math.hypot(s.p[0], s.p[2]) < 7.6 && s.p[1] < 6.5) return near(z, 0.06) ? 'glass' : 'booth'; return 'wall';
}

export class Site {
  readonly w: WorldInit; readonly slabs: Slab[]; readonly sight: Sight; private molds = new Map<string, { wing: Wing; circuit: number; m: Mold }>();
  constructor(readonly plan: Plan) {
    this.w = plan.w; const q = new THREE.Quaternion();
    const lift = plan.one('hub_lift');
    this.slabs = plan.w.solids.map((s, i) => {
      const yaw = 2 * Math.atan2(s.q[1], s.q[3]), quarter = yaw / (Math.PI / 2), straight = Math.abs(quarter - Math.round(quarter)) < 1e-3, turned = straight && Math.round(quarter) % 2 !== 0, h: Vec3 = turned ? [s.half[2], s.half[1], s.half[0]] : [...s.half], p = V(...s.p);
      const m = straight ? new THREE.Matrix4().makeTranslation(p) : new THREE.Matrix4().compose(p, q.fromArray(s.q).normalize(), V(1, 1, 1)), r = straight ? h : [Math.hypot(h[0], h[2]), h[1], Math.hypot(h[0], h[2])];
      return { i, s, m, h, lo: V(p.x - r[0], p.y - r[1], p.z - r[2]), hi: V(p.x + r[0], p.y + r[1], p.z + r[2]), straight, role: lift && s.p[1] < 2 && Math.hypot(s.p[0] - lift.p[0], s.p[2] - lift.p[2]) < 1.2 ? 'prop' : roleOf(s) };
    }); this.sight = new Sight(plan, this.slabs);
  }
  /** Corners of `circuit` >= 0 glow with that lamp; -1 = whatever lamp is nearest. */
  mold(wing: Wing, circuit = -1): Mold { const key = `${wing}${circuit}`; let o = this.molds.get(key); if (!o) this.molds.set(key, o = { wing, circuit, m: new Mold() }); return o.m; }
  *of(role: Role): Generator<Slab> { for (const s of this.slabs) if (s.role === role) yield s; }
  /** The room in front of a face, the opening of a door counted in. */
  room(x: number, y: number, z: number): number { const r = this.plan.roomAt(x, y, z, 0.01); return r >= 0 ? r : this.plan.roomAt(x, y, z, 0.27); }
  wingAt(x: number, y: number, z: number): Wing { const r = this.room(x, y, z); if (r < 0) return y < -0.4 ? 'deep' : 'yard'; const w = this.plan.rooms[r].wing; return w < 0 ? 'hub' : (['a', 'b', 'c', 'd', 'deep'] as const)[w]; }
  /** Metres from here back to the first wall. */
  wallBehind(p: Vec3, yaw: number): number { const x = -Math.sin(yaw), z = -Math.cos(yaw), q = V(); for (let d = 0; d < 1; d += 0.01) { q.set(p[0] + x * d, p[1], p[2] + z * d); if (this.slabs.some(s => (s.role === 'wall' || s.role === 'booth' || s.role === 'boiler' || s.role === 'generator') && within(s, q))) return d; } return 0; }
  solid(p: THREE.Vector3, list: readonly Slab[] = this.slabs): boolean { return list.some(s => (s.role === 'wall' || s.role === 'booth') && within(s, p)); }

  /** Shade, roof and lamp light on every corner. Grime gathers in corners, runs from the ceilings and climbs from the floors. */
  *finish(): Generator<[Wing, THREE.BufferGeometry[]]> {
    const by = new Map<Wing, THREE.BufferGeometry[]>(), b = V(), P = this.plan;
    for (const { wing, circuit, m } of this.molds.values()) {
      if (!m.count) continue; const g = m.finish((p, n, o) => {
        b.copy(p).addScaledVector(n, 0.12); const i = this.room(b.x, b.y, b.z);
        if (i < 0) { const y = heightAt(this.w, b.x, b.z), low = p.y < -0.3; o.open = low ? 0.35 : 1; o.k = (0.62 + 0.38 * Math.min(1, Math.max(0, (p.y - y) / 0.9))) * (0.86 + 0.2 * bumps(p.x * 0.5, p.y * 0.35, p.z * 0.5)); }
        else {
          const r = P.rooms[i], edge = Math.min(1, Math.max(0, -outside(r.r, p.x, p.z) / 0.7)), down = Math.max(0, r.top - p.y), wall = Math.abs(n.y) < 0.5, damp = bumps(p.x * 0.45 + 3, p.y * 0.2, p.z * 0.45), streak = wall ? Math.max(0, bumps(p.x * 2.1, p.y * 0.12, p.z * 2.1)) * Math.max(0, 1 - down / 2.6) : 0;
          o.open = 0; o.k = (wall ? 0.62 + 0.38 * Math.min(1, down / 0.5 + 0.1) * Math.min(1, (p.y - r.floor) / 0.45 + 0.3) : 0.58 + 0.42 * edge) * (0.84 + 0.24 * damp) * (1 - 0.5 * streak);
        }
        shine(P, b, n, i, o.lamp); if (circuit >= 0) o.lamp.y = circuit;
      });
      // One triangle hangs on one circuit: between two of them the number itself would be blended.
      const a = g.attributes.aLamp.array as Float32Array, at = g.attributes.position.array, nr = g.attributes.normal.array;
      if (circuit < 0) for (let i = 0; i < a.length; i += 9) { const x = (at[i] + at[i + 3] + at[i + 6]) / 3 + nr[i] * 0.12, y = (at[i + 1] + at[i + 4] + at[i + 7]) / 3 + nr[i + 1] * 0.12, z = (at[i + 2] + at[i + 5] + at[i + 8]) / 3 + nr[i + 2] * 0.12, l = nearest(P, x, y, z, this.room(x, y, z)); a[i + 1] = a[i + 4] = a[i + 7] = l ? l.circuit : 0; }
      const flood = new Uint8Array(a.length / 3 * 4), n = V(); for (let i = 0; i < a.length / 3; i++) { n.fromArray(nr, i * 3); b.fromArray(at, i * 3).addScaledVector(n, 0.12); this.sight.floods(b, n, flood, i * 4); } g.setAttribute('aFlood', new THREE.BufferAttribute(flood, 4, true));
      const list = by.get(wing); if (list) list.push(g); else by.set(wing, [g]);
    }
    this.sight.forget(); yield* by;
  }
}
const _d = new THREE.Vector3();
/** The lamp a point belongs to: the nearest in plan of its room. Halls are cut along the lines between two, see `rows`. */
function nearest(P: Plan, x: number, y: number, z: number, room: number): Lamp | null { let best: Lamp | null = null, d = 1e9; for (const l of P.lamps) { if (l.warm || l.dir || l.room !== room) continue; const e = Math.hypot(l.p.x - x, l.p.z - z); if (e < d) { d = e; best = l; } } if (best || room < 0) return best; for (const l of P.lamps) { if (l.warm || l.dir) continue; const e = Math.hypot(l.p.x - x, l.p.y - y, l.p.z - z); if (e < 6.3 && e < d) { d = e; best = l; } } return best; }
/** Lines half way between the lamps of a room, on x and on z. */
export function rows(P: Plan, room: number): [number[], number[]] { const mid = (f: (l: Lamp) => number) => { const a = [...new Set(P.lamps.filter(l => l.room === room && !l.warm && !l.dir).map(l => Math.round(f(l) * 100) / 100))].sort((x, y) => x - y); return a.slice(1).map((v, i) => (v + a[i]) / 2); }; return P.rooms[room]?.style === 'hub' ? [[0], [0]] : [mid(l => l.p.x), mid(l => l.p.z)]; }
/** `Plan.bake` without the floods: a corner knows one circuit, and theirs is dark for most of the night. What a neighbour adds counts half, so that the edge of a dead lamp is soft. Tubes that hang high carry further, or the floors under them would be black. */
export function shine(P: Plan, p: THREE.Vector3, n: THREE.Vector3 | null, room: number, out: THREE.Vector3): THREE.Vector3 {
  const own = nearest(P, p.x, p.y, p.z, room); let sum = 0, warm = 0;
  for (const l of P.lamps) {
    if (l.dir) continue; const high = l.kind === 'tube' && l.room >= 0 && l.p.y - P.rooms[l.room].floor > 3.9, far = high ? 14 : l.far, d2 = _d.subVectors(l.p, p).lengthSq(); if (d2 > far * far || (l.room !== room && (l.room < 0 || room < 0 || d2 > 40))) continue;
    const d = Math.sqrt(d2) || 1e-3, face = n ? 0.2 + 0.8 * Math.max(0, n.dot(_d) / d) : 0.8, e = l.power * face / (0.5 + d2 * (high ? 0.17 : 0.45)) * (1 - d / far) ** 2 * (l.room !== room ? 0.35 : 1); if (l.warm) warm += e; else sum += l === own ? e : e * 0.5;
  }
  return out.set(Math.min(sum, 3), own?.circuit ?? 0, Math.min(warm, 3));
}
const _l = new THREE.Vector3(), _i = new THREE.Matrix4();
export function within(s: Slab, p: THREE.Vector3): boolean {
  if (p.x < s.lo.x || p.x > s.hi.x || p.y < s.lo.y || p.y > s.hi.y || p.z < s.lo.z || p.z > s.hi.z) return false; if (s.straight) return true;
  _l.copy(p).applyMatrix4(_i.copy(s.m).invert()); return Math.abs(_l.x) < s.h[0] && Math.abs(_l.y) < s.h[1] && Math.abs(_l.z) < s.h[2];
}
