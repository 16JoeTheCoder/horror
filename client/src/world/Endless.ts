// The look of Camp Endless on top of what Landmarks and Forest draw from the map: the scrapyard, the quarry, the yard
// between the cabins, and the campfire's tiers. Everything is an instance in the shared batch, so it costs no draw call.
// Big things stand only where the server put a solid of their size (BIG in terrain.ts), so nobody ever walks through a
// wreck. What this file adds by itself is litter that feet step over: nothing of it is higher than 0.22 m.
// The rest of the hill is the class Gallows below: two batches (what stands still, what moves), places from Hill.ts, and night().
import * as THREE from 'three';
import { kitLight, kitMaterial } from '../textures/kit';
import { mist, weather } from '../textures/weather';
import { Batch, type Piece as Bit } from './Batch';
import design from '../../../shared/game_design.json';
import type { MapId } from '../../../shared/protocol';
import { Fixtures, loadGroups } from './Fixtures';
import { blaze, unrest } from './Forest';
import { BELL_UP, CRYPT, hillOf, isTower, letters, nameOf, prints, type Plan } from './Hill';
import { bumps, loadKit, Mold, mote, type Look } from './Mold';
import { inRoom, placesOf } from './Places';
import { Swings } from './Swing';
import { BIG, bigOf, heightAt, HILL, isHill, landAt, outside, rng, type BigKind, type WorldShape } from './terrain';
import type { Body } from './Water';

type Litter = 'tyre' | 'tin' | 'offcut' | 'planks';
type Piece = BigKind | Litter | 'tier2' | 'tier3';
const LITTER: readonly Litter[] = ['tyre', 'tin', 'offcut', 'planks'];
/** What lies where: zone, thing, how many, and between which distances from the middle of the zone. */
const STREWN: readonly [zone: 'scrapyard' | 'quarry' | 'cabins', what: Litter, count: number, from: number, to: number][] = [
  ['scrapyard', 'tyre', 7, 4.6, 9.2], ['scrapyard', 'tin', 7, 4.4, 9.0], ['scrapyard', 'planks', 3, 4.4, 8.5],
  ['quarry', 'offcut', 15, 2.5, 9.6], ['quarry', 'planks', 2, 3.5, 8], ['quarry', 'tyre', 1, 4, 8],
  ['cabins', 'planks', 5, 1.5, 8.5], ['cabins', 'tin', 2, 3, 8.5], ['cabins', 'tyre', 1, 5, 8.5],
];
/** Size of the fire per tier: embers, the story's campfire, a big fire, a bonfire. */
const BLAZE = [0.3, 1, 1.7, 2.9];
const _c = new THREE.Color();

export class Endless {
  private loading: Promise<void> | null = null;
  private fix: Fixtures; private geo: Record<Piece, number> | null = null; private shape: (WorldShape & { map_id?: MapId }) | null = null;
  private hill: Gallows; private ids: number[] = []; private rings: [tier2: number, tier3: number] | null = null; private tier = 0;

  constructor(scene: THREE.Object3D) {
    this.fix = Fixtures.of(scene); this.hill = new Gallows(scene);
  }
  /** The models of the yard and of the hill, fetched once, when Camp Endless is first built. A camp that was built by then is dressed when they arrive. A failed load is tried again on the next call. */
  ensureLoaded(): Promise<void> { return Promise.all([this.yard(), this.hill.ensureLoaded()]).then(() => {}); }
  private yard(): Promise<void> {
    return this.loading ??= Promise.all([loadGroups('/assets/world/yard.glb'), loadGroups('/assets/world/hearth.glb')]).then(([yard, hearth]) => {
      const id = (g: THREE.BufferGeometry | null, name: string) => { if (!g) throw new Error(`no ${name} in the yard models`); return this.fix.batch.geometryId(g); };
      this.geo = Object.fromEntries([...[...Object.keys(BIG), ...LITTER].map(k => [k, id(yard(k), k)]), ...['tier2', 'tier3'].map(k => [k, id(hearth(k), k)])]) as Record<Piece, number>;
      this.dress();
    }).catch(e => { this.loading = null; console.error('Camp Endless: models did not load', e); });
  }

  /** After every world build, whatever the map: anywhere but in Camp Endless it only clears up after itself. */
  build(w: WorldShape & { map_id?: MapId }): void {
    this.shape = w; this.hill.build(w); if (w.map_id === 'endless') void this.ensureLoaded(); else blaze.want = 1; this.dress();
  }
  /** Takes away what stood and, in Camp Endless, puts it anew. The geometry is the shared batch's and stays: only instances come and go. */
  private dress(): void {
    for (const id of this.ids) this.fix.batch.drop(id); this.ids.length = 0; this.rings = null; this.fix.batch.dirty = true; this.fix.changed();
    const w = this.shape; if (w?.map_id !== 'endless') return;
    if (this.geo) {
      for (const s of w.solids) { const k = bigOf(s); if (k) this.put(k, s.p[0], s.p[1] - s.half[1], s.p[2], 2 * Math.atan2(s.q[1], s.q[3])); }
      this.strew(w);
      const f = w.landmarks.find(l => l.key === 'campfire'); if (f) this.rings = [this.put('tier2', ...f.p, 0.4), this.put('tier3', ...f.p, 0.4)];
    }
    this.setTier(this.tier);
  }

  /** 0 embers, 1 campfire, 2 half a ring of scrap, 3 a bonfire in a closed one. Same light, only stronger and further. */
  setTier(tier: number): void {
    const t = THREE.MathUtils.clamp(Math.round(tier), 0, 3); if (this.shape?.map_id === 'endless') blaze.want = BLAZE[t];
    if (this.rings) { this.fix.batch.show(this.rings[0], t === 2); this.fix.batch.show(this.rings[1], t === 3); if (t !== this.tier) this.fix.changed(); } this.tier = t;
  }

  /** What the hill looks like by now: `n` = MatchSnap.night, `dark` = stage 'night'. Call it as often as you like; it only acts when something changed. */
  night(n: number, dark: boolean): void { this.hill.night(n, dark); }
  /** The bell in the tower was rung. */
  ring(): void { this.hill.ring(); }
  /** Once per frame, before Forest.update and Water.update. `bodies` push what hangs. */
  update(dt: number, eye: THREE.Vector3, bodies: readonly Body[]): void { this.hill.update(dt, eye, bodies); }

  private put(k: Piece, x: number, y: number, z: number, yaw: number, size = 1): number {
    const n = new THREE.Object3D(); n.position.set(x, y, z); n.rotation.y = yaw; n.scale.setScalar(size); n.updateMatrixWorld(true); _c.setScalar(1);
    const id = this.fix.batch.attachNode(n, this.geo![k], _c, 0); this.ids.push(id); return id;
  }

  /** The same litter for everybody: it depends on nothing but the map. */
  private strew(w: WorldShape) {
    const r = rng(4711), zones = design.maps.endless.zones, taken: [number, number][] = [];
    const clear = (x: number, z: number) => w.indoors.every(h => outside(h, x, z) > 1.1) && w.trees.every(t => Math.hypot(t.p[0] - x, t.p[2] - z) > t.r + 0.8) && w.rocks.every(o => Math.hypot(o.p[0] - x, o.p[2] - z) > Math.max(o.half[0], o.half[2]) + 0.7)
      && w.solids.every(s => { const a = 2 * Math.atan2(s.q[1], s.q[3]); return outside({ p: s.p, half: s.half, yaw: a }, x, z) > 0.75; }) && taken.every(t => Math.hypot(t[0] - x, t[1] - z) > 1.3);
    for (const [zone, what, count, from, to] of STREWN) for (let i = 0, tries = 0; i < count && tries < 200; tries++) {
      const [cx, cz] = zones[zone], a = r() * 6.283, d = from + r() * (to - from), x = cx + Math.sin(a) * d, z = cz + Math.cos(a) * d, yaw = r() * 6.283, size = what === 'tyre' ? 1 : 0.85 + r() * 0.3;
      if (!clear(x, z)) continue; taken.push([x, z]); this.put(what, x, heightAt(w, x, z) - 0.01, z, yaw, size); i++;
    }
  }
}

const OWN = ['stone_a', 'stone_b', 'stone_c', 'stone_d', 'mound', 'heap', 'spade', 'hanged', 'noose', 'post_a', 'post_b', 'post_c', 'duck', 'wire', 'helmet', 'plate', 'shards', 'lid', 'meal', 'range'] as const, PARISH = ['bell', 'coffin', 'skull', 'bones', 'candles', 'hook', 'carcass'] as const, LAMPS = ['lantern', 'lantern2'] as const;
type Thing = (typeof OWN)[number] | (typeof PARISH)[number] | (typeof LAMPS)[number]; const THINGS: readonly Thing[] = [...OWN, ...PARISH, ...LAMPS];
/** Nights from which something is different (server/src/survival.rs has the first two): water in the trench, nothing keeps the crypts shut, and the nights in which a cabin's lamp fails, a while after dark. */
const FLOODED = 3, UNSEALED = 5, LAMP_DIES = [2, 4], DIES_AFTER = 25, DIES_SEC = 7;
/** Ropes along the beam (0..1), and the night from which somebody hangs on each. */
const ROPES = [[0.52, 0], [0.30, 3], [0.76, 6]] as const, FOG = { night: 1.9, day: 0.8, top: -0.6 };
const BORN = ['1987 -', '1998 -', '1992 -', '1979 -', '1981 -', '1995 -'];
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _one = V(1, 1, 1), { clamp, smoothstep } = THREE.MathUtils;
interface Put { size?: number; pitch?: number; roll?: number; open?: number; tint?: number; /** Nights it is there; always without. */ on?: (n: number) => boolean }

class Gallows {
  private loading: Promise<void> | null = null;
  private geo: THREE.BufferGeometry[] | null = null; private w: WorldShape | null = null; private here = false;
  private still: Batch; private moving: Batch; private swings = new Swings(); private bell: { id: number; p: THREE.Vector3; a: number; v: number } | null = null;
  /** Pieces that come and go with the nights. */
  private shifts: { b: Batch; id: number; on: (n: number) => boolean }[] = [];
  /** What floats in the trench, once there is water to float in. */
  private afloat: number[] = []; private wet = false;
  private n = 0; private dark = false; private since = 0; private t = 0;

  constructor(private scene: THREE.Object3D) {
    this.still = this.batch('hill', [{ g: mote() }]); this.moving = this.batch('hanging', [{ g: mote() }]);
  }
  ensureLoaded(): Promise<void> {
    return this.loading ??= Promise.all([loadKit('/assets/world/gallows.glb'), loadKit('/assets/world/parish.glb'), loadKit('/assets/world/works.glb')]).then(([own, parish, works]) => {
      // The second cabin's lantern burns on the second line.
      const lantern = works('lantern'), other = lantern.clone(), glow = other.attributes.aInfo as THREE.BufferAttribute; for (let i = 0; i < glow.count; i++) if (glow.getY(i) > 0) glow.setY(i, glow.getY(i) + 2);
      this.geo = [...OWN.map(k => own(k)), ...PARISH.map(k => parish(k)), lantern, other]; if (this.w) { this.furnish(this.w); Fixtures.of(this.scene).changed(); }
    }).catch(e => { this.loading = null; console.error('Gallows Hill: models did not load', e); });
  }
  private batch(name: string, pieces: Bit[], shapes: readonly THREE.BufferGeometry[] = []) { const b = new Batch(kitMaterial(), shapes, pieces, { name, tint: true, cast: true, far: 48 }); this.scene.add(b.mesh); return b; }

  build(w: WorldShape): void {
    this.w = w; this.here = isHill(w); this.n = 0; this.dark = false; this.since = 0; unrest.open = false; mist.x = 0; if (this.here) void this.ensureLoaded(); else if (this.still.ids.length < 2) { this.swings.clear(); this.shifts = []; this.afloat = []; this.wet = false; this.bell = null; return; }
    this.furnish(w);
  }
  /** The things of the hill, as far as the nights have got. Also when the models come late. */
  private furnish(w: WorldShape): void {
    this.swings.clear(); this.shifts = []; this.afloat = []; this.wet = false; this.bell = null;
    const rafts: number[] = []; const still: Bit[] = [], moving: Bit[] = [], late: { moves: boolean; i: number; on: (n: number) => boolean }[] = [], id = (k: Thing) => THINGS.indexOf(k);
    const put = (g: Thing | THREE.BufferGeometry, p = V(), yaw = 0, o: Put = {}) => { if (o.on) late.push({ moves: false, i: still.length, on: o.on }); still.push({ g: typeof g === 'string' ? id(g) : g, at: new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(o.pitch ?? 0, yaw, o.roll ?? 0, 'YXZ')), V(1, 1, 1).multiplyScalar(o.size ?? 1)), tint: new THREE.Color().setScalar(o.tint ?? 1), open: o.open ?? 1 }); };
    const hang = (k: Thing, p: THREE.Vector3, yaw: number, len: number, heavy: number, gaze = 0, open = 1, on?: (n: number) => boolean) => { if (on) late.push({ moves: true, i: moving.length, on }); this.swings.add(moving.length, p, yaw, len, heavy, 1, gaze); moving.push({ g: id(k), open }); };
    if (this.geo && this.here) {
      const plan = hillOf(w), r = rng((w.seed ?? 3) ^ 0x3c1d); this.yard(w, plan, r, put); const from0 = this.trench(w, r, put, () => still.length); for (let i = from0; i < still.length; i++) rafts.push(i); this.houses(w, r, put, hang); this.crypts(w, plan, r, put);
      if (plan.gallows) { const { from, to } = plan.gallows; for (const [f, since] of ROPES) { const p = from.clone().lerp(to, f); p.y -= 0.14; hang('hanged', p, r() * 6, 1.5, 9, 0.16, 1, since ? n => n >= since : undefined); if (since) hang('noose', p.clone(), r() * 6, 0.8, 1, 0.05, 1, n => n < since); } }
      const s = w.solids.find(isTower); if (s) { this.bell = { id: moving.length, p: V(s.p[0], s.p[1] - s.half[1] + BELL_UP, s.p[2]), a: 0, v: 0 }; moving.push({ g: id('bell'), open: 1 }); }
    }
    const g = this.geo ?? []; this.still.dispose(); this.moving.dispose(); this.still = this.batch('hill', still.length ? still : [{ g: mote() }], still.length ? g : []); this.moving = this.batch('hanging', moving.length ? moving : [{ g: mote() }], moving.length ? g : []);
    this.afloat = rafts.map(i => this.still.ids[i]); for (const i of this.afloat) this.still.mesh.setVisibleAt(i, false);
    this.shifts = late.map(o => { const b = o.moves ? this.moving : this.still; return { b, id: b.ids[o.i], on: o.on }; }); this.turn(this.n || 1); this.pose();
  }

  /** Graves, the ones that open, the posts, and tracks. */
  private yard(w: WorldShape, plan: Plan, r: () => number, put: (g: Thing | THREE.BufferGeometry, p?: THREE.Vector3, yaw?: number, o?: Put) => void) {
    const cut: Look = { layer: 'canvas', tint: [0.030, 0.030, 0.026] }, Y = (x: number, z: number) => heightAt(w, x, z); let first = true;
    for (const g of plan.graves) {
      const p = V(g.x, g.y, g.z), lean = (r() - 0.5) * 0.05, tone = 0.72 + r() * 0.4; put((['stone_a', 'stone_b', 'stone_c', 'stone_d'] as const)[g.look], p, g.yaw, { pitch: lean, tint: tone });
      if (g.slot >= 0) {
        const m = new Mold(), n = V(0, 0, 1), at = (y: number) => (x: number, dy: number) => V(x, y + dy, 0.087); letters(m, nameOf(g.slot), 0.47, 0.115, at(0.70), n, cut, 0.14); letters(m, BORN[g.slot], 0.30, 0.075, at(0.53), n, cut, 0.14); put(m.finish(), p, g.yaw, { pitch: lean });
        // Somebody lights a candle before a name, one more every night.
        const k = g.slot + 1; put('candles', V(g.x, Y(g.x, g.z + 0.24) + 0.005, g.z + 0.24), 0, { size: 0.8, on: q => q > k });
      }
      const o = g.pit, cx = o ? (o.x0 + o.x1) / 2 : g.x, cz = o ? (o.z0 + o.z1) / 2 : g.z + 1.3, open = (q: number) => q >= UNSEALED;
      if (g.mound) put('mound', V(cx, Y(cx, cz), cz), (r() - 0.5) * 0.1, { tint: 0.8 + r() * 0.3, on: o ? q => q < UNSEALED : undefined }); if (!o) continue;
      const side = r() < 0.5 ? -1 : 1, hx = cx + side * 0.90; put('heap', V(hx, Y(hx, cz), cz), (r() - 0.5) * 0.2, { on: o.late ? open : undefined, tint: o.late ? 0.7 : 1 });
      if (o.late) { const lx = cx - side * 0.86, lz = cz + 0.1; put('lid', V(lx, Y(lx, lz), lz), side * 0.35, { on: open }); put('lid', V(cx, Y(cx, cz - 0.3) + 0.01, cz - 0.3), Math.PI / 2 + side * 0.22, { on: open }); put('coffin', V(cx, Y(cx, cz) - 1.2, cz), Math.PI, { on: open, open: 0.2, tint: 0.7 }); }
      else if (first) { first = false; const x = cx - side * 0.75; put('spade', V(x, Y(x, cz), cz), 0.4); }
    }
    for (const q of plan.posts) put((['post_a', 'post_b', 'post_c'] as const)[q.kind], V(q.x, q.y, q.z), q.yaw, { pitch: -0.03, roll: (r() - 0.5) * 0.10, on: q.on });
    plan.trails.forEach((t, i) => { const m = new Mold(); prints(m, w, t, i > 0); if (m.count) put(m.finish(), V(), 0, { on: i ? n => n >= UNSEALED : undefined }); });
  }

  /** Duckboards at the bottom, wire along the far rim, and what was left lying there. */
  private trench(w: WorldShape, r: () => number, put: (g: Thing, p?: THREE.Vector3, yaw?: number, o?: Put) => void, count: () => number): number {
    const R = HILL.ring, Y = (a: number, d: number) => heightAt(w, Math.sin(a) * d, Math.cos(a) * d), spot = (a: number, d: number, up = 0) => V(Math.sin(a) * d, Y(a, d) + up, Math.cos(a) * d), gap = (a: number) => Math.abs(Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) - Math.PI / 2);
    // Along +x of its own a piece at angle a runs on round the ring; it lies as steep as the ground under its two ends.
    const lay = (k: Thing, a: number, d: number, long: number, up: number, o: Put = {}) => { const e = long / 2 / d, y0 = Y(a - e, d), y1 = Y(a + e, d), p = spot(a, d); p.y = Math.max(p.y, (y0 + y1) / 2) + up; put(k, p, a, { roll: Math.atan2(y1 - y0, long), ...o }); };
    for (let i = 0, n = Math.round(Math.PI * 2 * R / 1.38); i < n; i++) { const a = i / n * Math.PI * 2; if (gap(a) < HILL.bridge + 0.05 || r() < 0.10) continue; lay('duck', a + (r() - 0.5) * 0.002, R + (r() - 0.5) * 0.12, 1.3, 0.012, { tint: 0.65 + r() * 0.5, open: 0.3 }); }
    for (let i = 0, d = R + 4.4, n = Math.round(Math.PI * 2 * d / 3.0); i < n; i++) { const a = i / n * Math.PI * 2, p = spot(a, d); if (gap(a) < HILL.bridge + 0.03 || bumps(a * 7, 2, 5) < -0.12 || w.trees.some(t => Math.hypot(t.p[0] - p.x, t.p[2] - p.z) < 1.8) || w.rocks.some(o => Math.hypot(o.p[0] - p.x, o.p[2] - p.z) < 2.6)) continue; lay('wire', a, d, 3, -0.02, { tint: 0.8 + r() * 0.4 }); }
    for (let i = 0; i < 26; i++) { const a = (i + r()) / 26 * Math.PI * 2, low = i % 4 === 0, d = low ? R + (r() < 0.5 ? -1.2 : 1.2) : R + (r() < 0.6 ? 3.6 : -3.4) + r() * 0.5; if (gap(a) < HILL.bridge) continue; const over = r() < 0.3; put('helmet', spot(a, d, over ? 0.15 : -0.01), r() * 6.3, { roll: over ? Math.PI + (r() - 0.5) * 0.4 : (r() - 0.5) * 0.5, pitch: (r() - 0.5) * 0.4, open: low ? 0.3 : 1, tint: 0.8 + r() * 0.4 }); if (i % 5 === 2) put('skull', spot(a + 0.012, d, -0.03), r() * 6, { tint: 0.7 }); }
    // The water lifts what is not nailed down.
    const first = count();
    for (let i = 0; i < 22; i++) { const a = (i + r()) / 22 * Math.PI * 2; if (gap(a) < HILL.bridge + 0.05) continue; const p = spot(a, R + (r() - 0.5) * 1.6); p.y = HILL.flood - 0.055; put(i % 3 === 1 ? 'helmet' : 'duck', p, r() * 6.3, { roll: i % 3 === 1 ? Math.PI : (r() - 0.5) * 0.08, open: 0.4 }); }
    return first;
  }

  private houses(w: WorldShape, r: () => number, put: (g: Thing, p?: THREE.Vector3, yaw?: number, o?: Put) => void, hang: (k: Thing, p: THREE.Vector3, yaw: number, len: number, heavy: number, gaze?: number, open?: number, on?: (n: number) => boolean) => void) {
    const P = placesOf(w); for (const l of P.lamps) { if (l.shape === 'lantern') hang(l.line ? 'lantern2' : 'lantern', l.p.clone(), l.yaw, 0.3, 1.2, 0, l.room < 0 ? 1 : 0); else if (l.shape === 'candles') put('candles', l.p, l.yaw, { open: 0 }); }
    for (const h of P.houses) if (h.kind === 'farm') {
      const R = (x: number, y: number, z: number) => inRoom(h.room, x, z, h.ground + y), top = h.room.half[1] * 2, yaw = h.room.yaw;
      if (h.room.p[2] > 0) { put('meal', R(-1.62, 0.832, -1.292), yaw, { open: 0 }); put('range', R(1.2, 0.01, -1.292), yaw, { open: 0 }); for (const [x, z] of [[-1.6, 1.8], [0.9, 0.6]]) hang('hook', R(x, top - 0.12, z), yaw + r() * 6, 0.6, 1, 0, 0); }
      else { hang('hanged', R(-0.6, top - 0.12, 1.1), yaw, 1.5, 9, 0.12, 0, n => n >= 4); for (const [x, z] of [[-2.2, 0.6], [1.0, 2.6]]) hang('carcass', R(x, top - 0.12, z), yaw + r() * 6, 1.1, 5, 0, 0); hang('hook', R(-0.6, top - 0.12, 1.1), yaw, 0.6, 1, 0, 0, n => n < 4); }
      for (let i = 0; i < 3; i++) put('bones', R(-3.1 + i * 0.5, 1.38, -3.95 + 0.1 * i), r() * 6, { open: 0, tint: 0.6 });
    }
  }

  /** Plates that fall in the fifth night, bones along the walls, and one who stands at the far end. */
  private crypts(w: WorldShape, plan: Plan, r: () => number, put: (g: Thing, p?: THREE.Vector3, yaw?: number, o?: Put) => void) {
    for (const list of plan.niches.values()) for (const o of list) {
      const n = V(Math.sin(o.yaw), 0, Math.cos(o.yaw)), p = o.p.clone().setY(o.p.y - 0.03); if (o.state) put('plate', p, o.yaw, { open: 0, tint: 0.55 + r() * 0.25, on: o.state === 1 ? q => q < UNSEALED : undefined });
      if (o.state === 1 && o.row) { const at = o.p.clone().addScaledVector(n, 0.02); at.y = CRYPT.floor + 0.03; put('shards', at, o.yaw, { open: 0, tint: 0.6, on: q => q >= UNSEALED }); }
      if (o.state === 0 && r() < 0.5) put('skull', o.p.clone().addScaledVector(n, -0.03 - r() * 0.02).setY(o.p.y + 0.005), o.yaw + (r() - 0.5) * 0.8, { open: 0, tint: 0.7 });
    }
    for (const o of placesOf(w).ways) if (o.kind === 'crypt') {
      const s = Math.sign(o.room.p[0]), back = CRYPT.back - 0.02; put('coffin', V(CRYPT.x * s, CRYPT.floor + 0.98, back * s), s > 0 ? 0 : Math.PI, { pitch: -Math.PI / 2, open: 0, tint: 0.9 });
      for (let i = 0; i < 26; i++) { const e = r() < 0.5 ? -1 : 1, u = 2.8 + r() * 13.2; put(r() < 0.5 ? 'skull' : 'bones', V(CRYPT.x * s + e * (CRYPT.half - 0.13 - r() * 0.12), CRYPT.floor + 0.025, u * s), r() * 6, { open: 0, tint: 0.5 + r() * 0.4, size: 0.85 + r() * 0.2, roll: (r() - 0.5) * 0.3 }); }
    }
  }

  night(n: number, dark: boolean): void {
    if (!this.here || !(n > 0) || (n === this.n && dark === this.dark)) return; const joined = this.n === 0; if (dark && !this.dark) this.since = joined ? DIES_AFTER + DIES_SEC : 0; this.dark = dark; if (n !== this.n) this.turn(n);
  }
  /** Everything that is another way from this night on, in one go: by day nobody is there to see it happen. */
  private turn(n: number) {
    this.n = n === 1 && !this.dark && this.n === 0 ? 0 : n; for (const o of this.shifts) o.b.mesh.setVisibleAt(o.id, o.on(n)); if (!this.here) return; unrest.open = n >= UNSEALED;
  }
  ring(): void { if (this.bell) this.bell.v += 3.4; }

  /** 1 = burns. A cabin's lamp goes out while somebody looks on, some time into its night, and stays out. */
  private lamp(i: number): number {
    const d = LAMP_DIES[i], t = this.t; if (this.n > d) return 0; const k = this.n === d && this.dark ? (this.since - DIES_AFTER) / DIES_SEC : 0; if (k >= 1) return 0;
    const calm = 0.88 + 0.08 * Math.sin(t * 6.1 + i * 2) + 0.04 * Math.sin(t * 17 + i); return k <= 0 ? calm : Math.sin(t * 9) * Math.sin(t * 3.7 + 1) > k * 1.3 - 0.75 ? calm * (1 - 0.6 * k) : 0.06;
  }
  update(dt: number, eye: THREE.Vector3, bodies: readonly Body[]): void {
    if (!this.here) return; this.t += dt; this.since += dt; const t = this.t, h = Math.min(dt, 0.033), n = this.n;
    kitLight.lamps.value.set(this.lamp(0), this.lamp(1), 0.80 + 0.13 * Math.sin(t * 8.3) * Math.sin(t * 3.1 + 1) + 0.07 * Math.sin(t * 23));
    // Below ground it stays out: the crypts have an air of their own.
    const low = smoothstep(landAt(this.w!, eye.x, eye.z) - 0.6 - eye.y, 0, 0.9), fog = n >= UNSEALED ? (this.dark ? FOG.night * (1 + 0.06 * Math.min(6, n - UNSEALED)) : FOG.day) * (1 - 0.8 * low) : 0; mist.x += (fog - mist.x) * Math.min(1, dt * 0.5); mist.y = FOG.top + 0.25 * Math.sin(t * 0.13);
    // Mud: what the water reaches, and in patches all the foot of the hill.
    const wet = n >= FLOODED ? 1 : 0, tide = weather.tide.value; tide.y = wet ? HILL.foot - 0.12 : HILL.flood; tide.z += (wet - tide.z) * Math.min(1, dt); tide.w = tide.z * 0.35;
    const up = tide.x > HILL.flood - 0.3; if (up !== this.wet) { this.wet = up; for (const i of this.afloat) this.still.mesh.setVisibleAt(i, up); }
    this.swings.push(dt, t, eye, bodies); const b = this.bell; if (b) { b.v += (-7.5 * Math.sin(b.a) - 0.22 * b.v) * h; b.a += b.v * h; } this.pose();
  }
  private pose() {
    if (this.swings.length) this.swings.pose(this.moving); const b = this.bell; if (b) this.moving.mesh.setMatrixAt(this.moving.ids[b.id], _m.compose(b.p, _q.setFromEuler(_e.set(0, 0, clamp(b.a, -1.4, 1.4) * 0.62)), _one));
  }
}
