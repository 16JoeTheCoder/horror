// What stands in the way: which corners of St. Jude the four floods reach, and which corners an eye can see at all. Both ask the
// walls of the server. The props are sorted by it, so that a pail behind three walls costs nothing.
import * as THREE from 'three';
import type { Plan } from './plan';
import { DEEP } from './plan';
import type { Slab } from './Site';

const _q = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _f = new THREE.Vector3();
/** Does the way from a to b run through this box? */
function cuts(s: { slab: Slab; back: THREE.Matrix4 }, a: THREE.Vector3, b: THREE.Vector3): boolean {
  _a.copy(a).applyMatrix4(s.back); _b.copy(b).applyMatrix4(s.back); let t0 = 0, t1 = 1;
  for (let i = 0; i < 3; i++) { const o = _a.getComponent(i), d = _b.getComponent(i) - o, h = s.slab.h[i]; if (Math.abs(d) < 1e-6) { if (Math.abs(o) > h) return false; continue; } const u = (-h - o) / d, v = (h - o) / d; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); if (t0 >= t1) return false; } return true;
}

/** From here one sees down into the basement, or up out of it: from below, or near the head of its two stairs. */
const HEADS = [new THREE.Vector3(-9.6, 0, 52.5), new THREE.Vector3(-50.5, 0, 6)];
export const below = (eye: THREE.Vector3): boolean => eye.y < 0 || HEADS.some(h => h.distanceToSquared(eye) < 24 * 24);
/** Metres round the eye in which everything counts as seen, seconds a place stays seen, places tested per frame. */
const NEAR = 9, STAY = 1.5, STEP = 12, CELL = 4;
interface Spot { lo: THREE.Vector3; hi: THREE.Vector3; until: number; deep: boolean }

export class Sight {
  readonly eye = new THREE.Vector3(0, -1e4, 0); readonly spots: Spot[] = []; private keys = new Map<string, number>(); private walls: { slab: Slab; back: THREE.Matrix4 }[]; private next = 0; private t = 0; private lit = new Map<string, number>();
  constructor(readonly plan: Plan, slabs: readonly Slab[]) { this.walls = slabs.filter(s => s.role === 'wall').map(slab => ({ slab, back: slab.m.clone().invert() })); }
  blocked(a: THREE.Vector3, b: THREE.Vector3): boolean {
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y), z0 = Math.min(a.z, b.z), z1 = Math.max(a.z, b.z);
    for (const s of this.walls) { const { lo, hi } = s.slab; if (lo.x > x1 || hi.x < x0 || lo.y > y1 || hi.y < y0 || lo.z > z1 || hi.z < z0) continue; if (cuts(s, a, b)) return true; } return false;
  }

  /** The place a point belongs to: four metres of its room. */
  spot(p: THREE.Vector3): number {
    const room = this.plan.roomAt(p.x, p.y + 0.1, p.z, 0.3), key = `${room} ${Math.floor(p.x / CELL)} ${Math.floor(p.z / CELL)}`; let i = this.keys.get(key);
    if (i === undefined) { i = this.spots.length; this.keys.set(key, i); this.spots.push({ lo: p.clone(), hi: p.clone(), until: 1, deep: p.y < DEEP / 2 }); } const s = this.spots[i]; s.lo.min(p); s.hi.max(p); return i;
  }
  sees(i: number): boolean { return this.spots[i].until > this.t; }
  /** True if something came into view or went out of it. */
  update(dt: number, eye: THREE.Vector3): boolean {
    const far = eye.distanceToSquared(this.eye) > 9; this.eye.copy(eye); let news = far; const was = this.t; this.t += dt; for (const s of this.spots) if (s.until > was && s.until <= this.t) { this.look(s); if (s.until <= this.t) news = true; }
    const n = this.spots.length; for (let k = far ? n : Math.min(n, STEP); k > 0; k--) { const s = this.spots[this.next = (this.next + 1) % n], had = s.until > this.t; if (far) s.until = -1; this.look(s); if (s.until > this.t !== had) news = true; } return news;
  }
  private look(s: Spot) {
    const e = this.eye; if (s.deep && !below(e)) return; _q.set(THREE.MathUtils.clamp(e.x, s.lo.x, s.hi.x), THREE.MathUtils.clamp(e.y, s.lo.y, s.hi.y), THREE.MathUtils.clamp(e.z, s.lo.z, s.hi.z)); let ok = _q.distanceToSquared(e) < NEAR * NEAR && e.y < DEEP / 2 === s.deep;
    // Corners, half a metre further out than what stands there, at the height of a knee and of a head.
    for (let c = 0; c < 9 && !ok; c++) { _q.set(c === 8 ? (s.lo.x + s.hi.x) / 2 : c & 1 ? s.hi.x + 0.5 : s.lo.x - 0.5, c === 8 ? s.lo.y + 1 : c & 2 ? s.hi.y + 1.1 : s.lo.y + 0.35, c === 8 ? (s.lo.z + s.hi.z) / 2 : c & 4 ? s.hi.z + 0.5 : s.lo.z - 0.5); ok = !this.blocked(e, _q); } if (ok) s.until = this.t + STAY;
  }

  /** Light of the four floods at a corner, 0..1 each, 1 = as bright as it gets. The last one is written the wrong way round: a mesh without the numbers reads 0, 0, 0, 1 and stays dark. */
  floods(p: THREE.Vector3, n: THREE.Vector3 | null, out: Uint8Array, at: number): void {
    out[at] = out[at + 1] = out[at + 2] = 0; out[at + 3] = 255; for (const l of this.plan.lamps) {
      if (!l.dir) continue; _d.subVectors(l.p, p); const d = _d.length() || 1e-3; if (d > l.far) continue; const cone = (-_d.dot(l.dir) / d - 0.45) / 0.45, face = n ? n.dot(_d) / d : 0.7; if (cone <= 0 || face <= 0) continue;
      const key = `${l.circuit} ${Math.round(p.x * 20)} ${Math.round(p.y * 20)} ${Math.round(p.z * 20)}`; let free = this.lit.get(key); if (free === undefined) { free = this.blocked(_f.copy(l.p).addScaledVector(l.dir, 0.4), p) ? 0 : 1; this.lit.set(key, free); } if (!free) continue;
      const e = l.power * (0.15 + 0.85 * face) * Math.min(1, cone) / (1 + d * d * 0.045) * (1 - d / l.far) / 3, k = l.circuit - 1, v = Math.round(Math.min(1, e) * 255); out[at + k] = k === 3 ? 255 - v : v;
    }
  }
  /** After the last question about floods. */
  forget(): void { this.lit.clear(); }
}
