// Walls, ceilings and floors of St. Jude. A wall is the face of a collider, cut where another one meets it and dressed for the
// room in front of it. A floor is the very ground of the server, cut from the same triangles, a finger above it.
import * as THREE from 'three';
import type { Look } from '../Mold';
import { heightAt } from '../terrain';
import { DARK, OUT, PASSAGES, ROOF, SKIN, STEEL, TRIM } from './plan';
import { L, times, V } from './make';
import type { Site, Slab, Wing } from './Site';
import { rows, within } from './Site';

const CUT = 1.05, YARD = 2.2, LIFT = 0.022, EDGE = 0.245;
const MOSS = L('ground', 0.42, 0.52, 0.36), PARAPET = L('concrete', 0.44, 0.48, 0.44), PARAPET_IN = L('concrete', 0.34, 0.42, 0.36, 0.25), CEIL = L('metal', 0.26, 0.28, 0.28);
const cuts = (lo: number, hi: number, at: readonly number[]) => { const a = [lo, ...at.filter(v => v > lo + 0.012 && v < hi - 0.012).sort((x, y) => x - y), hi]; return a.filter((v, i) => !i || v - a[i - 1] > 0.004 || i === a.length - 1); };

export function walls(site: Site) {
  const P = site.plan, half = P.rooms.map((_, i) => rows(P, i)), solid = site.slabs.filter(s => s.role === 'wall' || s.role === 'booth'), c = V(), n = V(), f = V();
  for (const s of solid) {
    const near = s.straight && s.role === 'wall' ? solid.filter(o => o !== s && o.role === 'wall' && o.lo.x < s.hi.x + 0.3 && o.hi.x > s.lo.x - 0.3 && o.lo.y < s.hi.y + 0.3 && o.hi.y > s.lo.y - 0.3 && o.lo.z < s.hi.z + 0.3 && o.hi.z > s.lo.z - 0.3) : [];
    for (const ax of [0, 1, 2]) for (const e of [-1, 1]) {
      const iu = ax === 0 ? 2 : 0, iv = ax === 1 ? 2 : 1, su = ax === 0 ? -e : ax === 1 ? 1 : e, sv = ax === 1 ? -e : 1, o = [s.s.p[0], s.s.p[1], s.s.p[2]], put = (u: number, v: number, p: THREE.Vector3) => p.setComponent(ax, e * s.h[ax]).setComponent(iu, u * su).setComponent(iv, v * sv).applyMatrix4(s.m);
      n.set(0, 0, 0).setComponent(ax, e).transformDirection(s.m); const lines = (i: number, sign: number) => near.flatMap(q => [(q.lo.getComponent(i) - o[i]) * sign, (q.hi.getComponent(i) - o[i]) * sign]);
      // Between two lamps, too: there one circuit ends and the next begins.
      const mids = (i: number, sign: number) => { put(0, 0, c); const r = site.room(c.x + n.x * 0.2, c.y + n.y * 0.2, c.z + n.z * 0.2); return r < 0 || i === 1 ? [] : half[r][i ? 1 : 0].map(v => (v - o[i]) * sign); };
      const U = cuts(-s.h[iu], s.h[iu], [...lines(iu, su), ...(s.straight ? mids(iu, su) : [])]), base = [...lines(iv, sv), ...(s.straight ? mids(iv, sv) : [])];
      for (let i = 1; i < U.length; i++) {
        const u = (U[i] + U[i - 1]) / 2, more = [...base];
        if (ax !== 1) { put(u, 0, c); for (const y of [s.lo.y + 0.6, c.y, s.hi.y - 0.3]) { const r = site.room(c.x + n.x * 0.2, y, c.z + n.z * 0.2); if (r < 0) { more.push(0.5 - o[1]); continue; } const q = P.rooms[r], k = SKIN[q.style]; more.push(q.floor + 0.12 - o[1], q.top - o[1]); if (k.band) more.push(q.floor + k.band - o[1], q.floor + k.band + 0.05 - o[1]); } }
        const W = cuts(-s.h[iv], s.h[iv], more);
        for (let j = 1; j < W.length; j++) {
          put(u, (W[j] + W[j - 1]) / 2, c); if (near.length) { f.copy(c).addScaledVector(n, 0.035); if (near.some(q => within(q, f))) continue; f.copy(c).addScaledVector(n, -0.02); if (near.some(q => q.i < s.i && within(q, f))) continue; }
          if (ax !== 1 && put(u, W[j], f).y < heightAt(site.w, c.x + n.x * 0.1, c.z + n.z * 0.1) - 0.04) continue;
          const r = site.room(c.x + n.x * 0.2, c.y + n.y * 0.2, c.z + n.z * 0.2), [u0, u1, v0, v1] = [U[i - 1], U[i], W[j - 1], W[j]];
          site.mold(site.wingAt(c.x + n.x * 0.2, c.y + n.y * 0.2, c.z + n.z * 0.2)).sheet(Math.ceil((u1 - u0) / (r < 0 ? YARD : CUT)), Math.ceil((v1 - v0) / (r < 0 ? YARD : CUT)), (a, b, p) => put(u0 + (u1 - u0) * a, v0 + (v1 - v0) * b, p), look(site, s, r, c, n));
        }
      }
    }
  }
}
function look(site: Site, s: Slab, room: number, c: THREE.Vector3, n: THREE.Vector3): Look {
  if (s.role === 'booth') { const out = c.x * n.x + c.z * n.z > 0; if (c.y > 6.1) return n.y < -0.5 ? CEIL : ROOF; if (Math.abs(n.y) > 0.5) return STEEL; return c.y > 5.6 && s.h[1] < 1 ? DARK : out ? PARAPET : PARAPET_IN; }
  if (room < 0) return n.y > 0.5 ? c.y < 2 ? MOSS : ROOF : n.y < -0.5 ? TRIM : c.y < -0.1 ? SKIN.deep.wall : c.y < 0.5 ? times(TRIM, 0.6) : OUT;
  const q = site.plan.rooms[room], k = SKIN[q.style], y = c.y - q.floor; if (n.y < -0.5) return q.top - c.y < 0.3 ? k.ceil : TRIM; if (n.y > 0.5) return TRIM;
  return y < 0.12 && y > 0 ? times(k.low, 0.42) : y < k.band ? k.low : y < k.band + 0.05 ? times(k.low, 0.35) : k.wall;
}

type Rect = readonly [number, number, number, number];
const minus = (a: Rect, b: Rect): Rect[] => { const [x0, x1, z0, z1] = a, [p0, p1, q0, q1] = b; if (p0 >= x1 || p1 <= x0 || q0 >= z1 || q1 <= z0) return [a]; const l = Math.max(x0, p0), r = Math.min(x1, p1); return ([[x0, l, z0, z1], [r, x1, z0, z1], [l, r, z0, q0], [l, r, q1, z1]] as Rect[]).filter(o => o[1] - o[0] > 1e-3 && o[3] - o[2] > 1e-3); };

export function floors(site: Site) {
  const P = site.plan, w = site.w, step = w.map_size / (w.grid_res - 1), taken: Rect[] = [];
  const lay = (all: Rect, wing: Wing, k: (x: number, y: number, z: number) => Look) => {
    let parts: Rect[] = [all]; for (const t of taken) parts = parts.flatMap(p => minus(p, t)); taken.push(all); const m = site.mold(wing), half = step / 2, org = -w.map_size / 2;
    for (const [x0, x1, z0, z1] of parts) for (let i = Math.floor((x0 - org) / half); org + i * half < x1; i++) for (let j = Math.floor((z0 - org) / half); org + j * half < z1; j++) {
      const a = org + i * half, b = org + j * half, c = a + half, d = b + half;
      for (const tri of [[a, b, a, d, c, b], [c, d, c, b, a, d]]) {
        // Cut to the room; every corner lies on the plane of the server's own triangle.
        let poly: [number, number][] = [[tri[0], tri[1]], [tri[2], tri[3]], [tri[4], tri[5]]];
        for (const [ax, v, keep] of [[0, x0, 1], [0, x1, -1], [1, z0, 1], [1, z1, -1]] as const) { const out: [number, number][] = []; poly.forEach((p, e) => { const q = poly[(e + 1) % poly.length], dp = (p[ax] - v) * keep, dq = (q[ax] - v) * keep; if (dp >= 0) out.push(p); if (dp >= 0 !== dq >= 0) { const t = dp / (dp - dq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); } }); poly = out; if (poly.length < 3) break; }
        if (poly.length < 3) continue; const v = poly.map(([x, z]) => V(x, heightAt(w, x, z) + LIFT, z)), mx = poly.reduce((s, p) => s + p[0], 0) / poly.length, mz = poly.reduce((s, p) => s + p[1], 0) / poly.length, l = k(mx, heightAt(w, mx, mz), mz);
        for (let e = 2; e < v.length; e++) if (V().subVectors(v[e - 1], v[0]).cross(V().subVectors(v[e], v[0])).lengthSq() > 1e-10) m.tri(v[0], v[e - 1], v[e], l);
      }
    }
  };
  for (const o of P.rooms) {
    if (o.floor < -1.5) continue; const { p, half } = o.r, k = SKIN[o.style].floor, dark = times(k, 0.72), rubber = L('metal', 0.30, 0.33, 0.31, 0.25), stripe = L('caution', 0.75, 0.68, 0.42);
    const f = o.style === 'hub' ? (x: number, y: number, z: number) => y > 2.35 && Math.hypot(x, z) < 7.1 ? rubber : Math.max(Math.abs(x), Math.abs(z)) > 15.9 && Math.min(Math.abs(x), Math.abs(z)) < 2 ? stripe : k : o.style === 'bath' ? (_x: number, y: number) => y < -0.2 ? dark : k : () => k;
    lay([p[0] - half[0] - EDGE, p[0] + half[0] + EDGE, p[2] - half[2] - EDGE, p[2] + half[2] + EDGE], (['a', 'b', 'c', 'd'] as const)[o.wing] ?? 'hub', f);
  }
  for (const { key, pts, half } of PASSAGES) for (let i = 1; i < pts.length; i++) {
    const [ax, , az] = pts[i - 1], [bx, , bz] = pts[i], h = half + 0.04, k = SKIN[key === 'ossuary' ? 'bones' : 'deep'].floor, ramp = pts[i - 1][1] !== pts[i][1], stair = times(k, 1.5);
    lay([Math.min(ax, bx) - h, Math.max(ax, bx) + h, Math.min(az, bz) - h, Math.max(az, bz) + h], 'deep', (_x, y) => y > -3.9 && ramp ? stair : k);
    if (!ramp) continue; const m = site.mold('deep'), len = Math.hypot(bx - ax, bz - az), n = Math.round(len / 0.42), along = Math.abs(bx - ax) > 1; // lips of worn steps, low enough to walk over
    for (let e = 1; e < n; e++) { const x = ax + (bx - ax) * e / n, z = az + (bz - az) * e / n, y = heightAt(w, x, z); m.box(new THREE.Matrix4().makeTranslation(x, y + 0.022, z), along ? 0.035 : half, 0.02, along ? half : 0.035, times(k, 2), { skip: 'y', cut: 1 }); }
  }
}
