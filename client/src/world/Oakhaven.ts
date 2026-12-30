// What only the sunken parish has: hooks that still swing when somebody has passed, the taxidermist's animals, the bell and
// its rope, the pump with its flywheel, the sluice wheel, lamps, the stained glass. Two draw calls for everything that casts
// (what stands still, what moves) and one for the glass. MAIN tells it what happened: ring(), pumps(k), sluice(k).
// Nothing here has a collider, so it hangs, hugs a wall, lies flat, or fills a box the server has made solid.
import * as THREE from 'three';
import { FILAMENT, kitLight, kitMaterial } from '../textures/kit';
import { roofedLights } from '../textures/triplanar';
import { weather } from '../textures/weather';
import { Batch, type Piece } from './Batch';
import { Fixtures } from './Fixtures';
import { BELFRY, thingOf, type Pane } from './Kit';
import { bumps, loadKit, Mold, mote, type Look } from './Mold';
import { dressed, inner, inRoom, placesOf, yawOf, zoneOf } from './Places';
import { Swings } from './Swing';
import { heightAt, isDam, isHill, rng, type WorldShape } from './terrain';
import type { Body } from './Water';

const PARISH = ['bell', 'hook', 'carcass', 'stag', 'bear', 'fox', 'owl', 'skull', 'bones', 'coffin', 'candles', 'cross', 'drip', 'stretcher'] as const, WORKS = ['pump', 'flywheel', 'rod', 'wheel', 'rack', 'cage', 'lantern', 'speaker', 'sandbag', 'boat'] as const, OWN = ['curtain', 'rope', 'shelf', 'pole', 'riser'] as const;
type Thing = (typeof PARISH)[number] | (typeof WORKS)[number] | (typeof OWN)[number]; const ALL: readonly Thing[] = [...PARISH, ...WORKS, ...OWN];
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _r = new THREE.Quaternion(), _e = new THREE.Euler(), _s = V(1, 1, 1), _p = V();
const { clamp, smoothstep } = THREE.MathUtils;

interface Turner { id: number; p: THREE.Vector3; yaw: number; kind: 'flywheel' | 'rod' | 'wheel' | 'rack' | 'bell' | 'rope'; k: number }

/** The maps whose things these are: the dam is furnished by Blackwater.ts, all but its glass, the hill by Endless.ts. */
const furnished = (w: WorldShape) => dressed(w) && !isDam(w) && !isHill(w);

/** Things too simple for a model. */
export function own(): Record<(typeof OWN)[number], THREE.BufferGeometry> {
  const cloth: Look = { layer: 'canvas', tint: [0.52, 0.54, 0.48] }, rope: Look = { layer: 'canvas', tint: [0.42, 0.33, 0.20] }, wood: Look = { layer: 'timber', tint: [0.42, 0.34, 0.28], lie: true }, make = (f: (m: Mold) => void) => { const m = new Mold(); f(m); return m.finish(); };
  return {
    curtain: make(m => { for (const e of [1, -1]) m.sheet(18, 13, (u, v, p) => { const a = e > 0 ? u : 1 - u, h = 0.12 + 0.10 * (1 - v); p.set((a - 0.5) * 1.7, -2.05 * (1 - v) + 0.09 * Math.sin(a * 11) * (1 - v), Math.sin(a * 25) * 0.05 * (0.4 + h * 4) + e * 0.003); }, (u, v) => { const a = e > 0 ? u : 1 - u; const d = Math.hypot(a - 0.62, (v - 0.5) * (v < 0.5 ? 0.55 : 1.5)) + 0.07 * bumps(a * 14, v * 9, 3), k = clamp((0.24 - d) * 9, 0, 1); return { ...cloth, tint: [0.52 - 0.40 * k, 0.54 - 0.50 * k, 0.48 - 0.45 * k] }; }, [1.7, 2.05], true); m.beam(V(-0.9, 0.02, 0), V(0.9, 0.02, 0), 0.02, 0.02, V(0, 1, 0), { layer: 'metal', tint: [0.4, 0.4, 0.4] }); }),
    rope: make(m => { m.beam(V(0, 0, 0), V(0, -5.75, 0), 0.028, 0.028, V(1, 0, 0), rope); for (let i = 0; i < 9; i++) m.beam(V(0, -4.35 - i * 0.09, 0), V(0, -4.44 - i * 0.09, 0), 0.075, 0.075, V(1, 0, i * 0.4), { layer: 'canvas', tint: i % 3 === 1 ? [0.75, 0.70, 0.60] : [0.42, 0.045, 0.04] }); m.box(new THREE.Matrix4().makeTranslation(0, -5.8, 0), 0.04, 0.06, 0.04, rope); }),
    shelf: make(m => { m.box(new THREE.Matrix4().makeTranslation(0, -0.016, -0.02), 0.30, 0.014, 0.13, wood, { own: true }); for (const e of [-0.2, 0.2]) m.beam(V(e, -0.03, 0.08), V(e, -0.2, -0.13), 0.03, 0.03, V(1, 0, 0), wood); }),
    pole: make(m => { const w: Look = { layer: 'bark', tint: [0.9, 0.82, 0.74] }; for (let i = 0; i < 8; i++) { const a = (k: number) => V(Math.cos(k / 8 * 6.2832) * 0.095, 0, Math.sin(k / 8 * 6.2832) * 0.095), p = a(i + 1), q = a(i); m.quad(V(p.x, -0.1, p.z), V(q.x, -0.1, q.z), V(q.x, 4.4, q.z), V(p.x, 4.4, p.z), w, [i * 0.07 + 0.07, 0, i * 0.07, 0, i * 0.07, 4.5, i * 0.07 + 0.07, 4.5]); } m.beam(V(0.10, 0, 0.02), V(0.10, 3.9, 0.02), 0.03, 0.03, V(1, 0, 0), { layer: 'metal', tint: [0.05, 0.05, 0.05] }); }),
    riser: make(m => { const w: Look = { layer: 'metal', tint: [0.42, 0.20, 0.11] }; m.beam(V(-0.62, 1.5, -0.74), V(-0.62, 3.8, -0.74), 0.2, 0.2, V(1, 0, 0), w); m.beam(V(-0.62, 3.25, -0.74), V(4.6, 3.25, -0.74), 0.2, 0.2, V(0, 1, 0), w); for (const x of [0.9, 2.6, 4.2]) m.beam(V(x, 3.25, -0.74), V(x + 0.06, 3.25, -0.74), 0.32, 0.32, V(0, 1, 0), w); }),
  };
}

export class Oakhaven {
  private loading: Promise<void> | null = null;
  private geo: THREE.BufferGeometry[] | null = null; private w: WorldShape | null = null; private panes: readonly Pane[] = [];
  private still: Batch; private moving: Batch; private glass: THREE.Mesh; private fall = { value: -1 }; private time = 0;
  private swings = new Swings(); private turners: Turner[] = []; private bell = { a: 0, v: 0, rung: 0 }; private power = 0; private powerWant = 0; private spin = 0; private turned = 0; private turnWant = 0; private dark = false;

  constructor(private scene: THREE.Object3D) {
    this.still = this.batch('parish', [{ g: mote() }]); this.moving = this.batch('swinging', [{ g: mote() }]);
    this.glass = new THREE.Mesh(this.pane([]), glassMaterial(this.fall)); this.glass.name = 'glass'; this.glass.matrixAutoUpdate = false; scene.add(this.glass);
  }
  /** The load that is under way or done; resolved if no map has asked for one. Asks for nothing by itself. */
  get ready(): Promise<void> { return this.loading ?? Promise.resolve(); }
  /** The models, fetched once, when the first map that needs them is built. A world that was built by then is furnished when they arrive. A failed load is tried again on the next call. */
  ensureLoaded(): Promise<void> {
    return this.loading ??= Promise.all([loadKit('/assets/world/parish.glb'), loadKit('/assets/world/works.glb')]).then(([a, b]) => { const o = own(); this.geo = [...PARISH.map(n => a(n)), ...WORKS.map(n => b(n)), ...OWN.map(n => o[n])]; if (this.w) { this.furnish(this.w); Fixtures.of(this.scene).changed(); } }) // the kept shadow maps were drawn without them
      .catch(e => { this.loading = null; console.error('Oakhaven: models did not load', e); });
  }
  private batch(name: string, pieces: Piece[], shapes: readonly THREE.BufferGeometry[] = []) { const b = new Batch(kitMaterial(), shapes, pieces, { name, tint: true, cast: true, far: 45 }); this.scene.add(b.mesh); return b; }

  /** After every world build and after Kit.build, which cut the glass. */
  build(w: WorldShape, panes: readonly Pane[]): void {
    this.w = w; this.panes = panes; this.power = this.powerWant = this.turned = this.turnWant = this.spin = 0; this.bell = { a: 0, v: 0, rung: 0 }; this.fall.value = -1; kitLight.lamps.value.set(1, 0, 1); for (const t of kitLight.tones.value) t.copy(FILAMENT); for (const b of kitLight.beacons.value) b.set(0, 0, 0, 0);
    this.glass.geometry.dispose(); this.glass.geometry = this.pane(panes); this.glass.visible = panes.length > 0;
    if (furnished(w)) void this.ensureLoaded(); this.furnish(w);
  }
  /** The things of the map. Also when the models come late: it leaves alone what the match has done since (bell, pumps, glass). */
  private furnish(w: WorldShape): void {
    this.swings.clear(); this.turners = [];
    const still: Piece[] = [], moving: Piece[] = [], r = rng((w.seed ?? 3) ^ 0x7a11), id = (n: Thing) => ALL.indexOf(n), put = (n: Thing, p: THREE.Vector3, yaw = 0, o: { size?: number; pitch?: number; roll?: number; open?: number; tint?: number } = {}) => { still.push({ g: id(n), at: new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(o.pitch ?? 0, yaw, o.roll ?? 0, 'YXZ')), V(1, 1, 1).multiplyScalar(o.size ?? 1)), tint: new THREE.Color().setScalar(o.tint ?? 1), open: o.open ?? 0 }); };
    const hang = (n: Thing, p: THREE.Vector3, yaw: number, len: number, heavy: number, size = 1) => { this.swings.add(moving.length, p, yaw, len, heavy, size); moving.push({ g: id(n), open: 0 }); }, turn = (kind: Turner['kind'], p: THREE.Vector3, yaw: number, k = 0, open = 0) => { this.turners.push({ id: moving.length, p, yaw, kind, k }); moving.push({ g: id(kind), open }); };
    if (this.geo && furnished(w)) {
      const P = placesOf(w);
      for (const h of P.houses) {
        const R = (x: number, y: number, z: number) => inRoom(h.room, x, z, h.ground + y), [hx, hy, hz] = h.room.half, yaw = h.room.yaw, W = Math.PI / 2;
        if (h.kind === 'butcher') { for (const x of [-1.0, 0.9]) for (let i = 0; i < 6; i++) { const z = -2.4 + i * 0.92 + r() * 0.12; if (x < 0 && (i === 2 || i === 3 || i === 5)) hang('carcass', R(x, hy * 2 - 0.2, z), yaw + r() * 6, 1.1, 5, 0.94 + r() * 0.08); else hang('hook', R(x, hy * 2 - 0.2, z), yaw + r() * 6, 0.62, 1, 0.9 + r() * 0.3); } }
        else if (h.kind === 'clinic') { hang('curtain', R(-1.15, 2.36, 0.7), yaw + W, 1.3, 1.4); hang('curtain', R(1.35, 2.36, 0.9), yaw + W, 1.3, 1.4); hang('drip', R(-2.2, hy * 2, 0.6), yaw, 0.9, 1); hang('drip', R(2.5, hy * 2, 1.5), yaw + 2, 0.9, 1); put('stretcher', R(-2.5, 0.02, 0.5), yaw + 0.06); put('stretcher', R(2.6, 0.02, 1.0), yaw - 0.10); }
        else if (h.kind === 'barn') {
          // Everything up on the loft looks at the door. The seat of the perch (-1.5, -2.6) stays free.
          put('bear', R(1.55, 2.83, -3.5), yaw + 0.25); put('fox', R(-2.9, 2.88, -2.6), yaw + 0.5); put('fox', R(3.1, 2.88, -2.5), yaw - 0.7); put('owl', R(0.15, 2.83, -2.2), yaw + 0.1); put('owl', R(-3.5, 2.83, -3.7), yaw + 0.8); put('bear', R(-2.9, 2.83, -4.0), yaw + 0.35, { size: 0.72, tint: 0.7 });
          for (const [z, y, k] of [[-0.6, 2.5, 1], [1.2, 2.9, 1.1], [3.0, 2.4, 0.95]]) { put('stag', R(-hx + 0.01, y, z), yaw + W, { size: k }); if (z > 2) put('stag', R(hx - 0.01, 3.4, z - 0.4), yaw - W, { size: k }); } put('stag', R(0.9, 2.7, hz - 0.01), yaw + Math.PI, { size: 1.15 }); put('stag', R(2.6, 3.2, hz - 0.01), yaw + Math.PI); }
        else if (h.kind === 'parson') { put('cross', R(0.2, 1.75, hz - 0.005), yaw + Math.PI, { size: 0.40 }); put('cross', R(-1.3, 1.6, -hz + 0.005), yaw, { size: 0.26 }); }
        else if (h.kind === 'boathouse') { put('boat', R(-1.0, 2.42, -0.3), yaw + 0.05); }
        else if (h.kind === 'chapel') { put('cross', R(0, 4.0, hz - 0.10), yaw + Math.PI, { size: 1.15 }); turn('bell', R(0, hy * 2 + 0.2 + BELFRY.up, BELFRY.along), yaw, 0, 1); }
        else if (h.kind === 'wheelhouse') { for (let i = 0; i < 2; i++) put('rack', R(hx - 0.06, 1.35, -1.5 - i * 0.55), yaw - W); }
      }
      for (const t of w.interacts) {
        if (t.kind === 'switch' && t.key === 'bell') turn('rope', V(t.p[0], t.p[1] - 1.3 + 6.4, t.p[2]), t.yaw);
        if (t.kind === 'gate' && t.key === 'sluice') { const s = Math.sin(t.yaw), c = Math.cos(t.yaw); turn('wheel', V(...t.p), t.yaw); turn('rack', V(t.p[0] - s * 0.33, t.p[1] + 0.15, t.p[2] - c * 0.33), t.yaw); }
      }
      for (const l of w.landmarks) if (l.key === 'pump') { const p = V(...l.p), at = (x: number, y: number, z: number) => V(x, y, z).applyAxisAngle(V(0, 1, 0), l.yaw).add(p); put('pump', p, l.yaw); put('riser', p, l.yaw); turn('flywheel', at(1.34, 0.88, 0), l.yaw); turn('rod', at(-1.05, 1.36, -0.10), l.yaw, 0); turn('rod', at(-0.20, 1.36, -0.10), l.yaw, Math.PI); }
        else if (l.key === 'speaker' && w.map_id !== 'st_jude') { const y = l.p[1] - 4.2; put('pole', V(l.p[0], y, l.p[2]), l.yaw, { open: 1 }); put('speaker', V(...l.p), l.yaw, { open: 1 }); }
      const inHouse = (i: number) => P.houses.some(h => w.indoors.indexOf(h.room) === i);
      for (const l of P.lamps) { if (l.shape === 'lantern') hang('lantern', l.p.clone(), l.yaw, 0.3, 1.2); else if (l.shape === 'cage' || l.shape === 'candles') { put(l.shape, l.p, l.yaw, { open: l.room < 0 ? 1 : 0 }); if (l.shape === 'candles' && inHouse(l.room)) put('shelf', l.p, l.yaw + (w.indoors[l.room].half[2] > 7 ? Math.PI : 0)); } }
      for (const o of P.ways) if (o.kind === 'crypt' && o.key !== 'cellar') {
        const [hx, , hz] = o.room.half, end = o.key === 'ossuary_end', y = (p: THREE.Vector3) => p.setY(heightAt(w, p.x, p.z) + 0.015);
        for (let i = 0, n = Math.round(hz * 2.4); i < n; i++) { const e = r() < 0.5 ? -1 : 1, z = (r() * 2 - 1) * (hz - 0.4), p = y(inRoom(o.room, e * (hx - 0.14 - r() * 0.16), z)); if (r() < 0.62) put('skull', p, r() * 6, { roll: (r() - 0.5) * 1.2, pitch: (r() - 0.5) * 0.8, size: 0.95 + r() * 0.2, tint: 0.6 + r() * 0.4 }); else put('bones', p, r() * 6, { size: 0.7 + r() * 0.4, tint: 0.6 + r() * 0.4 }); }
        // The ones in the wall that still have a face: they look at whoever walks by.
        for (let z = -hz + 0.9; z < hz - 0.6; z += 0.55 + r() * 0.8) for (const e of [-1, 1]) if (r() < 0.55) { const p = inRoom(o.room, e * (hx - 0.03), z, o.floor + 0.345); if (heightAt(w, p.x, p.z) > o.floor + 0.25 || heightAt(w, p.x + (o.room.p[0] - p.x) * 0.1, p.z) > o.floor + 1) continue; if (!w.solids.some(s => s.half[0] === 0.15 && zoneOf(w, s.p[0], s.p[2])?.kind === 'crypt' && near(s, p) < 0.2)) continue; put('skull', p, o.room.yaw - e * Math.PI / 2 + (r() - 0.5) * 0.6, { tint: 0.7 + r() * 0.3 }); }
        if (end) for (const [x, z, a] of [[-2.9, -0.6, 0.05], [2.95, 0.4, -0.08], [0.1, 3.6, Math.PI / 2]]) put('coffin', y(inRoom(o.room, x, z)), o.room.yaw + a, { tint: 0.8 });
      }
      for (const s of w.solids) if (s.half[0] === 0.15 && s.half[2] > 1 && zoneOf(w, s.p[0], s.p[2])?.kind === 'trench' && !thingOf(s)) {
        const yaw = yawOf(s), side = inner(w, s), n = V(-side, 0, 0).applyAxisAngle(V(0, 1, 0), yaw), t = V(0, 0, 1).applyAxisAngle(V(0, 1, 0), yaw), top = s.p[1] + s.half[1]; let gap = 0; for (let a = -s.half[2] + 0.3; a < s.half[2] - 0.2; a += 0.52) { if (gap > 0) { gap--; continue; } if (r() < 0.12) { gap = 1 + Math.floor(r() * 4); continue; } const p = V(s.p[0], top - 0.03, s.p[2]).addScaledVector(t, a).addScaledVector(n, 0.05 + r() * 0.08); put('sandbag', p, yaw + Math.PI / 2 + (r() - 0.5) * 0.25, { open: 1, tint: 0.7 + r() * 0.45, roll: (r() - 0.5) * 0.15 }); }
      }
    }
    this.still.dispose(); this.moving.dispose(); const g = this.geo; this.still = this.batch('parish', still.length ? still : [{ g: mote() }], still.length ? g! : []); this.moving = this.batch('swinging', moving.length ? moving : [{ g: mote() }], moving.length ? g! : []); this.pose(0);
  }

  /** The rope was pulled. The first time the glass comes down. */
  ring(): void { this.bell.v += 3.4; this.bell.rung = 1; if (this.fall.value < 0 && this.panes.length) this.fall.value = 0; }
  /** 0 = dead, up to 1 = running. In between the pumps cough and the tunnel lamps stutter. Call it with the same value as often as you like. */
  pumps(k: number): void { this.powerWant = clamp(k, 0, 1); }
  /** 0 = shut, 1 = open: the wheel turns with it. */
  sluice(k: number): void { this.turnWant = clamp(k, 0, 1); }
  /** Lamps that burn by themselves go out with everything else. Candles do not care. */
  setBlackout(on: boolean): void { this.dark = on; }
  get glassFallen() { return this.fall.value >= 0; }

  update(dt: number, eye: THREE.Vector3, bodies: readonly Body[]): void {
    this.time += dt; const t = this.time; if (this.fall.value >= 0 && this.fall.value < 30) this.fall.value += dt; if (this.w && (isDam(this.w) || isHill(this.w))) return;
    this.power += clamp(this.powerWant - this.power, -dt * 0.5, dt * 0.5); this.turned += (this.turnWant - this.turned) * Math.min(1, dt * 5); this.spin += dt * this.power ** 1.5 * 8.5;
    const k = this.power, stutter = k > 0.9 ? 0.92 + 0.08 * Math.sin(t * 31) * Math.sin(t * 7.3) : k > 0.05 ? (Math.sin(t * 13) * Math.sin(t * 5.1 + 2) * Math.sin(t * 2.3) > 0.12 - k * 0.55 ? 0.35 + 0.55 * k : 0.04) : 0;
    kitLight.lamps.value.set((this.dark ? 0.03 : 1) * (0.88 + 0.08 * Math.sin(t * 6.1) + 0.04 * Math.sin(t * 17)), (this.dark ? 0 : 1) * stutter * smoothstep(k, 0, 0.15), 0.80 + 0.13 * Math.sin(t * 8.3) * Math.sin(t * 3.1 + 1) + 0.07 * Math.sin(t * 23));
    if (!this.swings.length && !this.turners.length) return; this.push(dt, eye, bodies); this.pose(dt);
  }
  private push(dt: number, eye: THREE.Vector3, bodies: readonly Body[]) {
    const h = Math.min(dt, 0.033); this.swings.push(dt, this.time, eye, bodies);
    const b = this.bell; b.v += (-7.5 * Math.sin(b.a) - 0.22 * b.v) * h; b.a += b.v * h; if (b.rung > 0) b.rung = Math.max(0, b.rung - dt / 14);
  }
  private pose(_dt: number) {
    const m = this.moving, ids = m.ids, set = (id: number) => m.mesh.setMatrixAt(ids[id], _m);
    this.swings.pose(m);
    _s.setScalar(1); for (const o of this.turners) {
      _r.setFromAxisAngle(_p.set(0, 1, 0), o.yaw); _p.copy(o.p); const shake = this.power * 0.004 * Math.sin(this.time * 47 + o.k);
      if (o.kind === 'flywheel') _q.setFromEuler(_e.set(this.spin, 0, 0)); else if (o.kind === 'bell') _q.setFromEuler(_e.set(0, 0, this.bell.a * 0.62)); else if (o.kind === 'wheel') _q.setFromEuler(_e.set(0, 0, -this.turned * 14)); else if (o.kind === 'rope') _q.setFromEuler(_e.set(Math.sin(this.bell.a * 0.8) * 0.035, 0, Math.sin(this.time * 1.3) * 0.004 + this.bell.v * 0.008)); else _q.identity();
      if (o.kind === 'rod') _p.y += 0.11 * Math.sin(this.spin + o.k) + shake; if (o.kind === 'rack') _p.y += 0.62 * this.turned; if (o.kind === 'rope') _p.y -= 0.22 * Math.max(0, -Math.sin(this.bell.a)); if (o.kind === 'flywheel') _p.y += shake;
      _m.compose(_p, _q.premultiply(_r), _s); set(o.id);
    }
  }

  /** All panes in one mesh; each falls as a piece, turning about its own middle. */
  private pane(list: readonly Pane[]): THREE.BufferGeometry {
    const n = Math.max(1, list.length), pos = new Float32Array(n * 18), col = new Float32Array(n * 18), mid = new Float32Array(n * 24), low = new Float32Array(n * 6), r = rng(5), g = new THREE.BufferGeometry();
    list.forEach((o, i) => { let x = 0, y = 0, z = 0; for (let k = 0; k < 6; k++) { x += o.tris[k * 3] / 6; y += o.tris[k * 3 + 1] / 6; z += o.tris[k * 3 + 2] / 6; } const seed = r(), floor = this.w ? heightAt(this.w, x, z) + 0.03 : 0; pos.set(o.tris, i * 18); for (let k = 0; k < 6; k++) { col.set(o.color, (i * 6 + k) * 3); mid.set([x, y, z, seed], (i * 6 + k) * 4); low[i * 6 + k] = floor; } });
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aMid', new THREE.BufferAttribute(mid, 4)); g.setAttribute('aFloor', new THREE.BufferAttribute(low, 1)); g.computeVertexNormals(); if (list.length) { g.computeBoundingSphere(); g.boundingSphere!.radius += 7; } return g;
  }
  dispose() { this.still.dispose(); this.moving.dispose(); this.glass.removeFromParent(); this.glass.geometry.dispose(); (this.glass.material as THREE.Material).dispose(); for (const g of this.geo ?? []) g.dispose(); }
}
/** Metres from a wall, in plan. */
function near(s: { p: readonly number[]; half: readonly number[]; q: readonly number[] }, p: THREE.Vector3) { const a = 2 * Math.atan2(s.q[1], s.q[3]), c = Math.cos(a), n = Math.sin(a), dx = p.x - s.p[0], dz = p.z - s.p[2]; return Math.max(Math.abs(dx * c - dz * n) - s.half[0], Math.abs(dx * n + dz * c) - s.half[2]); }

/** Coloured glass in lead. It shows the night behind it: hardly at all by moonlight, blazing in a flash. */
function glassMaterial(fall: { value: number }): THREE.Material {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.22, metalness: 0, vertexColors: true, side: THREE.DoubleSide }); m.name = 'glass';
  m.onBeforeCompile = s => {
    s.uniforms.uFall = fall; s.uniforms.uFlash = weather.flash;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aMid; attribute float aFloor; uniform float uFall; varying float vHung;').replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
      vHung = 1.0; float ft = uFall - 0.1 - aMid.w * 0.9; if ( uFall >= 0.0 && ft > 0.0 ) {
        // Down in free fall, over and over about its own level axis, and flat on the floor in the end.
        float k = min( ft / sqrt( max( aMid.y - aFloor, 0.1 ) / 4.9 ), 1.0 ), a = k * ( 1.5708 + 6.2832 * floor( 1.0 + 2.9 * fract( aMid.w * 7.3 ) ) ); vec3 d = position - aMid.xyz, T = vec3( normal.z, 0.0, - normal.x );
        transformed = vec3( aMid.x, mix( aMid.y, aFloor + 0.004 * aMid.w, k * k ), aMid.z ) + T * ( dot( d, T ) + ( fract( aMid.w * 13.7 ) - 0.5 ) * 0.9 * k ) + normal * k * ( 0.15 + 1.5 * fract( aMid.w * 29.1 ) ) + ( vec3( 0.0, cos( a ), 0.0 ) + normal * sin( a ) ) * d.y; vHung = 1.0 - k;
      }`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uFlash; varying float vHung;').replace('#include <color_fragment>', 'diffuseColor.rgb = vColor * 0.15;').replace('#include <lights_fragment_begin>', roofedLights('0.25'))
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vColor * vHung * ( 0.030 + 1.7 * uFlash );');
  };
  m.customProgramCacheKey = () => 'glass'; return m;
}
