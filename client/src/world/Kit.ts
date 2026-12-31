// The walls, roofs and covers of a big map. The server sends plain boxes; where a box stands decides what it looks like: a
// house of the village, the chapel, a trench, the ossuary, a cave, a barrow over a passage. Every face lies on the face of its
// collider or at most a hand's breadth off it. What is bigger than that (gables, spire, eaves) starts above every head.
// Everything but the chapel is one draw call: a piece per house and per stretch of wall, culled piece by piece.
import * as THREE from 'three';
import type { BreakableInit, SolidInit } from '../../../shared/protocol';
import { kitMaterial } from '../textures/kit';
import { Batch, type Piece } from './Batch';
import { bumps, mote, Mold, warp, type Look, type RGB } from './Mold';
import { dressed, inner, inRoom, lampLight, placesOf, yawOf, zoneOf, type HouseAt, type HouseKind, type Places, type Way } from './Places';
import { dead, farmRoom, hill, hillOf, isStone, isTower, raised, vault } from './Hill';
import { COAL, dam, onCrest, rooms, strata } from './Dam';
import { isProp } from './props/landmarks';
import { bigOf, CAGE, dug, fitted, flush, heightAt, isDam, isHill, landAt, outside, rng, type WorldShape } from './terrain';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = V(), _p = V();
const { smoothstep, clamp } = THREE.MathUtils;
const at = (x: number, y: number, z: number, yaw = 0, pitch = 0, roll = 0) => new THREE.Matrix4().compose(V(x, y, z), _q.setFromEuler(_e.set(pitch, yaw, roll, 'YXZ')), _s.set(1, 1, 1));
const poseOf = (s: SolidInit) => new THREE.Matrix4().compose(V(...s.p), _q.fromArray(s.q).normalize(), _s.set(1, 1, 1));
const times = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/** Sizes that mean a thing instead of a wall (server/src/maps/{pinefall,site09}.rs). */
export const THING = { pew: [1.2, 0.45, 0.22], pole: [0.09, 2.1, 0.09], pump: [1.6, 0.8, 0.9], loft: [3.9, 0.08, 1.3], low: [1.5, 0.65, 1.0], altar: [1.1, 0.5, 0.45], locker: [0.38, 1.0, 0.34], turbine: [2.2, 1.3, 1.9], slab: [1.0, 0.45, 0.4] } as const;
/** Drawn elsewhere: Oakhaven.ts, Blackwater.ts, entities/Locker.ts. They cast their own shadow. */
export const furniture = (k: ReturnType<typeof thingOf>) => k === 'pole' || k === 'pump' || k === 'locker' || k === 'turbine' || k === 'slab';
export const thingOf = (s: SolidInit) => { for (const k in THING) if (THING[k as keyof typeof THING].every((v, i) => Math.abs(v - s.half[i]) < 2e-3)) return k as keyof typeof THING; return null; };

type Siding = 'clap' | 'batten' | 'boards' | 'plain' | 'frame';
interface Style { out: Look; in: Look; trim: Look; siding: Siding; /** Stone or brick up to this height. */ foot?: number; footLook?: Look; roof: Look; /** Height of the ridge over the eaves, and which local axis it runs along. */ ridge: number; along: 'x' | 'z'; sag: number; /** A slab with a kerb round it instead of a gable. */ flat?: boolean; chimney?: readonly [number, number, number] }
const wood = (r: number, g: number, b: number, lie = false): Look => ({ layer: 'timber', tint: [r, g, b], lie });
const SLATE: Look = { layer: 'slate', tint: [0.9, 0.95, 1.05] }, TIN: Look = { layer: 'corrugate', tint: [0.72, 0.72, 0.72] }, STONE: Look = { layer: 'masonry', tint: [1, 0.98, 0.94] }, BRICK: Look = { layer: 'brick', tint: [1, 0.95, 0.92] }, PLASTER: Look = { layer: 'concrete', tint: [1.35, 1.24, 1.02] };
/** One of each: painted red and peeling, white like a ward, a shack of old tin, a tarred barn, plaster between beams, grey boards of the quay, church stone, works brick. */
const STYLE: Record<HouseKind, Style> = {
  cabin: { out: wood(0.62, 0.50, 0.42), in: wood(0.92, 0.80, 0.68), trim: wood(0.30, 0.25, 0.22), siding: 'boards', roof: { ...SLATE, tint: [0.8, 0.72, 0.66] }, ridge: 1.5, along: 'x', sag: 0.05, chimney: [-1.5, 2.1, -1.2] },
  farm: { out: wood(1.10, 1.24, 1.26, true), in: { layer: 'concrete', tint: [0.98, 0.84, 0.62] }, trim: wood(0.26, 0.22, 0.19), siding: 'clap', foot: 0.45, footLook: STONE, roof: { ...SLATE, tint: [0.74, 0.70, 0.68] }, ridge: 2.9, along: 'z', sag: 0.34, chimney: [2.7, 3.6, -3.1] },
  butcher: { out: wood(0.72, 0.24, 0.18, true), in: { layer: 'concrete', tint: [1.15, 1.12, 1.0] }, trim: wood(0.52, 0.46, 0.40), siding: 'clap', roof: TIN, ridge: 1.9, along: 'z', sag: 0.12 },
  clinic: { out: wood(1.25, 1.36, 1.38, true), in: { layer: 'concrete', tint: [1.15, 1.35, 1.25] }, trim: wood(0.26, 0.46, 0.42), siding: 'clap', roof: { ...TIN, tint: [0.62, 0.72, 0.70] }, ridge: 1.3, along: 'x', sag: 0.06 },
  shack: { out: { layer: 'corrugate', tint: [0.50, 0.56, 0.54] }, in: wood(0.70, 0.62, 0.50), trim: wood(0.44, 0.38, 0.32), siding: 'plain', roof: TIN, ridge: 0.7, along: 'x', sag: 0.08 },
  barn: { out: wood(0.34, 0.27, 0.24), in: wood(0.66, 0.54, 0.42), trim: wood(0.62, 0.55, 0.46), siding: 'batten', roof: { ...SLATE, tint: [0.72, 0.68, 0.64] }, ridge: 3.4, along: 'z', sag: 0.28 },
  parson: { out: PLASTER, in: { layer: 'concrete', tint: [1.05, 0.90, 0.70] }, trim: wood(0.24, 0.19, 0.16), siding: 'frame', foot: 0.62, footLook: STONE, roof: SLATE, ridge: 2.5, along: 'x', sag: 0.16, chimney: [2.2, 3.4, 0.4] },
  boathouse: { out: wood(0.50, 0.54, 0.50), in: wood(0.60, 0.62, 0.54), trim: wood(0.36, 0.38, 0.35), siding: 'batten', roof: { ...SLATE, tint: [0.70, 0.86, 0.74] }, ridge: 2.2, along: 'z', sag: 0.34 },
  chapel: { out: STONE, in: { layer: 'masonry', tint: [1.12, 1.06, 0.95] }, trim: { layer: 'concrete', tint: [1.1, 1.06, 0.95] }, siding: 'plain', roof: SLATE, ridge: 5.2, along: 'z', sag: 0.10 },
  pumphouse: { out: BRICK, in: { layer: 'brick', tint: [1.1, 1.15, 1.1] }, trim: { layer: 'concrete', tint: [0.75, 0.74, 0.70] }, siding: 'plain', roof: { ...TIN, tint: [0.66, 0.56, 0.48] }, ridge: 1.5, along: 'x', sag: 0.03, chimney: [-3.9, 5.6, -2.9] },
  shed: { out: { layer: 'corrugate', tint: [0.42, 0.54, 0.50] }, in: wood(0.74, 0.70, 0.60), trim: wood(0.40, 0.37, 0.33), siding: 'plain', roof: TIN, ridge: 0.6, along: 'z', sag: 0.03 },
  // Blackwater: what the company painted, it painted in the same two pots.
  foreman: { out: wood(0.50, 0.92, 0.88, true), in: wood(0.80, 0.76, 0.64), trim: wood(0.80, 0.80, 0.72), siding: 'clap', roof: TIN, ridge: 1.7, along: 'x', sag: 0.05, chimney: [1.9, 2.4, -1.1] },
  company: { out: wood(0.36, 0.58, 0.56, true), in: wood(0.66, 0.68, 0.58), trim: wood(0.52, 0.54, 0.48), siding: 'clap', roof: { ...TIN, tint: [0.56, 0.50, 0.46] }, ridge: 1.3, along: 'x', sag: 0.10, chimney: [-1.6, 1.9, 0.9] },
  morgue: { out: { layer: 'brick', tint: [0.86, 0.94, 0.90] }, in: { layer: 'concrete', tint: [1.15, 1.34, 1.28] }, trim: { layer: 'concrete', tint: [0.80, 0.86, 0.84] }, siding: 'plain', foot: 0.5, footLook: STONE, roof: SLATE, ridge: 3.3, along: 'z', sag: 0.08 },
  security: { out: { layer: 'concrete', tint: [0.88, 0.98, 0.96] }, in: { layer: 'concrete', tint: [1.0, 1.10, 1.04] }, trim: { layer: 'metal', tint: [0.26, 0.34, 0.33] }, siding: 'plain', roof: { ...SLATE, tint: [0.5, 0.5, 0.5] }, ridge: 0.5, along: 'x', sag: 0, flat: true },
  hall: { out: { layer: 'concrete', tint: [0.82, 0.94, 0.92] }, in: { layer: 'concrete', tint: [1.05, 1.16, 1.12] }, trim: { layer: 'concrete', tint: [0.58, 0.66, 0.65] }, siding: 'plain', foot: 0.8, footLook: { layer: 'concrete', tint: [0.55, 0.62, 0.60] }, roof: { ...SLATE, tint: [0.5, 0.5, 0.5] }, ridge: 0.8, along: 'z', sag: 0, flat: true },
  post: { out: { layer: 'concrete', tint: [0.78, 0.84, 0.82] }, in: { layer: 'concrete', tint: [0.95, 1.0, 0.94] }, trim: { layer: 'metal', tint: [0.24, 0.28, 0.27] }, siding: 'plain', roof: { ...SLATE, tint: [0.5, 0.5, 0.5] }, ridge: 0.4, along: 'x', sag: 0, flat: true },
  bunker: { out: { layer: 'concrete', tint: [0.66, 0.72, 0.70] }, in: { layer: 'concrete', tint: [0.78, 0.84, 0.82] }, trim: { layer: 'concrete', tint: [0.46, 0.50, 0.50] }, siding: 'plain', roof: { ...SLATE, tint: [0.5, 0.5, 0.5] }, ridge: 0.9, along: 'x', sag: 0, flat: true },
  wheelhouse: { out: wood(0.44, 0.46, 0.46), in: wood(0.72, 0.68, 0.60), trim: wood(0.30, 0.29, 0.28), siding: 'boards', foot: 0.9, footLook: STONE, roof: { ...SLATE, tint: [0.72, 0.84, 0.78] }, ridge: 1.9, along: 'z', sag: 0.14 },
};
const SOIL: Look = { layer: 'ground', tint: [0.62, 0.54, 0.44], gloss: 0.12 }, TURF: Look = { layer: 'ground', tint: [0.52, 0.66, 0.40] }, FOOT: Look = { layer: 'rock', tint: [0.40, 0.46, 0.34] }, ROCK: Look = { layer: 'rock', tint: [0.60, 0.50, 0.44], gloss: 0.25 }, WET: Look = { layer: 'rock', tint: [0.50, 0.46, 0.45], gloss: 0.6 }, PLANK: Look = wood(0.52, 0.43, 0.34), DUCK: Look = wood(0.58, 0.50, 0.40), SHEET: Look = { layer: 'corrugate', tint: [0.50, 0.56, 0.54] }, BONES: Look = { layer: 'ossuary', tint: [1, 0.96, 0.88] };
/** Panes of the chapel. World space, falls once (Oakhaven.ts). */
export interface Pane { tris: number[]; color: RGB }
/** Where the bell hangs over the flat roof of the chapel, and how far along the nave: Oakhaven.ts hangs it there. */
export const BELFRY = { along: 6.0, up: 5.35 };

export class Kit {
  private shell: Batch; /** The chapel alone: its spire shows over the trees from every ridge. */ private church: Batch; private tall: Piece[] = [];
  /** Stained glass of this map, for Oakhaven.ts. */
  panes: Pane[] = [];
  private w!: WorldShape; private p!: Places; private pieces: Piece[] = []; private r = rng(1);

  constructor(private scene: THREE.Object3D) { this.shell = this.batch([{ g: mote() }], 80); this.church = this.batch([{ g: mote() }]); }
  private batch(pieces: Piece[], far?: number) { const b = new Batch(kitMaterial(), [], pieces.length ? pieces : [{ g: mote() }], { name: far ? 'kit' : 'chapel', tint: true, far }); this.scene.add(b.mesh); return b; }

  /** After every world build. On a map without zones it draws nothing; its walls are Landmarks.ts' then. */
  build(w: WorldShape): void {
    this.w = w; this.p = placesOf(w); this.pieces = []; this.tall = []; this.panes = []; this.r = rng((w.seed ?? 7) ^ 0x4b17);
    if (dressed(w) && w.map_id !== 'st_jude') { // St. Jude dresses its own walls: world/jude
      const homes = this.p.houses.map(h => ({ h, m: new Mold() })), rest: SolidInit[] = [];
      for (const s of w.solids) {
        if (s.shape !== 'box' || bigOf(s) || flush(s)) continue; const what = thingOf(s); if (furniture(what) || fitted(w, s) || isProp(w, s)) continue;
        const o = homes.find(o => outside(o.h.room, s.p[0], s.p[2]) < 0.45 && s.p[1] > o.h.ground - 0.5);
        if (!o) { rest.push(s); continue; }
        if (o.h.kind === 'farm' && s.half[1] > 0.15 && s.half[1] < 0.7 && Math.min(s.half[0], s.half[2]) > 0.2) raised(o.m, s, poseOf(s)); else if (what === 'pew') this.pew(o.m, s); else if (what === 'altar') this.altar(o.m, s); else if (what === 'loft') this.loft(o.m, s); else if (s.half[1] < 0.101 && Math.min(s.half[0], s.half[2]) > 1.5) this.roof(o.m, o.h, s); else this.panel(o.m, o.h, s);
      }
      for (const { h, m } of homes) { for (const b of w.breakables) if ((b.kind === 'door' || b.kind === 'window') && outside(h.room, b.p[0], b.p[2]) < 0.4) this.casing(m, h, b); this.fittings(m, h); rooms(m, h); if (h.kind === 'farm') farmRoom(m, w, h, this.r); this.keep(m, h); }
      const site = isDam(w), camp = isHill(w); for (const s of rest) if (camp ? !isStone(s) && !isTower(s) : !site || !onCrest(s)) this.below(s); if (camp) hill(w, this.p, this.r, () => new Mold(), (m, room = -1) => this.keep(m, null, room)); if (site) dam(w, this.p, this.r, (m, room = -1) => this.keep(m, null, room));
      this.duckboards(); for (const o of this.p.ways) this.floor(o);
    }
    this.shell.dispose(); this.church.dispose(); this.shell = this.batch(this.pieces, 80); this.church = this.batch(this.tall); this.pieces = []; this.tall = [];
  }

  /** Shade, roof and lamp light per corner, then one more piece for the batch. */
  private keep(m: Mold, home: HouseAt | null, room = -1, look?: (p: THREE.Vector3, n: THREE.Vector3) => number, sealed = false) {
    if (!m.count) return; const w = this.w, idx = home ? w.indoors.indexOf(home.room) : room, b = V();
    (home?.kind === 'chapel' ? this.tall : this.pieces).push({ g: m.finish((p, n, o) => {
      b.copy(p).addScaledVector(n, 0.07); let r = idx >= 0 && (sealed || this.under(idx, b)) ? idx : -1; if (r < 0 && !home) r = w.indoors.findIndex((q, i) => q.p[1] - q.half[1] < -1.5 && this.under(i, b));
      if (r >= 0) { const q = w.indoors[r], s = Math.sin(q.yaw), c = Math.cos(q.yaw), dx = p.x - q.p[0], dz = p.z - q.p[2], corner = Math.max(q.half[0] - Math.abs(dx * c - dz * s), q.half[2] - Math.abs(dx * s + dz * c)); o.open = 0; o.k = 0.5 + 0.5 * Math.min(clamp(corner / 0.7, 0, 1), clamp((q.half[1] - Math.abs(p.y - q.p[1])) / 0.6 + 0.2, 0, 1)); }
      else { const y = heightAt(w, b.x, b.z), deep = clamp((landAt(w, p.x, p.z) - p.y) / 2.2, 0, 1); o.k = (0.58 + 0.42 * clamp((p.y - y) / 0.8, 0, 1)) * (1 - 0.35 * deep); o.open = 1 - 0.8 * deep; }
      if (look) o.k *= look(p, n); lampLight(this.p.lamps, b, n, r, o.lamp);
    }) });
  }
  private under(i: number, p: THREE.Vector3) { const q = this.w.indoors[i]; return outside(q, p.x, p.z) < 0.27 && Math.abs(p.y - q.p[1]) < q.half[1] + 0.09; }

  // ---------- houses ----------
  private panel(m: Mold, h: HouseAt, s: SolidInit) {
    const st = STYLE[h.kind], pose = poseOf(s), [hx, hy, hz] = s.half, thin = hx < hz ? 0 : 2, dir = V().setComponent(thin, 1).transformDirection(pose), out = outside(h.room, s.p[0] + dir.x * 0.3, s.p[2] + dir.z * 0.3) > outside(h.room, s.p[0] - dir.x * 0.3, s.p[2] - dir.z * 0.3) ? 1 : -1;
    const outer = thin ? (out > 0 ? 'Z' : 'z') : out > 0 ? 'X' : 'x', innerF = outer === outer.toUpperCase() ? outer.toLowerCase() : outer.toUpperCase(), y0 = s.p[1] - hy, y1 = s.p[1] + hy, foot = st.foot ? h.ground + st.foot : -Infinity, clad = st.siding === 'clap';
    m.box(pose, hx, hy, hz, f => f === outer ? clad ? null : y0 < foot && st.siding !== 'frame' ? st.out : st.out : f === innerF ? st.in : st.trim, { cut: 0.55 });
    // From here on in the frame of the outer face: `a` along it, metres from the middle, y in the world, `d` metres off it.
    const half = thin ? hx : hz, n = dir.clone().multiplyScalar(out), t = V(n.z, 0, -n.x), base = V(s.p[0], 0, s.p[2]).addScaledVector(n, 0.12), P = (a: number, y: number, d: number) => V(base.x + t.x * a + n.x * d, y, base.z + t.z * a + n.z * d), r = this.r;
    const board = (a0: number, ya: number, a1: number, yb: number, wide: number, thick: number, k: Look, shade = 1) => m.beam(P(a0, ya, thick / 2 - 0.004), P(a1, yb, thick / 2 - 0.004), wide, thick, n, k, r() * 9, shade);
    if (clad) {
      const H = 0.17; for (let j = Math.floor((y0 - h.ground) / H); h.ground + j * H < y1 - 0.01; j++) {
        const lo = Math.max(y0, h.ground + j * H), hi = Math.min(y1, h.ground + (j + 1) * H); if (hi - lo < 0.02) continue;
        for (let a = -half; a < half - 0.01;) { const b = Math.min(half, a + 1.1 + r() * 1.7), low = h.ground > -0.5 && j < 4, slip = r() < (low ? 0.16 : 0.05) ? (r() - 0.5) * 0.05 : 0, gone = r() < (low ? 0.10 : 0.025), k: Look = gone ? { ...st.trim, tint: times(st.trim.tint, 0.35) } : { ...st.out, tint: times(st.out.tint, 0.78 + r() * 0.4) }, e = gone ? 0.002 : 0.03;
          const q = [P(a, lo + slip, e), P(b, lo - slip, e), P(b, hi - slip, 0.006), P(a, hi + slip, 0.006)], o = r() * 9; m.quad(q[0], q[1], q[2], q[3], k, [a + o, lo, b + o, lo, b + o, hi, a + o, hi]); if (!gone) m.quad(P(a, lo + slip, 0), P(b, lo - slip, 0), q[1], q[0], { ...k, tint: times(k.tint, 0.4) }); a = b; }
      }
    } else if (st.siding === 'batten' || st.siding === 'boards') {
      const step = st.siding === 'batten' ? 0.42 : 0.95; for (let k = Math.ceil((-half + 0.05) / step); k * step < half - 0.05; k++) board(k * step + (r() - 0.5) * 0.04, y0, k * step + (r() - 0.5) * 0.05, y1 - r() * 0.05, 0.055, 0.026, { ...st.out, tint: times(st.out.tint, 0.6 + r() * 0.35) });
    } else if (st.siding === 'frame') {
      const k = st.trim, W = 0.17, T = 0.035, tall = y1 - y0 > 2; board(-half, y1 - W / 2, half, y1 - W / 2, W, T, k); if (y0 > h.ground + 0.1 || tall) board(-half, Math.max(y0, foot) + W / 2, half, Math.max(y0, foot) + W / 2, W, T, k);
      const bays = Math.max(1, Math.round(half * 2 / 1.05)); if (tall) { for (let i = 0; i <= bays; i++) { const a = -half + W / 2 + (half * 2 - W) * i / bays; board(a, foot, a, y1, W, T + 0.004, k); } if (half > 0.7) { board(-half + 0.1, foot + 0.1, -half + half * 2 / bays, y1 - 0.2, 0.13, T - 0.004, k); board(half - 0.1, foot + 0.1, half - half * 2 / bays, y1 - 0.2, 0.13, T - 0.004, k); } }
    }
    if (foot > y0) { const top = Math.min(foot, y1); m.sheet(Math.ceil(half * 2 / 0.4), 2, (u, v, p) => { p.copy(P(-half + u * half * 2, y0 - 0.05 + v * (top - y0 + 0.05), 0.045)); warp(p, 0.03); }, st.footLook ?? STONE); m.quad(P(-half, top, 0.05), P(half, top, 0.05), P(half, top + 0.03, 0), P(-half, top + 0.03, 0), st.footLook ?? STONE); }
    if (h.kind === 'shack' || h.kind === 'shed') for (let i = 0, k = Math.round(half * 1.6); i < k; i++) { // sheets nailed over sheets
      if (y1 - y0 < 1.6) break; const a = -half + 0.45 + r() * Math.max(0.01, half * 2 - 0.9), y = y0 + 0.5 + r() * (y1 - y0 - 1.1), sh = 0.6 + r() * 0.6; m.box(at(0, 0, 0).makeBasis(t, UP, n).multiply(at(0, 0, 0, 0, 0, (r() - 0.5) * 0.16)).setPosition(P(a, y, 0.012 + i * 0.004)), 0.42, 0.5, 0.008, { layer: 'corrugate', tint: [sh, sh * (0.94 + r() * 0.12), sh * (0.88 + r() * 0.2)], lie: r() < 0.3 }, { own: true, off: r() * 5 });
    }
    if (h.kind === 'pumphouse' && y1 - y0 > 2) { for (const e of [-1, 1]) if (half > 0.6) m.box(at(0, 0, 0).makeBasis(t, UP, n).setPosition(P(e * (half - 0.2), s.p[1], 0.03)), 0.2, hy, 0.05, st.out, { skip: 'z', cut: 0.6 }); m.box(at(0, 0, 0).makeBasis(t, UP, n).setPosition(P(0, h.ground + 3.45, 0.03)), half, 0.09, 0.05, st.out, { skip: 'z' }); }
    if (h.kind === 'chapel') {
      const pose = (a: number, y: number, d: number) => at(0, 0, 0).makeBasis(t, UP, n).setPosition(P(a, y, d));
      if (y0 < h.ground + 0.1) m.box(pose(0, h.ground + 0.2, 0.03), half, 0.24, 0.05, st.out, { skip: 'z', cut: 0.6 }); // plinth
      if (y1 - y0 > 4) for (const a of half > 2 ? [-half * 0.6, 0.0, half * 0.6] : half > 1.5 ? [-half + 0.75, half - 0.55] : [0]) { // buttresses: flat below, where shoulders pass, and deep above
        m.box(pose(a, h.ground + 1.3, 0.045), 0.34, 1.3, 0.065, st.out, { skip: 'z', cut: 0.6 }); m.box(pose(a, h.ground + 3.5, 0.13), 0.30, 0.95, 0.15, st.out, { skip: 'z', cut: 0.6 }); const q = (x: number, y: number, d: number) => P(a + x, h.ground + y, d);
        m.quad(q(-0.32, 4.45, 0.30), q(0.32, 4.45, 0.30), q(0.32, 4.95, 0), q(-0.32, 4.95, 0), st.trim); m.tri(q(0.32, 4.45, 0.3), q(0.32, 4.45, 0), q(0.32, 4.95, 0), st.trim); m.tri(q(-0.32, 4.45, 0), q(-0.32, 4.45, 0.3), q(-0.32, 4.95, 0), st.trim);
        m.quad(q(-0.34, 2.36, 0.11), q(0.34, 2.36, 0.11), q(0.32, 2.62, 0.29), q(-0.32, 2.62, 0.29), st.trim);
      }
      if (y1 > h.ground + 6) for (let a = -half + 0.22; a < half; a += 0.44) m.box(pose(a, h.ground + 6.22, 0.09), 0.09, 0.15, 0.10, st.trim, { skip: 'z' }); // corbels
    }
    if (y0 < h.ground + 0.05) m.box(at(0, 0, 0).makeBasis(t, UP, n).setPosition(P(0, h.ground + 0.09, -0.25)), half, 0.09, 0.013, st.trim, { skip: 'Zy' }); // skirting inside
  }

  private roof(m: Mold, h: HouseAt, s: SolidInit) {
    const st = STYLE[h.kind], pose = poseOf(s), [x, y, z] = s.half, r = this.r, trim = st.trim, K = (px: number, py: number, pz: number) => V(px, py, pz).applyMatrix4(pose);
    m.box(pose, x, y, z, f => f === 'y' ? st.flat ? { ...st.in, layer: h.kind === 'hall' ? 'corrugate' : 'concrete', tint: times(st.in.tint, h.kind === 'hall' ? 0.42 : 0.62) } : { ...st.in, layer: 'timber', tint: times(h.kind === 'chapel' ? [0.62, 0.52, 0.42] : st.in.layer === 'timber' ? st.in.tint : [0.72, 0.62, 0.52], 0.75) } : trim, { cut: 0.8 });
    for (const e of [-1, 1]) { m.beam(K(-x - 0.03, -0.02, e * (z + 0.015)), K(x + 0.03, -0.02, e * (z + 0.015)), y * 2 + 0.07, 0.03, V(0, 0, e).transformDirection(pose), trim); m.beam(K(e * (x + 0.015), -0.02, -z), K(e * (x + 0.015), -0.02, z), y * 2 + 0.07, 0.03, V(e, 0, 0).transformDirection(pose), trim); }
    if (st.flat) {
      for (const e of [-1, 1]) { m.box(pose.clone().multiply(at(0, y + 0.13, e * (z - 0.09))), x, 0.15, 0.09, trim, { cut: 1.2 }); m.box(pose.clone().multiply(at(e * (x - 0.09), y + 0.13, 0)), 0.09, 0.15, z - 0.18, trim, { cut: 1.2 }); } m.box(pose.clone().multiply(at(0, y + 0.02, 0)), x - 0.18, 0.02, z - 0.18, st.roof, { cut: 1.5 });
      const n = Math.max(1, Math.round(x / 3)); for (let i = 0; i < n; i++) { const q = K(((i + 0.5) / n * 2 - 1) * (x - 1), y + 0.35, (i % 2 ? -0.4 : 0.35) * z); m.box(at(q.x, q.y, q.z, yawOf(s)), 0.32, 0.38, 0.32, { layer: 'metal', tint: [0.30, 0.34, 0.33] }); m.box(at(q.x, q.y + 0.42, q.z, yawOf(s)), 0.42, 0.04, 0.42, { layer: 'metal', tint: [0.22, 0.25, 0.25] }); }
      const wide = x > z, run = (wide ? x : z) - 0.4, k = Math.max(2, Math.round(run / 1.4)), len = (wide ? z : x) - 0.42; for (let i = 0; i < k; i++) { const a = ((i + 0.5) / k * 2 - 1) * run, d = h.kind === 'hall' ? 0.22 : 0.08; m.beam(wide ? K(a, -y - d, -len) : K(-len, -y - d, a), wide ? K(a, -y - d, len) : K(len, -y - d, a), d * 0.9, d * 2, UP, h.kind === 'hall' ? { layer: 'metal', tint: [0.24, 0.36, 0.35] } : trim); } return;
    }
    // Beams across the short way, above every head.
    const wide = x > z, len = (wide ? z : x) - 0.4, run = (wide ? x : z) - 0.4, n = Math.max(1, Math.round(run * 2 / 1.15)), B = h.kind === 'chapel' ? 0.13 : 0.055; for (let i = 0; i < n; i++) { const a = ((i + 0.5) / n * 2 - 1) * run; m.beam(wide ? K(a, -y - B, -len) : K(-len, -y - B, a), wide ? K(a, -y - B, len) : K(len, -y - B, a), B * 1.7, B * 2, UP, { ...trim, layer: 'timber', tint: [0.36, 0.29, 0.24] }, r() * 9); }
    // The gable. It stands on the flat roof that shots and feet know of, and hangs a hand further out.
    const az = st.along === 'z', L = (az ? z : x) + 0.14, W = (az ? x : z) + 0.16, H = st.ridge, sag = (u: number) => st.sag * Math.sin(Math.PI * u) ** 1.5, end = L - 0.28, tower = h.kind === 'chapel';
    const G = (l: number, wv: number, up: number) => az ? K(wv, y + up, l) : K(l, y + up, -wv), stop = tower ? 4.4 : L, from = -L;
    for (const e of [-1, 1]) {
      const nu = Math.max(4, Math.round((stop - from) / 0.8)), slope = Math.hypot(W, H), f = (lift: number) => (u: number, v: number, p: THREE.Vector3) => { const k = e > 0 ? u : 1 - u, l = from + k * (stop - from), q = -0.10 + v * (H + 0.10); p.copy(G(l, e * W * (1 - v), q - sag((l + L) / (2 * L)) * v + lift + bumps(l * 0.7, v * 2 + 9, e * 3) * 0.05 * st.sag * 6 * (1 - v * 0.5))); };
      m.sheet(nu, 5, f(0.05), st.roof, [stop - from, slope]); m.sheet(nu, 1, (u, v, p) => f(v ? 0.05 : -0.03)(u, 0, p), trim);
      for (const l of tower ? [from] : [from, stop]) m.beam(G(l, e * (W + 0.02), -0.16), G(l, 0, H - 0.02), 0.20, 0.05, V(...(az ? [0, 0, 1] : [1, 0, 0]) as [number, number, number]).transformDirection(pose), trim, r() * 9); // barge boards
    }
    const capU = Math.max(4, Math.round((stop - from) / 0.8)); m.sheet(capU, 2, (u, v, p) => { const l = from + u * (stop - from); p.copy(G(l, (v - 0.5) * -0.36, H + 0.09 - Math.abs(v - 0.5) * 0.30 - sag((l + L) / (2 * L)))); }, { ...trim, layer: st.roof.layer === 'corrugate' ? 'metal' : 'concrete', tint: [0.45, 0.44, 0.44] });
    for (const e of tower ? [-1] : [-1, 1]) { const flip = az ? e > 0 : e < 0, a = G(e * end, -W + 0.2, 0), b = G(e * end, W - 0.2, 0), c = G(e * end, 0, H * (1 - 0.2 / W)); const g: Look = h.kind === 'clinic' || h.kind === 'butcher' ? st.out : st.siding === 'frame' ? PLASTER : st.out, lines = [0.12, 0.4, 0.68]; if (flip) m.tri(a, b, c, g); else m.tri(b, a, c, g);
      if (st.siding !== 'plain') for (const q of lines) { const w2 = (W - 0.2) * (1 - q); m.beam(G(e * (end + 0.012), -w2, H * q), G(e * (end + 0.012), w2, H * q), 0.09, 0.03, UP.clone().set(az ? 0 : 1, 0, az ? 1 : 0).transformDirection(pose), trim); }
      // A dark hatch or a round window up there: somewhere for something to look out of.
      if (!tower && H > 1.4) { const o = 0.24 + H * 0.05, y0 = H * 0.24, z1 = e * (end + 0.03), q = [G(z1, -o, y0), G(z1, o, y0), G(z1, o, y0 + o * 1.7), G(z1, -o, y0 + o * 1.7)]; if (!flip) q.reverse(); m.quad(q[0], q[1], q[2], q[3], { layer: 'metal', tint: [0.012, 0.012, 0.014], gloss: 0.6 }); for (const k of [-1, 1]) m.beam(G(z1, k * o, y0 - 0.06), G(z1, k * o, y0 + o * 1.7 + 0.06), 0.07, 0.05, V(1, 0, 0), trim); for (const k of [0, 1.7]) m.beam(G(z1, -o, y0 + o * k), G(z1, o, y0 + o * k), 0.07, 0.05, UP, trim); } }
    if (st.chimney) { const [cx, ch, cz] = st.chimney, top = K(cx, y + ch, cz), c = h.kind === 'pumphouse' ? 0.42 : 0.30, k = h.kind === 'cabin' ? ROCK : BRICK; m.box(at(top.x, top.y / 2 + (h.ground + h.room.half[1] * 2) / 2, top.z, yawOf(s)), c, (top.y - h.ground - h.room.half[1] * 2) / 2, c, k, { cut: 0.6 }); m.box(at(top.x, top.y - 0.12, top.z, yawOf(s)), c + 0.06, 0.09, c + 0.06, k); m.box(at(top.x, top.y + 0.02, top.z, yawOf(s)), c * 0.6, 0.06, c * 0.6, { layer: 'metal', tint: [0.02, 0.02, 0.02] }); }
    if (tower) this.steeple(m, G);
  }

  /** Over the altar: an open bell chamber and a spire with a crooked cross. G(along the nave, across, up from the flat roof). */
  private steeple(m: Mold, G: (l: number, w: number, up: number) => THREE.Vector3) {
    const mid = BELFRY.along, R = 1.7, base = 3.0, top = 6.0, S = STYLE.chapel, ring = (up: number, k: number) => [G(mid - R * k, -R * k, up), G(mid + R * k, -R * k, up), G(mid + R * k, R * k, up), G(mid - R * k, R * k, up)];
    const lift = (a: THREE.Vector3[], b: THREE.Vector3[], k: Look) => { for (let i = 0; i < 4; i++) { const j = (i + 1) % 4, n = 3; for (let v = 0; v < n; v++) { const q = (p: THREE.Vector3, o: THREE.Vector3, t: number) => p.clone().lerp(o, t); m.quad(q(a[i], b[i], v / n), q(a[j], b[j], v / n), q(a[j], b[j], (v + 1) / n), q(a[i], b[i], (v + 1) / n), k); } } };
    lift(ring(0, 1), ring(base, 1), S.out); m.quad(...(ring(base, 1) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]), S.trim);
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) m.beam(G(mid + a * (R - 0.24), b * (R - 0.24), base), G(mid + a * (R - 0.24), b * (R - 0.24), top), 0.48, 0.48, V(1, 0, 0), S.out);
    for (let i = 0; i < 4; i++) { // pointed heads of the openings
      const side = (a: number, up: number, d: number) => i % 2 ? G(mid + a, (i > 1 ? 1 : -1) * (R - d), up) : G(mid + (i > 1 ? 1 : -1) * (R - d), a, up), w = R - 0.48; for (const e of [-1, 1]) for (const d of [0.02, 0.4]) { m.tri(side(e * w, top - 1.0, d), side(0, top - 0.05, d), side(e * w, top, d), S.trim); m.tri(side(e * w, top, d), side(0, top - 0.05, d), side(0, top, d), S.trim); }
      m.beam(side(-w, base + 0.5, 0.2), side(w, base + 0.5, 0.2), 0.12, 0.12, UP, S.trim);
    }
    lift(ring(top, 1.12), ring(top + 0.22, 1.12), S.trim); lift(ring(top + 0.22, 1.10), ring(top + 0.7, 0.86), SLATE); m.quad(...(ring(top, 1.12).reverse() as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]), wood(0.24, 0.20, 0.17));
    const lean = 0.35, tip = G(mid + lean, lean * 0.5, top + 9.2), c = ring(top + 0.7, 0.86), eight: THREE.Vector3[] = []; for (let i = 0; i < 4; i++) { eight.push(c[i].clone().lerp(c[(i + 1) % 4], 0.22), c[i].clone().lerp(c[(i + 1) % 4], 0.78)); }
    for (let i = 0; i < 8; i++) for (let v = 0; v < 5; v++) { const a = eight[i], b = eight[(i + 1) % 8], q = (p: THREE.Vector3, t: number) => p.clone().lerp(tip, t * 0.98); m.quad(q(a, v / 5), q(b, v / 5), q(b, (v + 1) / 5), q(a, (v + 1) / 5), { ...SLATE, tint: times(SLATE.tint, 0.8 + 0.3 * (i % 2)) }); }
    const iron: Look = { layer: 'metal', tint: [0.16, 0.12, 0.10] }, k = V(0, 1.5, 0).add(tip); m.beam(tip.clone().setY(tip.y - 0.3), k.clone().add(V(0.10, 0, 0.05)), 0.07, 0.07, V(1, 0, 0), iron); m.beam(G(mid + lean, -0.38, top + 10.2), G(mid + lean, 0.55, top + 10.07), 0.07, 0.07, UP, iron);
  }

  /** Boards round an opening, dressed stone in the chapel. The opening stays as wide as the collider says. */
  private casing(m: Mold, h: HouseAt, b: BreakableInit) {
    const st = STYLE[h.kind], [x, y] = b.half, sill = b.kind === 'window', church = h.kind === 'chapel', W = church ? 0.09 : 0.06, T = church ? 0.03 : 0.018, pose = at(b.p[0], b.p[1], b.p[2], b.yaw), pale: Look = church || h.kind === 'pumphouse' ? st.trim : { ...st.trim, tint: times(st.trim.tint, 1.25) }, r = this.r;
    const P = (a: number, up: number, z: number) => V(a, up, z).applyMatrix4(pose), n = V(0, 0, 1).transformDirection(pose);
    for (const e of [-1, 1]) {
      const z = e * (0.12 + T); for (const a of [-1, 1]) m.beam(P(a * (x + W), sill ? -0.06 : 0, z), P(a * (x + W), y * 2, z), W * 2, T * 2, n, pale, r() * 9); m.beam(P(-x - W * 2 - 0.03, y * 2 + W, z), P(x + W * 2 + 0.03, y * 2 + W, z), W * 2, T * 2.6, n, pale, r() * 9); if (sill) m.beam(P(-x - W * 2 - 0.03, -0.035, e * 0.155), P(x + W * 2 + 0.03, -0.035, e * 0.155), 0.07, 0.07, UP, pale, r() * 9);
      if ((church || h.kind === 'morgue') && sill) this.lancet(m, (a, up, d) => P(a, up, e * (0.12 + d)), e, church ? 1.0 : 1.12, church ? 4.1 : 2.55, church ? 0.52 : 0.42, pale);
    }
  }
  /** A pointed window with coloured glass, from `y0` to `y1` above the sill. F(across, up, off the wall). */
  private lancet(m: Mold, F: (a: number, up: number, d: number) => THREE.Vector3, e: number, y0: number, y1: number, half: number, k: Look) {
    const arch = (t: number, o: number): [number, number] => { const s = y1 - half * 1.6, w = half + o; if (t <= 0.25) return [-w, y0 - o + (s - y0 + o) * t / 0.25]; if (t >= 0.75) return [w, y0 - o + (s - y0 + o) * (1 - t) / 0.25]; const u = (t - 0.25) / 0.5, a = u < 0.5 ? u * 2 : 2 - u * 2; return [(u < 0.5 ? -1 : 1) * w * Math.cos(a * Math.PI / 2) ** 0.8, s + Math.sin(a * Math.PI / 2) * (half * 1.6 + o * 1.3)]; };
    const N = 20; for (let i = 0; i < N; i++) { const a = arch(i / N, 0.02), b = arch((i + 1) / N, 0.02), c = arch((i + 1) / N, 0.17), d = arch(i / N, 0.17), q = [F(a[0], a[1], 0.05), F(b[0], b[1], 0.05), F(c[0], c[1], 0.05), F(d[0], d[1], 0.05), F(c[0], c[1], 0), F(d[0], d[1], 0), F(a[0], a[1], 0), F(b[0], b[1], 0)]; const f = (i1: number, i2: number, i3: number, i4: number) => e > 0 ? m.quad(q[i1], q[i4], q[i3], q[i2], k, undefined, 0.86 + 0.28 * (i % 2)) : m.quad(q[i1], q[i2], q[i3], q[i4], k, undefined, 0.86 + 0.28 * (i % 2)); f(0, 1, 2, 3); f(3, 2, 4, 5); f(6, 7, 1, 0); }
    m.quad(F(-half - 0.17, y0 - 0.12, 0.05), F(half + 0.17, y0 - 0.12, 0.05), F(half + 0.17, y0 + 0.02, 0.06), F(-half - 0.17, y0 + 0.02, 0.06), k);
    // Behind the glass it is dark, so that something is missing once it has fallen.
    const mid: [number, number] = [0, (y0 + y1) / 2]; for (let i = 0; i < N; i++) { const a = arch(i / N, 0.03), b = arch((i + 1) / N, 0.03), t = [F(mid[0], mid[1], 0.004), F(a[0], a[1], 0.004), F(b[0], b[1], 0.004)]; if (e > 0) m.tri(t[0], t[2], t[1], { layer: 'metal', tint: [0.012, 0.013, 0.018] }); else m.tri(t[0], t[1], t[2], { layer: 'metal', tint: [0.012, 0.013, 0.018] }); }
    this.glaze(F, arch, y0, y1, half);
  }
  private glaze(F: (a: number, up: number, d: number) => THREE.Vector3, arch: (t: number, o: number) => [number, number], y0: number, y1: number, half: number) {
    // Leaded diamonds: points of a skewed grid, thrown away outside the arch. Its middle column is a figure in pale glass.
    const wide = (y: number) => { let w = half; for (let t = 0.25; t <= 0.5; t += 0.02) { const [a, q] = arch(t, 0); if (q >= y) { w = -a; break; } } return y > y1 ? 0 : y < y1 - half * 1.6 ? half : w; }, r = this.r, DX = 0.17, DY = 0.24, R: RGB[] = [[0.62, 0.05, 0.04], [0.05, 0.12, 0.52], [0.60, 0.36, 0.05], [0.05, 0.34, 0.15], [0.32, 0.06, 0.36]];
    for (let j = 0, y = y0; y < y1; j++, y += DY / 2) for (let x = -half + (j % 2) * DX / 2; x <= half + 0.01; x += DX) {
      const c: [number, number][] = [[x, y - DY / 2], [x + DX / 2, y], [x, y + DY / 2], [x - DX / 2, y]].map(([a, b]) => { b = clamp(b, y0, y1); const w = wide(b); return [clamp(a, -w, w), b]; }), up = (y - y0) / (y1 - y0), figure = Math.abs(x) < 0.09 + 0.16 * smoothstep(0.75 - up, 0, 0.6) && up > 0.08 && up < 0.80, halo = Math.hypot(x, (up - 0.74) * (y1 - y0)) < 0.27;
      const color: RGB = halo && !figure ? [0.85, 0.55, 0.10] : figure ? up > 0.68 ? [0.72, 0.60, 0.46] : [0.46, 0.50, 0.56] : R[Math.floor(r() * 2.2 + (up > 0.5 ? 0 : 2)) % R.length], k = 0.6 + r() * 0.6, tris: number[] = []; const g = 0.94; const cx = (c[0][0] + c[2][0]) / 2, cy = (c[0][1] + c[2][1]) / 2;
      for (const [a, b, d] of [[0, 1, 2], [0, 2, 3]]) for (const i of [a, b, d]) { const p = F(cx + (c[i][0] - cx) * g, cy + (c[i][1] - cy) * g, 0.014); tris.push(p.x, p.y, p.z); }
      this.panes.push({ tris, color: times(color, k) });
    }
  }

  private pew(m: Mold, s: SolidInit) {
    const q = poseOf(s), k = wood(0.40, 0.31, 0.25, true), r = this.r, B = (x: number, y: number, z: number, hx: number, hy: number, hz: number, pitch = 0) => m.box(q.clone().multiply(at(x, y, z, 0, pitch)), hx, hy, hz, k, { own: true, off: r() * 9 });
    B(0, -0.03, 0.03, 1.16, 0.02, 0.19); B(0, 0.20, -0.175, 1.16, 0.20, 0.018, -0.10); B(0, 0.42, -0.20, 1.18, 0.03, 0.022); B(0, -0.24, 0.10, 1.14, 0.19, 0.012); for (const e of [-1, 1]) { B(e * 1.175, -0.12, 0, 0.024, 0.33, 0.215); B(e * 1.175, 0.27, -0.15, 0.024, 0.18, 0.07); } B(0, -0.36, -0.14, 1.12, 0.015, 0.05);
  }
  private altar(m: Mold, s: SolidInit) { const q = poseOf(s), [x, y, z] = s.half; m.box(q, x - 0.06, y, z - 0.06, STYLE.chapel.in, { cut: 0.5 }); m.box(q.clone().multiply(at(0, y - 0.05, 0)), x, 0.05, z, STYLE.chapel.trim, { cut: 0.5 }); m.box(q.clone().multiply(at(0, -y + 0.06, 0)), x, 0.06, z, STYLE.chapel.trim, { cut: 0.5 }); }
  private loft(m: Mold, s: SolidInit) { const q = poseOf(s), [x, y, z] = s.half, k = wood(0.50, 0.41, 0.33, true); m.box(q, x, y, z, k, { cut: 0.8 }); for (let i = 0; i < 7; i++) m.box(q.clone().multiply(at((i / 6 * 2 - 1) * (x - 0.1), -y - 0.07, 0)), 0.05, 0.07, z, { ...k, tint: [0.34, 0.28, 0.23] }, { own: true, off: i }); m.box(q.clone().multiply(at(0, -0.06, z + 0.02)), x, 0.11, 0.025, { ...k, tint: [0.34, 0.28, 0.23] }, { own: true }); }

  /** What belongs to the wall of one house and to no other. */
  private fittings(m: Mold, h: HouseAt) {
    const [hx, hy, hz] = h.room.half, g = h.ground, R = (x: number, y: number, z: number) => inRoom(h.room, x, z, g + y), n = (x: number, z: number) => inRoom(h.room, x, z).sub(inRoom(h.room, 0, 0)).setY(0).normalize(), trim = STYLE[h.kind].trim, iron: Look = { layer: 'metal', tint: [0.22, 0.21, 0.20] };
    for (const a of [-1, 1]) for (const b of [-1, 1]) if (h.kind !== 'chapel' && h.kind !== 'pumphouse') m.beam(R(a * (hx + 0.18), 0, b * (hz + 0.18)), R(a * (hx + 0.18), hy * 2, b * (hz + 0.18)), 0.17, 0.17, V(1, 0, 0), trim, a + b * 3);
    if (h.kind === 'butcher') { for (const x of [-1.0, 0.9]) m.beam(R(x, hy * 2 - 0.16, -hz), R(x, hy * 2 - 0.16, hz), 0.05, 0.07, UP, iron); for (let i = 0; i < 5; i++) { const u = -hz + 0.6 + i * 1.1, k = 0.35 + 0.25 * bumps(i, 3, 1); m.sheet(4, 4, (a, b, p) => p.copy(R(-hx + 0.006, 0.2 + b * (1.2 + k), u + (a - 0.5) * (0.5 + k) * (0.6 + 0.4 * Math.sin(b * 9 + i)))), { layer: 'canvas', tint: [0.10, 0.014, 0.012], gloss: 0.5 }); } }
    if (h.kind === 'clinic') { const red: Look = { layer: 'canvas', tint: [0.42, 0.03, 0.03] }, z = -hz - 0.24 - 0.04, x = -0.2; for (const [a, b] of [[0.34, 0.11], [0.11, 0.34]]) m.box(at(...R(x, 2.52, z).toArray(), h.room.yaw), a * 0.8, b * 0.8, 0.012, red); m.box(at(...R(x, 2.52, z + 0.012).toArray(), h.room.yaw), 0.36, 0.33, 0.012, { layer: 'canvas', tint: [0.9, 0.9, 0.84] }); }
    if (h.kind === 'shack') { const p = R(-1.2, hy * 2 + 0.2, 1.0), q = p.clone().add(V(0.12, 6.2, 0.05)); m.beam(p, q, 0.07, 0.07, V(1, 0, 0), iron); for (const [y, l] of [[5.9, 0.9], [5.3, 1.3], [4.7, 1.7]]) m.beam(p.clone().add(V(-l / 2 + 0.1, y, 0.05)), p.clone().add(V(l / 2 + 0.1, y + 0.06, 0.05)), 0.03, 0.03, UP, iron); for (const [x, z] of [[2.2, -2.2], [-2.2, -2.2], [2.2, 2.2]]) m.beam(p.clone().add(V(0.1, 5, 0.04)), R(x, hy * 2 + 0.2, z), 0.012, 0.012, UP, iron); }
    if (h.kind === 'chapel') {
      // Shafts between the windows, carrying the beams; a step before the altar would be a lie, so the floor only changes its stone.
      for (const e of [-1, 1]) for (const z of [-6, -2, 2, 6]) { m.beam(R(e * (hx - 0.045), 0, z), R(e * (hx - 0.045), hy * 2 - 0.9, z), 0.26, 0.09, n(1, 0), STYLE.chapel.trim); m.beam(R(e * (hx - 0.05), hy * 2 - 1.3, z), R(e * (hx - 1.5), hy * 2 - 0.2, z), 0.16, 0.18, UP, wood(0.36, 0.29, 0.24)); }
      const east = (x: number) => (a: number, up: number, d: number) => R(x + a, up, hz - d), west = (a: number, up: number, d: number) => R(-a, up, -hz - 0.24 - d); this.lancet(m, east(0), -1, 2.3, 5.9, 0.75, STYLE.chapel.trim); for (const x of [-2.1, 2.1]) this.lancet(m, east(x), -1, 2.4, 4.9, 0.5, STYLE.chapel.trim); this.lancet(m, west, -1, 3.1, 5.9, 0.8, STYLE.chapel.trim);
      const floor = (x: number, z: number) => R(x, 0.016, z); m.sheet(18, 32, (u, v, p) => p.copy(floor(-hx + u * hx * 2, hz - v * hz * 2)), (_u, v) => ({ layer: 'masonry', tint: v < 0.18 ? [0.9, 0.86, 0.80] : [0.62, 0.60, 0.57], gloss: 0.18 }), [hx * 2 * 1.4, hz * 2 * 1.4]);
      m.sheet(2, 22, (u, v, p) => p.copy(R((u - 0.5) * 1.3 + 0.03 * Math.sin(v * 30), 0.028, hz - 2.6 - v * (hz * 2 - 3.2))), { layer: 'canvas', tint: [0.22, 0.025, 0.03] }); // what is left of the runner
    }
    if (h.kind === 'pumphouse' || h.kind === 'clinic' || h.kind === 'butcher') m.sheet(Math.round(hx * 4), Math.round(hz * 4), (u, v, p) => p.copy(R(-hx + u * hx * 2, 0.018, hz - v * hz * 2)), { layer: 'concrete', tint: h.kind === 'clinic' ? [0.85, 0.95, 0.90] : [0.62, 0.60, 0.56], gloss: h.kind === 'butcher' ? 0.45 : 0.2 });
    if (h.kind === 'boathouse') { for (const x of [-1.9, 1.9]) m.beam(R(x, hy * 2 - 0.3, -hz), R(x, hy * 2 - 0.3, hz), 0.12, 0.14, UP, trim); }
  }

  // ---------- below ----------
  private below(s: SolidInit) {
    const w = this.w, z = zoneOf(w, s.p[0], s.p[2]), kind = z?.kind ?? 'cave', wall = s.half[0] === 0.15 || s.half[2] === 0.15, m = new Mold(), pose = poseOf(s);
    if (!wall && thingOf(s) !== 'low') { this.cover(s, kind, z?.key ?? ''); return; }
    if (kind === 'mine') {
      // The cage has bars where this wall would be.
      const c = Math.cos(yawOf(s)), long = s.half[2], cut = s.half[0] === 0.15 && Math.abs(s.p[0] - CAGE.x) < 3 && Math.abs(c) > 0.99 && Math.abs(s.p[2] - CAGE.z) < long + CAGE.long, parts: SolidInit[] = []; if (!cut) parts.push(s);
      else for (const [a, b] of [[s.p[2] - long, CAGE.z - CAGE.long], [CAGE.z + CAGE.long, s.p[2] + long]]) if (b - a > 0.1) parts.push({ ...s, p: [s.p[0], s.p[1], (a + b) / 2], half: [s.half[0], s.half[1], (b - a) / 2] });
      for (const o of parts) m.box(poseOf(o), ...(o.half as [number, number, number]), COAL, { cut: 0.40, warp: 0.085 }); this.keep(m, null, -1, strata); return;
    }
    if (kind === 'cave' || kind === 'waterfall') { m.box(pose, ...(s.half as [number, number, number]), kind === 'waterfall' ? WET : ROCK, { cut: 0.42, warp: 0.085 }); this.keep(m, null, -1, this.hollow); return; }
    const cap = s.half[0] !== 0.15; // the end of a passage: its wall runs along local x
    const side = cap ? this.faceOf(w, s) : inner(w, s), len = cap ? s.half[0] : s.half[2], [, hy] = s.half, r = this.r, y0 = s.p[1] - hy, y1 = s.p[1] + hy, axis = V(cap ? 0 : 0, 0, 0);
    const n = axis.set(cap ? 0 : side, 0, cap ? side : 0).transformDirection(pose).clone(), t = V(n.z, 0, -n.x), base = V(s.p[0], 0, s.p[2]).addScaledVector(n, 0.15), P = (a: number, y: number, d: number) => V(base.x + t.x * a + n.x * d, y, base.z + t.z * a + n.z * d), F = (a: number, y: number, d: number, roll = 0) => at(0, 0, 0).makeBasis(t, UP, n).multiply(at(0, 0, 0, 0, 0, roll)).setPosition(P(a, y, d)), floor = y0 + 0.3;
    if (isHill(w)) {
      const list = hillOf(w).niches.get(s); if (!list) { dead(m, s, cap, P, pose, n, r); this.keep(m, null); return; }
      const into = new Mold(), room = this.p.ways.find(o => o.key === z?.key)?.room; vault(m, into, s, list, P, n, r); this.keep(m, null); this.keep(into, null, room ? w.indoors.indexOf(room) : -1, undefined, true); return;
    }
    if (kind === 'trench') {
      m.box(pose, ...(s.half as [number, number, number]), { ...SOIL, tint: times(SOIL.tint, 0.7) }, { cut: 0.8 });
      for (let y = y0 + 0.05; y < y1 - 0.08; y += 0.235) for (let a = -len; a < len - 0.02;) { const b = Math.min(len, a + 1.3 + r() * 1.4), slip = (r() - 0.5) * 0.03, gone = r() < 0.05; if (!gone) m.beam(P(a + 0.008, y + 0.11 + slip, 0.018), P(b - 0.008, y + 0.11 - slip + (r() < 0.08 ? -0.09 : 0), 0.018), 0.21, 0.036, n, { ...PLANK, tint: times(PLANK.tint, 0.62 + r() * 0.6) }, r() * 9, 0.8 + 0.2 * (y - y0) / (y1 - y0)); a = b; }
      const posts = Math.max(1, Math.round(len * 2 / 1.6)); for (let i = 0; i <= posts; i++) { const a = -len + 0.08 + (len * 2 - 0.16) * i / posts; m.beam(P(a, y0, 0.06), P(a + (r() - 0.5) * 0.08, y1 + 0.12 + r() * 0.16, 0.05), 0.12, 0.09, n, { ...PLANK, tint: times(PLANK.tint, 0.7) }, r() * 9); }
      for (let a = -len + 1.4; a < len - 0.9; a += 2.6 + r() * 2.4) { const k = 0.7 + r() * 0.5; m.box(F(a, y0 + 1.25 + r() * 0.5, 0.047, (r() - 0.5) * 0.07), 0.52 + r() * 0.2, 0.82, 0.01, { ...SHEET, tint: [SHEET.tint[0] * k, SHEET.tint[1] * k * (0.92 + r() * 0.12), SHEET.tint[2] * k * (0.85 + r() * 0.2)] }, { own: true, off: r() * 5 }); }
    } else if (z?.key === 'cellar') {
      m.box(pose, ...(s.half as [number, number, number]), STONE, { cut: 0.6 }); for (let a = -len + 0.3; a < len; a += 2.1) m.beam(P(a, y0, 0.04), P(a, y1, 0.04), 0.16, 0.10, n, wood(0.34, 0.28, 0.23), r() * 9);
    } else {
      // The ossuary: piers with a niche between each two, and the parish in the niches.
      const top = floor + (z?.key === 'ossuary_end' ? 2.7 : 2.5); m.box(pose, ...(s.half as [number, number, number]), { ...STONE, tint: [0.80, 0.76, 0.68] }, { cut: 0.6 });
      const bays = Math.max(1, Math.round(len * 2 / 2.3)), W = len * 2 / bays; for (let i = 0; i < bays; i++) { const a = -len + (i + 0.5) * W, half = Math.min(W / 2 - 0.2, 0.95); if (half < 0.3) continue;
        m.sheet(Math.max(2, Math.round(half * 4)), 7, (u, v, p) => { const x = (u * 2 - 1) * half, h = 1.78 * Math.sqrt(Math.max(0.05, 1 - 0.55 * (x / half) ** 2)); p.copy(P(a + x, floor + 0.32 + v * h, 0.03 + 0.035 * bumps(x * 3 + i * 7, v * 5, a))); }, BONES, [half * 2, 1.7], true); // old bones, packed to the arch
        m.beam(P(a - half - 0.05, floor + 0.27, 0.05), P(a + half + 0.05, floor + 0.27, 0.05), 0.14, 0.10, n, { ...STONE, tint: [0.95, 0.90, 0.80] }); let last: THREE.Vector3 | null = null; for (let q = 0; q <= 8; q++) { const x = (q / 4 - 1) * (half + 0.05), y = floor + 0.38 + 1.80 * Math.sqrt(Math.max(0.05, 1 - 0.55 * (q / 4 - 1) ** 2)), c = P(a + x, y, 0.05); if (last) m.beam(last, c, 0.15, 0.10, n, { ...STONE, tint: q % 2 ? [1.0, 0.95, 0.85] : [0.85, 0.80, 0.72] }, q); last = c; } }
      for (let i = 0; i <= bays; i++) m.beam(P(-len + i * W, y0, 0.045), P(-len + i * W, Math.min(y1, top + 0.02), 0.045), 0.28, 0.09, n, { ...STONE, tint: [0.95, 0.90, 0.80] }, i);
    }
    this.keep(m, null);
  }
  private faceOf(w: WorldShape, s: SolidInit): 1 | -1 { const yaw = yawOf(s), x = Math.sin(yaw), z = Math.cos(yaw); return heightAt(w, s.p[0] + x * 1.3, s.p[2] + z * 1.3) <= heightAt(w, s.p[0] - x * 1.3, s.p[2] - z * 1.3) ? 1 : -1; }
  /** Recesses are dark, noses pale: the shape shows even where the torch is head-on. */
  private hollow = (p: THREE.Vector3, _n: THREE.Vector3) => 0.72 + 0.42 * bumps(p.x * 1.1, p.y * 1.3, p.z * 1.1) + 0.14 * bumps(p.x * 3.1, p.y * 3.3, p.z * 3.1);

  /** Outside a barrow: rock at its foot, turf on its back. Inside a ceiling that suits what it covers. */
  private cover(s: SolidInit, kind: string, key: string) {
    const [hx, hy, hz] = s.half, pose = poseOf(s), m = new Mold(), i = new Mold(), under = s.p[1] - hy, top = s.p[1] + hy, L = (x: number, y: number, z: number, p: THREE.Vector3) => p.set(x, 0, z).applyMatrix4(pose).setY(y), falls = kind === 'waterfall', mine = kind === 'mine', cave = kind === 'cave' || falls || mine;
    const rise = falls ? 1.8 : 1.15, back = (x: number, z: number, p: THREE.Vector3) => { const e = Math.max(Math.abs(x) / hx, Math.abs(z) / hz, Math.hypot(x / hx, z / hz) * 0.80), d = Math.min(hx - Math.abs(x), hz - Math.abs(z)); L(x, top + rise * (1 - e * e) - (falls ? 0.15 : 0.85) * (1 - smoothstep(d, 0, 0.9)) ** 2, z, p); p.y += 0.26 * bumps(p.x * 0.7, 3, p.z * 0.7) * smoothstep(d, 0, 0.6); };
    m.sheet(Math.max(6, Math.round(hx * 2.4)), Math.max(6, Math.round(hz * 2.2)), (u, v, p) => { back((u * 2 - 1) * (hx - 0.2), (1 - v * 2) * (hz - 0.2), p); }, (u, v) => bumps(u * hx * 1.3, v * hz * 1.3, s.p[0]) > 0.34 || Math.min(u, 1 - u) * hx < 0.18 ? FOOT : TURF, undefined, true);
    const q = V(); for (const [face, len, flip] of [[0, hz, 1], [0, hz, -1], [1, hx, 1], [1, hx, -1]] as const) { const rows = Math.max(3, Math.round((top - under) / 0.42)); m.sheet(Math.round(len * 4), rows, (u, v, p) => { const a = (u * 2 - 1) * len, lean = 1 - 0.24 * smoothstep(v, 0.45, 1) / (face ? hz : hx), x = (face ? a : hx * lean) * flip, z = (face ? hz * lean : -a) * flip; back(x * 0.999, z * 0.999, q); const y = under + (q.y - under) * v; L(x, y, z, p); if (v < 1) { const n = 0.06 * bumps(p.x * 1.7, y * 1.9, p.z * 1.7); warp(p, 0.05); p.addScaledVector(_p.set(face ? 0 : flip, 0, face ? flip : 0).transformDirection(pose), n + 0.02 * (1 - v)); } }, (_u, v) => v > 0.72 && !falls ? TURF : FOOT); }
    const g = V(), a = V(), b = V(), c = V(), blade: Look = { layer: 'canvas', tint: [0.10, 0.15, 0.055] }; for (let k = Math.round(hx * hz * 9); k > 0; k--) { const rim = this.r() < 0.4, x = rim ? (this.r() < 0.5 ? -1 : 1) * (0.86 + 0.12 * this.r()) : this.r() * 2 - 1, z = this.r() * 1.96 - 0.98; back(x * hx, z * hz, g); for (let e = 0; e < 3; e++) { const t = this.r() * 6.3, h = 0.14 + 0.30 * this.r(), q = 0.035; a.set(g.x + Math.cos(t) * q, g.y - 0.03, g.z + Math.sin(t) * q); b.set(g.x - Math.cos(t) * q, g.y - 0.03, g.z - Math.sin(t) * q); c.set(g.x + Math.sin(t * 3) * h * 0.5, g.y + h, g.z + Math.cos(t * 3) * h * 0.5); m.tri(a, b, c, blade, UP); } }
    const land = landAt(this.w, s.p[0], s.p[2]); this.keep(m, null, -1, (p, n) => (n.y > 0.6 ? 1 : this.hollow(p, n)) * (0.55 + 0.45 * smoothstep(p.y - land, 0, 0.7)));
    // From below. The corners come down a little where nobody's head is.
    const inX = hx - (falls ? 0.5 : 0.35), drop = cave ? 0.26 : key === 'cellar' ? 0 : 0.34, k: Look = falls ? WET : mine ? COAL : cave ? ROCK : key === 'cellar' ? wood(0.42, 0.34, 0.28) : { ...STONE, tint: [0.86, 0.81, 0.72] };
    const nx = cave ? Math.round(inX * 4.4) : 8, spans: [number, number][] = [[-hz * 0.995, hz * 0.995]];
    // Over the cage of the lift there is a grate, and the shaft above it (Dam.ts).
    if (mine && Math.abs(s.p[0] - CAGE.x) < 0.5 && Math.abs(s.p[2] - CAGE.z) < hz) { const f = Math.sign(Math.cos(yawOf(s))), a = (CAGE.z - s.p[2]) * f; spans.splice(0, 1, [-hz * 0.995, a - CAGE.long], [a + CAGE.long, hz * 0.995]); }
    for (const [z0, z1] of spans) i.sheet(nx, Math.max(2, Math.round((z1 - z0) * (cave ? 2.1 : 0.8))), (u, v, p) => { const x = (u * 2 - 1) * inX, c = (Math.abs(x) / inX) ** 5; L(x, under - 0.006 - drop * c, z0 + (z1 - z0) * v, p); if (cave) p.y -= 0.10 * (0.5 + 0.5 * bumps(p.x * 1.3, 7, p.z * 1.3)); }, k, undefined, !cave);
    if (!cave) for (let z = -hz + 0.6; z < hz; z += key === 'cellar' ? 1.05 : 2.3) { let last: THREE.Vector3 | null = null; if (key === 'cellar') { i.beam(L(-inX, under - 0.07, z, V()), L(inX, under - 0.07, z, V()), 0.13, 0.14, UP, wood(0.36, 0.30, 0.25), z); continue; } for (let a = 0; a <= 8; a++) { const x = (a / 4 - 1) * inX, c = L(x, under - 0.05 - drop * (Math.abs(x) / inX) ** 5, z, V()); if (last) i.beam(last, c, 0.26, 0.10, UP, { ...STONE, tint: [0.98, 0.93, 0.83] }, a); last = c; } }
    if (cave && !mine) this.drips(i, s, under, falls, key);
    this.keep(i, null, this.p.ways.length ? this.w.indoors.indexOf(this.p.ways.reduce((b, o) => Math.hypot(o.room.p[0] - s.p[0], o.room.p[2] - s.p[2]) < Math.hypot(b.room.p[0] - s.p[0], b.room.p[2] - s.p[2]) ? o : b).room) : -1, mine ? strata : cave ? this.hollow : undefined);
  }
  /** Stalactites: short in the passages, where they end above two metres, long in the chamber, with their stumps below them. */
  private drips(m: Mold, s: SolidInit, under: number, falls: boolean, key: string) {
    const r = this.r, pose = poseOf(s), [hx, , hz] = s.half, n = falls ? 58 : key === 'squeeze' ? 16 : Math.round(hz * 3.4), k: Look = { layer: 'rock', tint: [0.98, 0.93, 0.82], gloss: 0.5 };
    for (let i = 0; i < n; i++) {
      const edge = r() < 0.6, x = (edge ? (r() < 0.5 ? -1 : 1) * (0.55 + 0.3 * r()) : (r() - 0.5) * 1.1) * (hx - 0.6), p = V(x, 0, (r() * 2 - 1) * (hz - 0.8)).applyMatrix4(pose), floor = heightAt(this.w, p.x, p.z), room = Math.max(0, under - 0.06 - floor - 2.02), len = falls ? (0.35 + 1.75 * r() ** 2.2) : Math.min(room, 0.12 + 0.42 * r()); if (floor > -1 || len < 0.1) continue;
      for (let c = 0; c < 1 + r() * 3; c++) { const a = r() * 6.3, d = c ? 0.12 + r() * 0.22 : 0, l = len * (c ? 0.35 + r() * 0.4 : 1), q = V(p.x + Math.cos(a) * d, under + 0.04, p.z + Math.sin(a) * d); m.spike(q, 0.035 + l * 0.085, V(q.x + (r() - 0.5) * 0.05, under - l, q.z + (r() - 0.5) * 0.05), 6, k, r() * 6); }
      if (falls && len > 0.9 && edge) m.spike(V(p.x, floor - 0.04, p.z), 0.12, V(p.x, floor + 0.16 + 0.1 * r(), p.z), 6, k, r() * 6); // low enough to step over
    }
  }
  /** Flags in the crypts, over the ground the server knows. */
  private floor(o: Way) {
    if (o.kind !== 'crypt') return; const [hx, , hz] = o.room.half, m = new Mold(), nx = Math.ceil(hx * 2 / 0.36), nz = Math.ceil(hz * 2 / 0.36); m.sheet(nx, nz, (u, v, p) => { inRoom(o.room, (u * 2 - 1) * hx, (1 - v * 2) * hz, 0, p); p.y = heightAt(this.w, p.x, p.z) + 0.02; }, { layer: o.key === 'cellar' ? 'ground' : 'masonry', tint: o.key === 'cellar' ? [0.7, 0.62, 0.52] : [0.56, 0.53, 0.48], gloss: 0.35 }, [hx * 2.6, hz * 2.6]);
    this.keep(m, null, this.w.indoors.indexOf(o.room));
  }
  /** Slats on two runners down the middle of every trench. They follow the ground, so feet and boards agree. */
  private duckboards() {
    const w = this.w, laid: { x: number; z: number; s: SolidInit }[] = [], r = this.r; for (const s of w.solids) {
      if (s.shape !== 'box' || s.half[0] !== 0.15 || zoneOf(w, s.p[0], s.p[2])?.kind !== 'trench') continue; const yaw = yawOf(s), side = inner(w, s), c = Math.cos(yaw), n = -Math.sin(yaw), dx = Math.sin(yaw), dz = Math.cos(yaw), m = new Mold(), Y = (x: number, z: number) => heightAt(w, x, z);
      for (let a = -s.half[2]; a <= s.half[2]; a += 0.17) {
        const x = s.p[0] + c * side * 1.75 + dx * a, z = s.p[2] + n * side * 1.75 + dz * a; if (laid.some(o => o.s !== s && Math.hypot(o.x - x, o.z - z) < 0.85) || !dug(w, x, z, Y(x, z))) continue; laid.push({ x, z, s }); if (r() < 0.06) continue;
        const h = 0.36 + r() * 0.05, skew = (r() - 0.5) * 0.06, A = V(x + c * h, 0, z + n * h), B = V(x - c * h, 0, z - n * h); A.x += dx * skew; A.z += dz * skew; A.y = Y(A.x, A.z) + 0.045; B.y = Y(B.x, B.z) + 0.045; m.beam(A, B, 0.115, 0.024, UP, { ...DUCK, tint: times(DUCK.tint, 0.6 + r() * 0.6), gloss: 0.3 }, r() * 9);
        if (Math.round(a / 0.17) % 5 === 0) for (const e of [-0.26, 0.26]) { const p = V(x + c * e, 0, z + n * e), q = V(p.x + dx * 0.85, 0, p.z + dz * 0.85); p.y = Y(p.x, p.z) + 0.015; q.y = Y(q.x, q.z) + 0.015; if (a + 0.85 < s.half[2]) m.beam(p, q, 0.06, 0.05, UP, { ...DUCK, tint: times(DUCK.tint, 0.5) }, r() * 9); }
      }
      this.keep(m, null);
    }
  }
  dispose() { this.shell.dispose(); this.church.dispose(); }
}
