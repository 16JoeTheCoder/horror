// What stands about in St. Jude in numbers: twenty tables and who is on them, beds, lamps, hooks, jars, curtains, bones. Nineteen
// instanced batches, each piece with the light that reaches it. The dead only move when the server says so (cues 2 and 3); whoever
// is `gone` leaves an empty table and a wet track.
import * as THREE from 'three';
import { CUE, type BreakableSnap, type WatchSnap } from '../../../../shared/protocol';
import { judeMaterial } from '../../textures/kit';
import type { Mold } from '../Mold';
import { outside, rng } from '../terrain';
import { DEEP, type Plan } from './plan';
import { at, strokes, V } from './make';
import type { Sight } from './Sight';
import { shine, Site } from './Site';
import * as shape from './shapes';

const HALF = Math.PI / 2, FLOOR = 0.03, NONE = new THREE.Matrix4().makeScale(0, 0, 0), WHITE = new THREE.Color(1, 1, 1);
/** Seconds: how long a body jerks, how long a zip runs, how long scraps fly, and how long a cue is believed before the next list. */
const JERK = 0.55, ZIP = 1.6, FLY = 1.1, TRUST = 1.0, SCRAPS = 26;
const _m = new THREE.Matrix4(), _r = new THREE.Matrix4(), _p = V(), _l = V(), _c = new THREE.Color();

/** One batch. Places are given out once, at build; afterwards only matrices change. What the eye can see lies in front, then the
 *  rest of the house, then the basement: each picture draws as many from the front as it needs. */
class Crowd {
  readonly mesh: THREE.InstancedMesh; n = 0; private pose: Float32Array; private tint: Float32Array; private lamp: Float32Array; private flood: Uint8Array; private spot: Int32Array; private slot: Int32Array; private dirty = true; private seen = 0; private house = 0; private shown = 0;
  constructor(readonly plan: Plan, readonly sight: Sight, name: string, mold: Mold, readonly max: number, sway = false) {
    this.pose = new Float32Array(max * 16); this.tint = new Float32Array(max * 3); this.lamp = new Float32Array(max * 3); this.flood = new Uint8Array(max * 4); this.spot = new Int32Array(max); this.slot = new Int32Array(max).fill(-1);
    const g = mold.finish((_p, _n, o) => { o.open = 0; }); g.setAttribute('aLampI', new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3)); g.setAttribute('aFloodI', new THREE.InstancedBufferAttribute(new Uint8Array(max * 4), 4, true));
    const o = this.mesh = new THREE.InstancedMesh(g, judeMaterial(sway), max); o.name = `jude_${name}`; o.receiveShadow = true; o.matrixAutoUpdate = false; o.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3);
    o.onBeforeRender = (_r, _s, eye) => { const p = eye.position; o.count = p.distanceToSquared(sight.eye) < 0.1 ? this.seen : p.y > -1 ? this.house : this.shown; };
  }
  /** `circuit` = the lamp it is a part of; otherwise it takes the light of the lamps round `up` metres over its origin. */
  put(m: THREE.Matrix4, o: { tint?: THREE.Color | number; up?: number; circuit?: number; hidden?: boolean } = {}): number {
    if (this.n >= this.max) return -1; const i = this.n++; _p.setFromMatrixPosition(m); this.spot[i] = this.sight.spot(_p); _p.y += o.up ?? 0.3; shine(this.plan, _p, null, this.plan.roomAt(_p.x, _p.y, _p.z, 0.3), _l); if (o.circuit !== undefined) { _l.x = Math.min(_l.x, 0.6); _l.y = o.circuit; } _l.toArray(this.lamp, i * 3);
    this.sight.floods(_p, null, this.flood, i * 4); m.toArray(this.pose, i * 16); (typeof o.tint === 'number' ? _c.setScalar(o.tint) : o.tint ?? WHITE).toArray(this.tint, i * 3); return i;
  }
  /** After the last `put`. The sphere is that of all who may ever show. */
  close() { const o = this.mesh; o.count = this.n; o.visible = this.n > 0; (o.instanceMatrix.array as Float32Array).set(this.pose); if (this.n) o.computeBoundingSphere(); this.sort(); }
  private none(i: number) { return this.pose[i * 16 + 15] === 0 || this.pose[i * 16] === 0 && this.pose[i * 16 + 1] === 0 && this.pose[i * 16 + 2] === 0; }
  set(i: number, m: THREE.Matrix4) { if (i < 0) return; const was = this.none(i); m.toArray(this.pose, i * 16); if (was !== this.none(i)) this.dirty = true; else if (this.slot[i] >= 0) { m.toArray(this.mesh.instanceMatrix.array as Float32Array, this.slot[i] * 16); this.mesh.instanceMatrix.needsUpdate = true; } }
  /** It lies somewhere else now. */
  move(i: number, p: THREE.Vector3) { this.spot[i] = this.sight.spot(p); this.dirty = true; }
  settle(news: boolean) { if (news || this.dirty) this.sort(); }
  private sort() {
    this.dirty = false; const o = this.mesh, g = o.geometry.attributes, to = [o.instanceMatrix, o.instanceColor!, g.aLampI, g.aFloodI] as THREE.InstancedBufferAttribute[], from = [this.pose, this.tint, this.lamp, this.flood]; let n = 0;
    for (let pass = 0; pass < 3; pass++) { for (let i = 0; i < this.n; i++) { if (this.none(i)) { this.slot[i] = -1; continue; } const s = this.spot[i], k = this.sight.sees(s) ? 0 : this.sight.spots[s].deep ? 2 : 1; if (k !== pass) continue; to.forEach((a, e) => { const w = a.itemSize; for (let c = 0; c < w; c++) a.array[n * w + c] = from[e][i * w + c]; }); this.slot[i] = n++; } if (pass === 0) this.seen = n; else if (pass === 1) this.house = n; } this.shown = n; for (const a of to) a.needsUpdate = true;
  }
  dispose() { this.mesh.geometry.dispose(); this.mesh.dispose(); }
}
interface Body { home: THREE.Matrix4; kind: Crowd; i: number; open: number; smear: number; smearAt: THREE.Matrix4; gone: boolean; zipped: boolean; jerk: number; zip: number; trust: number }

/** Everything that stands about in numbers: gurneys, bags and bodies, beds, jars, hooks, curtains. Instanced, at most 20 batches. */
export class Props {
  readonly root = new THREE.Group();
  /** Small things the CCTV pass leaves out. */
  readonly clutter: THREE.Object3D[] = [];
  gentle = false;
  private crowds: Crowd[] = []; private bodies: (Body | null)[] = []; private open!: Crowd; private smears!: Crowd; private litter!: Crowd;
  /** Scraps of a bag that burst. They are the last slots of the litter. */
  private scraps: { i: number; p: THREE.Vector3; v: THREE.Vector3; spin: number; t: number }[] = []; private nextScrap = 0;

  /** The telephone on the desk: what lies on it, and its lamp. Two plain meshes. */
  private phone: { set: THREE.Mesh; lamp: THREE.Mesh; home: THREE.Matrix4; moved: boolean } | null = null; private ring = false; private t = 0;

  private sight: Sight;
  constructor(readonly plan: Plan) {
    this.sight = new Site(plan).sight; this.root.name = 'jude_props'; this.root.matrixAutoUpdate = false; const r = rng(plan.w.seed ^ 0x9e11);
    this.tables(r); this.wards(r); this.lamps(); this.hanging(r); this.small(r); this.bones(r); this.telephone(); this.sight.forget(); for (const c of this.crowds) c.close();
  }
  private crowd(name: string, m: Mold, max: number, o: { sway?: boolean; clutter?: boolean } = {}) { const c = new Crowd(this.plan, this.sight, name, m, max, o.sway); this.crowds.push(c); this.root.add(c.mesh); if (o.clutter) this.clutter.push(c.mesh); return c; }

  private tables(r: () => number) {
    const P = this.plan, gurney = this.crowd('gurneys', shape.gurney(), 24), number = this.crowd('numbers', shape.stroke(), 320), bag = this.crowd('bags', shape.bag(false), 14), open = this.open = this.crowd('open_bags', shape.bag(true), 14), sheet = this.crowd('sheets', shape.shroud(), 12), corpse = this.crowd('corpses', shape.corpse(), 8), smears = this.smears = this.crowd('tracks', shape.smear(), 44), paint = new THREE.Color(1.5, 1.45, 1.2);
    for (let n = 1; n <= 20; n++) {
      const l = P.one(`body_${n}`); if (!l) { this.bodies.push(null); continue; } const [x, y, z] = l.p, foot = -1;
      gurney.put(at(x, 0, z, l.yaw), { tint: 0.75 + r() * 0.35, up: 0.9 });
      // Its number: large on the floor where the cameras read it, small on a plate at its foot.
      for (const [a, b, w, h] of strokes(String(n))) { const s = 0.52; number.put(at(x - a * s, FLOOR + 0.004, z + foot * 1.42 + b * s).multiply(_m.makeScale(w * s, 1, h * s)), { tint: paint, up: 0.4 }); const q = 0.13; number.put(at(x - a * q, 0.62 + b * q, z - 0.972, 0, -HALF).multiply(_r.makeScale(w * q, 1, h * q)), { tint: _c.setRGB(0.10, 0.02, 0.02).clone() }); }
      const what = [bag, sheet, bag, corpse, sheet, bag, bag, sheet, bag, corpse][n % 10], home = at(x, y, z, l.yaw, 0, 0), i = what.put(home, { tint: 0.8 + r() * 0.35, up: 0.4 }), side = x > 0 ? -1 : 1, lean = (r() - 0.5) * 0.9;
      const smearAt = at(x + side * 0.3, FLOOR + 0.005, z + (r() - 0.5) * 0.6, side * HALF + lean, 0, 0, 1.0 + r() * 0.35);
      this.bodies.push({ home, kind: what, i, open: what === bag ? open.put(home, { up: 0.4 }) : -1, smear: smears.put(smearAt), smearAt, gone: false, zipped: false, jerk: 0, zip: 0, trust: 0 });
    }
    for (const b of this.bodies) if (b) { if (b.open >= 0) open.set(b.open, NONE); smears.set(b.smear, NONE); }
    P.all('old_table').forEach((l, i) => { gurney.put(at(l.p[0], l.p[1], l.p[2], l.yaw), { tint: new THREE.Color(0.55, 0.36, 0.25), up: 0.9 }); if (i) sheet.put(at(l.p[0], l.p[1] + 0.84, l.p[2], l.yaw), { tint: new THREE.Color(0.55, 0.48, 0.38), up: 0.4 }); else open.put(at(l.p[0], l.p[1] + 0.84, l.p[2], Math.PI), { tint: 0.7, up: 0.4 }); });
    // Old tracks: from the cold room into the hall, to the furnace, through the ward, and into the dark below.
    for (const [x, z, yaw, s, y] of [[0.4, 44, 0.1, 1.5, 0], [0.8, 40.5, 0.5, 1.4, 0], [5.6, 38.7, HALF, 1.3, 0], [9.8, 38.3, HALF, 1.3, 0], [12.6, 37.6, HALF, 1.2, 0], [0.6, 20.5, 3.1, 1.2, 0], [-1.6, -44.4, 0.2, 1.3, 0], [26, 0.8, HALF, 1.4, 0], [44, -0.7, HALF, 1.2, 0], [65.2, 3, 0, 1.4, 0], [-24, 2.4, HALF, 1.4, 0], [-43, 1, HALF, 1.3, 0], [-48.6, 0.4, HALF, 1.1, 0], [-34, 51.5, Math.PI, 1.4, DEEP], [-36, 38, -HALF, 1.4, DEEP], [-46, 38, -HALF, 1.3, DEEP], [-50.4, 24, Math.PI, 1.4, DEEP], [-34, 27, Math.PI, 1.5, DEEP], [-2.4, 12.6, 0.8, 1.2, 0], [12.4, 1.2, HALF, 1.2, 0]] as const) smears.put(at(x, y + FLOOR + 0.0045, z, yaw, 0, 0, s), { tint: 0.55 + r() * 0.4 });
  }
  private wards(r: () => number) {
    const P = this.plan, bed = this.crowd('beds', shape.bed(), 16), chair = this.crowd('wheelchairs', shape.wheelchair(), 10), rust = () => new THREE.Color(0.78 + r() * 0.3, 0.74 + r() * 0.26, 0.68 + r() * 0.25);
    for (const l of P.all('bed')) bed.put(at(l.p[0], l.p[1], l.p[2], l.yaw), { tint: rust(), up: 0.7 });
    // Turned on its side: what was its width is now its height.
    P.all('bed_over').forEach((l, i) => bed.put(at(l.p[0], l.p[1] + 0.42, l.p[2], l.yaw + (i % 2 ? Math.PI : 0)).multiply(at(0.3, 0, 0, 0, 0, HALF, 0.84)), { tint: rust(), up: 0.7 }));
    // They stand where nobody walks: against walls and in corners. All but one look at the door.
    for (const [x, z, yaw, over] of [[8.3, -24, -HALF, 0], [-8.4, -28.4, HALF, 0], [-8.35, -44.9, 0.7, 0], [8.2, -44.8, -0.8, 0], [62.7, -8.4, 0.6, 0], [67.3, 8.3, 3.6, 0], [-16.2, -15.9, 0.8, 0], [15.9, 16, 3.9, 1], [-7.3, 45, 2.4, 1]] as const) chair.put(over ? at(x, 0.31, z, yaw).multiply(at(0, 0, -0.35, 0, 0, HALF)) : at(x, 0.02, z, yaw), { tint: 0.8 + r() * 0.3, up: 0.7 });
  }
  private lamps() {
    const P = this.plan, tube = this.crowd('tubes', shape.tube(), 60), bulb = this.crowd('bulbs', shape.bulb(), 24, { sway: true }), dish = this.crowd('dishes', shape.dish(), 12, { sway: true });
    for (const l of P.lamps) { const o = P.rooms[l.room]; if (l.kind === 'tube') tube.put(at(l.p.x, l.p.y, l.p.z, !o ? HALF : o.style === 'hub' ? l.circuit ? Math.atan2(l.p.x, l.p.z) + HALF : 0 : o.r.half[0] > o.r.half[2] ? HALF : 0), { circuit: l.circuit, up: -0.4 }); else if (l.kind === 'bulb') bulb.put(at(l.p.x, o ? o.top : l.p.y + 0.4, l.p.z), { circuit: l.circuit, up: -0.6 }); }
    for (const z of [22, 27, 32, 37]) for (const x of [-4.5, 4.5]) { let best = 0, d = Infinity; for (const l of P.wings[0]) { const e = Math.hypot(l.p.x - x, l.p.z - z); if (e < d) { d = e; best = l.circuit; } } dish.put(at(x, 4.4, z, x + z), { circuit: best, up: -1.5 }); }
  }
  private hanging(r: () => number) {
    const P = this.plan, hook = this.crowd('hooks', shape.hook(), 48, { sway: true, clutter: true }), strip = this.crowd('strips', shape.strip(), 84, { sway: true });
    for (const x of [-5, -1.6, 1.8, 5.2]) for (let z = 47; z < 57.6; z += 1.25 + r() * 0.9) hook.put(at(x, 3.66, z, r() * 6).multiply(_m.makeScale(1, 0.75 + r() * 0.35, 1)), { tint: 0.7 + r() * 0.5, up: -1 });
    for (let i = 0; i < 12; i++) hook.put(at(-37 + (i % 4) * 1.9, DEEP + 2.98, 41.5 + Math.floor(i / 4) * 4.4 + r(), r() * 6).multiply(_m.makeScale(1, 0.42 + r() * 0.08, 1)), { tint: new THREE.Color(0.6, 0.42, 0.3), up: -0.6 });
    const row = (x: number, y: number, z: number, yaw: number, half: number, long: number, dirty: number) => { for (let a = -half + 0.13; a < half; a += 0.245) { if (r() < 0.07) continue; const k = 0.75 + r() * 0.35; strip.put(at(x, y, z, yaw).multiply(at(a, 0, (r() - 0.5) * 0.05, (r() - 0.5) * 0.25)).multiply(_m.makeScale(1, long / 2.4 * (0.94 + r() * 0.08), 1)), { tint: new THREE.Color(k, k * (1 - 0.12 * dirty), k * (1 - 0.3 * dirty)), up: -1.2 }); } };
    for (const l of P.all('strips')) row(l.p[0], DEEP + 2.9, l.p[2], l.yaw, Math.abs(l.p[0] + 34) < 0.5 ? 2.55 : 1.55, 2.8, 1); row(0, 2.58, 45.75, 0, 1.45, 2.45, 0.35); row(9.25, 2.08, -54.5, HALF, 0.5, 1.95, 1);
  }
  private small(r: () => number) {
    const P = this.plan, jar = this.crowd('jars', shape.jar(), 72, { clutter: true }), pail = this.crowd('pails', shape.pail(), 26, { clutter: true }), litter = this.litter = this.crowd('litter', shape.scrap(), 100 + SCRAPS, { clutter: true });
    for (const l of P.all('cabinet')) for (const h of [0.592, 1.072, 1.552]) for (let i = 0; i < 10; i++) { if (r() < 0.12) continue; const s = 0.8 + r() * 0.45, t = [[0.75, 0.62, 0.30], [0.50, 0.62, 0.42], [0.72, 0.42, 0.30], [0.62, 0.62, 0.50]][Math.floor(r() * 4)]; jar.put(at(l.p[0], h, l.p[2], l.yaw).multiply(at(-0.95 + i * 0.21 + r() * 0.04, 0, -0.08 + r() * 0.16, r() * 6, 0, 0, s)), { tint: new THREE.Color(t[0], t[1], t[2]) }); }
    // A pail under every second table, for what comes through it.
    for (let n = 1; n <= 20; n++) { const l = P.one(`body_${n}`); if (l && n % 3) pail.put(at(l.p[0] + (r() - 0.5) * 0.2, 0.025, l.p[2] + (n % 2 ? 0.55 : -0.5), r() * 6, 0, 0, 0.8), { tint: 0.7 + r() * 0.4, up: 0.2 }); }
    for (const [x, z] of [[-8.5, -33], [8.6, -29], [-17, -6.9], [-44.8, -7.4], [66.9, -4.4], [12, 33.4]] as const) pail.put(at(x, 0.025, z, r() * 6), { tint: 0.8 });
    // Files, forms, tiles that came off the walls.
    const rooms = P.rooms.map((o, i) => ({ o, i })).filter(({ o }) => o.style !== 'bath' && o.style !== 'padded' && o.style !== 'fire'), area = rooms.reduce((s, { o }) => s + Math.sqrt(o.r.half[0] * o.r.half[2]), 0);
    for (let k = 0; k < 100; k++) { let pick = r() * area, e = rooms[0]; for (const q of rooms) { pick -= Math.sqrt(q.o.r.half[0] * q.o.r.half[2]); if (pick <= 0) { e = q; break; } } const { r: b, style } = e.o, s = Math.sin(b.yaw), c = Math.cos(b.yaw), long = b.half[0] > b.half[2], u = (r() * 2 - 1) * (b.half[0] - 0.3) * (long || r() < 0.4 ? 1 : 0.95), v = (r() * 2 - 1) * (b.half[2] - 0.3), x = b.p[0] + u * c + v * s, z = b.p[2] - u * s + v * c, y = P.ground(x, z); if (Math.hypot(x, z) < 10.5 && e.o.style === 'hub' || Math.abs(P.ground(x + 0.3, z) - y) > 0.03) { litter.put(NONE); continue; }
      const old = style === 'deep' || style === 'bones'; litter.put(at(x, y + FLOOR + 0.006 + k * 0.00003, z, r() * 6, 0, 0, 0.8 + r() * 0.5), { tint: old ? new THREE.Color(0.42, 0.34, 0.24) : r() < 0.15 ? new THREE.Color(0.7, 0.16, 0.12) : 0.6 + r() * 0.5 }); }
    for (let i = 0; i < SCRAPS; i++) { const l = P.one('body_6'); this.scraps.push({ i: litter.put(l ? at(l.p[0], 0.5, l.p[2]) : NONE, { tint: 0.10 }), p: V(), v: V(), spin: 0, t: 0 }); litter.set(this.scraps[i].i, NONE); }
  }
  private bones(r: () => number) {
    const P = this.plan, bone = this.crowd('bones', shape.bone(), 130, { clutter: true }), skull = this.crowd('skulls', shape.skull(), 52, { clutter: true }), tone = () => { const k = 0.6 + r() * 0.45; return new THREE.Color(k, k * 0.94, k * 0.82); };
    // Heaped along the feet of the walls of the ossuary and round the altar, never where somebody walks.
    for (const [i, o] of P.rooms.entries()) { if (o.wing !== 4 || !i) continue; const b = o.r, n = Math.round(b.half[2] * (o.style === 'bones' || i === 3 ? 3.4 : 1.3)); for (let k = 0; k < n; k++) { const e = r() < 0.5 ? -1 : 1, d = b.half[0] - 0.10 - r() * 0.24, a = (r() * 2 - 1) * (b.half[2] - 0.6), s = Math.sin(b.yaw), c = Math.cos(b.yaw), x = b.p[0] + e * d * c + a * s, z = b.p[2] - e * d * s + a * c, y = P.ground(x, z) + FLOOR; if (P.rooms.some((q, j) => j !== i && q.wing === 4 && outside(q.r, x, z) < 0)) continue; if (r() < 0.27) skull.put(at(x, y, z, r() * 6, (r() - 0.5) * 0.7, (r() - 0.5) * 1.1, 0.9 + r() * 0.2), { tint: tone(), up: 0.5 }); else bone.put(at(x, y + 0.02 + r() * 0.06, z, r() * 6, (r() - 0.5) * 0.5, r() * 6, 0.8 + r() * 0.4), { tint: tone(), up: 0.5 }); } }
    const altar = P.one('altar'); if (altar) { for (const [x, z, yaw] of [[-0.85, 0.1, 0.4], [0.86, -0.1, -0.5], [0.66, 0.25, -0.1]] as const) skull.put(at(altar.p[0] + x, DEEP + 1.0, altar.p[2] + z, yaw), { tint: tone(), up: 0.4 }); for (let i = 0; i < 22; i++) { const a = r() * Math.PI, d = 0.9 + r() * 0.5; const x = altar.p[0] + Math.cos(a) * d * 1.5, z = altar.p[2] + 0.35 + Math.sin(a) * d * 0.5; (i % 4 ? bone : skull).put(at(x, P.ground(x, z) + FLOOR + 0.02, z, r() * 6, 0, r() * 6), { tint: tone(), up: 0.4 }); } }
  }

  private telephone() {
    const l = this.plan.one('phone'); if (!l) return; const home = at(l.p[0], l.p[1], l.p[2], l.yaw).multiply(at(0, 0.118, -0.018)), light = shine(this.plan, _p.fromArray(l.p).setY(l.p[1] + 0.3), null, this.plan.roomAt(l.p[0], l.p[1] + 0.3, l.p[2], 0.1), V()); light.y = 0;
    const make = (name: string, m: Mold, pose: THREE.Matrix4) => { const o = new THREE.Mesh(m.finish((_p, _n, q) => { q.open = 0; q.lamp.copy(light); }), judeMaterial()); o.name = name; o.matrixAutoUpdate = false; o.matrix.copy(pose); this.root.add(o); return o; };
    this.phone = { set: make('jude_handset', shape.handset(), home), lamp: make('jude_pilot', shape.pilot(), at(l.p[0], l.p[1], l.p[2], l.yaw).multiply(at(0.075, 0.018, 0.083, 0, 0.3))), home, moved: false }; this.phone.lamp.visible = false;
  }
  /** Two strokes of the bell, a breath, two strokes. The cradle feels every one. Gentle: it lies still and a lamp glows. */
  private tremble() {
    const o = this.phone; if (!o) return; o.lamp.visible = this.ring && this.gentle; const beat = this.t % 3, on = this.ring && !this.gentle && (beat < 0.45 || beat > 0.65 && beat < 1.1); if (!on && !o.moved) return; o.moved = on;
    o.set.matrix.copy(o.home); if (on) o.set.matrix.multiply(_r.makeRotationFromEuler(new THREE.Euler(0, Math.sin(this.t * 97) * 0.025, Math.sin(this.t * 83) * 0.035)).setPosition(0, 0.0025 * Math.abs(Math.sin(this.t * 90)), 0)); o.set.matrixWorldNeedsUpdate = true;
  }

  // ---------- the dead ----------
  cue(id: number, b: Uint8Array): void {
    const o = this.bodies[b[0] - 1]; if (!o) return;
    if (id === CUE.twitch) { if (b[1] === 2) { this.take(o, true); o.trust = TRUST; } else if (o.gone) return; else if (b[1] === 1 && o.open >= 0 && !o.zipped) o.zip = ZIP; else o.jerk = this.gentle ? JERK * 3 : JERK; }
    else if (id === CUE.riser) { this.take(o, true); o.trust = TRUST; this.burst(o); }
  }
  sync(s: WatchSnap, _broken: readonly BreakableSnap[]): void { this.ring = s.ring; this.bodies.forEach((o, i) => { if (!o || o.trust > 0) return; const gone = (s.gone >> i & 1) === 1; if (gone !== o.gone) this.take(o, gone); }); }
  private take(o: Body, gone: boolean) { o.gone = gone; if (!gone) o.zipped = false; o.jerk = o.zip = 0; this.lay(o); this.smears.set(o.smear, gone ? o.smearAt : NONE); }
  /** Puts it on its table, moved by `extra`. An opened bag is a thing of its own. */
  private lay(o: Body, extra?: THREE.Matrix4) { const m = o.gone ? NONE : extra ? _m.multiplyMatrices(o.home, extra) : o.home; o.kind.set(o.i, o.zipped ? NONE : m); if (o.open >= 0) this.open.set(o.open, o.zipped ? m : NONE); }
  private burst(o: Body) {
    for (let k = 0; k < 13; k++) { const s = this.scraps[this.nextScrap++ % SCRAPS], a = k * 2.4, e = 0.5 + (k * 0.37 % 1); s.p.setFromMatrixPosition(o.home).add(V(Math.cos(a) * 0.2, 0.15, Math.sin(a) * 0.6)); s.v.set(Math.cos(a) * e * 2.2, 1.6 + e * 2.4, Math.sin(a) * e * 2.2); s.spin = a; s.t = FLY; this.litter.move(s.i, s.p);
      if (this.gentle) { s.p.add(V(Math.cos(a) * 0.9 * e, 0, Math.sin(a) * 0.9 * e)); s.p.y = FLOOR + 0.01; s.t = 0; this.litter.set(s.i, at(s.p.x, s.p.y, s.p.z, a, 0, 0, 0.9)); } }
  }
  update(dt: number, camera: THREE.Vector3): void {
    this.t += dt; this.tremble();
    for (const o of this.bodies) {
      if (!o) continue; if (o.trust > 0) o.trust -= dt; if (o.jerk <= 0 && o.zip <= 0) continue;
      if (o.zip > 0) { o.zip -= dt; const k = 1 - Math.max(0, o.zip) / ZIP; if (!o.zipped && k > 0.55) o.zipped = true; const e = Math.sin(k * Math.PI) * (this.gentle ? 0.05 : 0.12); this.lay(o, o.zip > 0 ? _r.makeScale(1, 1 + e, 1) : undefined); continue; }
      // It draws in once and lets go. Seen from the corner of an eye it was nothing.
      o.jerk -= dt; if (o.jerk <= 0) { o.jerk = 0; this.lay(o); continue; } const long = this.gentle ? JERK * 3 : JERK, k = 1 - o.jerk / long, e = this.gentle ? Math.sin(k * Math.PI) * 0.35 : Math.exp(-k * 4) * Math.abs(Math.sin(k * 21)); this.lay(o, _r.makeRotationFromEuler(new THREE.Euler(-0.035 * e, 0.05 * e, 0.06 * e)).setPosition(0, 0.03 * e, 0));
    }
    for (const s of this.scraps) { if (s.t <= 0) continue; s.t -= dt; s.v.y -= 9.8 * dt; s.p.addScaledVector(s.v, dt); s.v.multiplyScalar(1 - 1.6 * dt); const low = this.plan.ground(s.p.x, s.p.z) + FLOOR + 0.01, down = s.p.y <= low || s.t <= 0; if (down) { s.p.y = low; s.t = 0; } this.litter.set(s.i, down ? at(s.p.x, low, s.p.z, s.spin, 0, 0, 0.9) : at(s.p.x, s.p.y, s.p.z, s.spin + s.t * 7, s.t * 9, s.t * 5, 0.9)); }
    const news = this.sight.update(dt, camera); for (const c of this.crowds) c.settle(news);
  }
  dispose(): void { this.root.removeFromParent(); for (const c of this.crowds) c.dispose(); if (this.phone) for (const o of [this.phone.set, this.phone.lamp]) o.geometry.dispose(); this.phone = null; this.crowds.length = this.clutter.length = this.bodies.length = this.scraps.length = 0; }
}
