// Houses and what you can use inside them. Every box in `solids` becomes a timber wall or roof whose faces are the
// collider's faces; trim, shelves and posts are thin extras. One draw call for all timber, one for all things.
// Shadows are cast by Forest.ts, together with the rocks.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BreakableInit, IndoorInit, InteractInit, SolidInit } from '../../../shared/protocol';
import { roofedLights, triMaterial } from '../textures/triplanar';
import { thingOf } from './Kit';
import { dressed } from './Places';
import { bigOf, heightAt, isDam, outside, rng, type WorldShape } from './terrain';

const _m = new THREE.Matrix4(), _n = new THREE.Matrix4(), _p = new THREE.Vector3(), _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler();
const UP = new THREE.Vector3(0, 1, 0), WALL = 0.24;
type RGB = readonly [number, number, number];

/** Weathered boards per house: outside, inside, trim. Inside is brighter because a roof takes most of the light. */
const PAINT: readonly (readonly [RGB, RGB, RGB])[] = [[[0.62, 0.50, 0.42], [0.92, 0.80, 0.68], [0.30, 0.25, 0.22]], [[0.52, 0.56, 0.54], [0.74, 0.76, 0.74], [0.26, 0.27, 0.27]]];
const FRAME: RGB = [0.98, 0.92, 0.82], ROOF: RGB = [0.30, 0.31, 0.34], SHELF: RGB = [0.95, 0.80, 0.62];

/** Where a thing hangs or stands: distance to the wall behind it, the direction away from that wall, and what is under it. */
interface Hold { wall: number; face: number; floor: number }

const inside = (r: IndoorInit, p: THREE.Vector3, slack: number) => outside(r, p.x, p.z) < slack && Math.abs(p.y - r.p[1]) < r.half[1] + 0.08;
const clamp01 = (v: number) => v < 0 ? 0 : v > 1 ? 1 : v;

export class Landmarks {
  private timber: THREE.Mesh; private things: THREE.Mesh; private time = { value: 0 };
  /** Vertex ranges that only show before (`used` false) or after (`used` true) somebody used the thing. */
  private swaps: { id: number; used: boolean; from: number; to: number; shown: boolean; shape: Float32Array }[] = [];

  constructor(scene: THREE.Object3D) {
    // Both meshes exist from load with a point-sized triangle, so their shaders compile with everything else.
    const mesh = (name: string, g: THREE.BufferGeometry, m: THREE.Material) => { const o = new THREE.Mesh(g, m); o.name = name; o.receiveShadow = true; o.matrixAutoUpdate = false; scene.add(o); return o; };
    this.timber = mesh('houses', speck({ color: 4, aGrain: 1 }), triMaterial('timber', { vertexColors: true, cover: true }));
    this.things = mesh('things', speck({ aTint: 4, aSpot: 3 }), thingMaterial(this.time));
  }

  build(w: WorldShape): void {
    const boards: THREE.BufferGeometry[] = [], kit = new Kit(), r = rng(w.solids.length * 97 + 5);
    if (!dressed(w)) this.houses(w, boards, r); this.swaps = [];
    for (const t of w.interacts) this.thing(w, t, boards, kit);
    set(this.timber, boards); set(this.things, kit.parts);
    const pos = this.things.geometry.attributes.position.array as Float32Array;
    this.swaps = kit.swaps.map(s => ({ ...s, shown: true, shape: pos.slice(s.from * 3, s.to * 3) })); this.sync([]);
  }

  /** Every new `used` list, or every frame: it only writes when something changed. */
  sync(used: readonly number[]): void {
    let changed = false; const at = this.things.geometry.attributes.position as THREE.BufferAttribute;
    for (const s of this.swaps) {
      const show = used.includes(s.id) === s.used; if (show === s.shown) continue; s.shown = show; changed = true;
      // All corners in one point: nothing to draw, and no second mesh for the sake of one fuse.
      if (show) (at.array as Float32Array).set(s.shape, s.from * 3); else (at.array as Float32Array).fill(0, s.from * 3, s.to * 3);
    }
    if (changed) at.needsUpdate = true;
  }

  update(dt: number): void { this.time.value = (this.time.value + dt) % 1000; }

  // ---------- timber ----------
  private houses(w: WorldShape, out: THREE.BufferGeometry[], r: () => number) {
    const fire = w.landmarks.find(l => l.key === 'campfire');
    const home = (x: number, z: number) => { let best = -1, d = 1.2; w.indoors.forEach((h, i) => { const o = outside(h, x, z); if (o < d) { d = o; best = i; } }); return best; };
    for (const s of w.solids) {
      if (bigOf(s) || thingOf(s) === 'locker') continue; // a wreck or a stone, drawn by Endless.ts; a cabinet, drawn by entities/Locker.ts
      if (s.shape !== 'box') {
        if (fire && Math.hypot(s.p[0] - fire.p[0], s.p[2] - fire.p[2]) < 0.1) continue; // the fire ring, drawn by Forest.ts
        out.push(paint(new THREE.CylinderGeometry(s.half[0], s.half[0], s.half[1] * 2, 14, 1).applyMatrix4(pose(s)), w, PAINT[0][0], PAINT[0][1])); continue;
      }
      const h = home(s.p[0], s.p[2]), [wall, room, trim] = PAINT[Math.max(0, h) % PAINT.length], roof = s.half[1] < 0.2 && Math.min(s.half[0], s.half[2]) > 0.6, tone = 0.92 + r() * 0.16, cut = (v: number) => Math.max(1, Math.ceil(v * 2 / 0.4));
      const [x, y, z] = s.half, dim = (c: RGB): RGB => [c[0] * tone, c[1] * tone, c[2] * tone];
      out.push(paint(new THREE.BoxGeometry(x * 2, y * 2, z * 2, cut(x), cut(y), cut(z)).applyMatrix4(pose(s)), w, roof ? ROOF : dim(wall), dim(room)));
      const add = (px: number, py: number, pz: number, hx: number, hy: number, hz: number, c: RGB) => out.push(paint(new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2).translate(px, py, pz).applyMatrix4(pose(s)), w, c, c, grainOf(hx, hy, hz, yawOf(s), out.length)));
      if (roof) {
        for (const e of [-1, 1]) { add(0, -0.01, e * (z + 0.012), x + 0.024, y + 0.03, 0.012, trim); add(e * (x + 0.012), -0.01, 0, 0.012, y + 0.03, z, trim); }
        // Beams across the short way, above every head.
        const wide = x > z, len = (wide ? z : x) - 0.4, run = (wide ? x : z) - 0.4, n = Math.max(1, Math.round(run * 2 / 1.1));
        for (let i = 0; i < n; i++) { const at = ((i + 0.5) / n * 2 - 1) * run; add(wide ? at : 0, -y - 0.055, wide ? 0 : at, wide ? 0.045 : len, 0.055, wide ? len : 0.045, trim); }
      } else if (h >= 0 && Math.min(x, z) < 0.2 && y > 0.3 && s.p[1] - y < heightAt(w, s.p[0], s.p[2]) + 0.05) {
        // A kick board on both sides, ending where a doorway begins.
        const along = x > z; for (const e of [-1, 1]) add(along ? 0 : e * (x + 0.01), 0.11 - y, along ? e * (z + 0.01) : 0, along ? x : 0.01, 0.11, along ? 0.01 : z, trim);
      }
    }
    w.indoors.forEach((h, i) => {
      const trim = PAINT[i % PAINT.length][2], y = h.half[1];
      for (const a of [-1, 1]) for (const b of [-1, 1]) out.push(paint(new THREE.BoxGeometry(0.18, y * 2 - 0.005, 0.18).translate(a * (h.half[0] + WALL - 0.06), 0, b * (h.half[2] + WALL - 0.06)).applyMatrix4(turn(h.p, h.yaw)), w, trim, trim, out.length * 0.618 % 0.9));
    });
    for (const b of w.breakables) if ((b.kind === 'door' || b.kind === 'window') && home(b.p[0], b.p[2]) >= 0) this.casing(w, b, out);
  }

  /** Pale boards around an opening, on both faces of the wall. The opening itself stays as wide as the collider says. */
  private casing(w: WorldShape, b: BreakableInit, out: THREE.BufferGeometry[]) {
    const [x, y] = b.half, sill = b.kind === 'window', W = 0.055, T = 0.016;
    const add = (px: number, py: number, pz: number, hx: number, hy: number, hz: number) => out.push(paint(new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2).translate(px, py, pz).applyMatrix4(turn(b.p, b.yaw)), w, FRAME, FRAME, grainOf(hx, hy, hz, b.yaw, out.length)));
    for (const e of [-1, 1]) {
      const z = e * (WALL / 2 + T);
      for (const a of [-1, 1]) add(a * (x + W), y, z, W, y, T);
      add(0, y * 2 + W, z, x + W * 2 + 0.03, W, T * 1.4); if (sill) add(0, -0.03, e * (WALL / 2 + 0.035), x + W * 2 + 0.03, 0.03, 0.035);
    }
  }

  // ---------- things ----------
  /** The nearest wall face behind a point, unless something breakable is in between, and the ground or solid below it. */
  private hold(w: WorldShape, t: InteractInit): Hold {
    let wall = Infinity, face = t.yaw, floor = heightAt(w, t.p[0], t.p[2]);
    for (const s of w.solids) if (s.shape === 'box') {
      _v.fromArray(t.p).applyMatrix4(_n.copy(pose(s)).invert()); const [x, y, z] = s.half;
      if (Math.abs(_v.x) <= x && Math.abs(_v.z) <= z && _v.y >= y - 0.02) floor = Math.max(floor, s.p[1] + y);
      if (Math.abs(_v.y) > y || y < 0.3) continue;
      const dx = Math.abs(_v.x) - x, dz = Math.abs(_v.z) - z, d = Math.max(dx, dz); if (Math.min(dx, dz) > 0 || d < -0.05 || d >= wall) continue;
      wall = d; _v.set(dx > dz ? Math.sign(_v.x) : 0, 0, dx > dz ? 0 : Math.sign(_v.z)).applyQuaternion(_q.fromArray(s.q).normalize()); face = Math.atan2(_v.x, _v.z);
    }
    if (wall > 0.95) return { wall: Infinity, face: t.yaw, floor };
    for (const b of w.breakables) for (let k = 0; k <= 8; k++) {
      const d = wall * k / 8, x = t.p[0] - Math.sin(face) * d - b.p[0], z = t.p[2] - Math.cos(face) * d - b.p[2], s = Math.sin(b.yaw), c = Math.cos(b.yaw);
      if (Math.abs(x * c - z * s) < b.half[0] && Math.abs(x * s + z * c) < b.half[2] && t.p[1] > b.p[1] && t.p[1] < b.p[1] + b.half[1] * 2) return { wall: Infinity, face, floor };
    }
    return { wall, face, floor };
  }

  private thing(w: WorldShape, t: InteractInit, boards: THREE.BufferGeometry[], kit: Kit) {
    if (t.kind === 'campfire' || t.kind === 'locker' || t.kind === 'crank' || t.kind === 'console' || t.kind === 'pole' || t.kind === 'duck' || t.kind === 'cushion' || t.kind === 'fish' || t.kind === 'red_button' || t.kind === 'bed' || t.kind === 'lift_button' || t.kind === 'mg' || t.kind === 'med' || t.kind === 'ammo_crate' || t.kind === 'flood_switch' || t.kind === 'claymore_switch' || t.key === 'phone' || (dressed(w) && !isDam(w) && ((t.kind === 'switch' && t.key === 'bell') || t.kind === 'gate'))) return; // a rope and a wheel: Oakhaven.ts; lockers: entities/Locker.ts
    const h = this.hold(w, t), up = t.p[1] - h.floor, open = w.indoors.some(r => inside(r, _p.fromArray(t.p), 0.05)) ? 0 : 1;
    const wood = (g: THREE.BufferGeometry, along = 0) => boards.push(paint(g, w, SHELF, SHELF, along)), side = (yaw: number) => Math.abs(Math.sin(yaw)) > 0.7 ? 2.3 : 1.3, at = (yaw: number) => _m.compose(_p.fromArray(t.p), _q.setFromAxisAngle(UP, yaw), _s.setScalar(1));
    kit.begin(t.id, open);
    const upright = t.kind === 'switch' || t.kind === 'fuse_slot' || t.kind === 'gate';
    if (upright || (t.kind === 'note' && h.wall < 0.15)) {
      SHAPES[t.kind](kit, true); const back = t.kind === 'note' ? h.wall - 0.004 : h.wall;
      if (t.kind === 'note') kit.shift(0, 0, -back);
      else if (h.wall < Infinity) for (const y of [-0.09, 0.09]) kit.box(0.045, 0.045, h.wall, 0, y, -h.wall / 2 - 0.02, STEEL);
      else { kit.box(0.06, up + 0.1, 0.06, 0, 0.05 - up / 2, -0.055, STEEL); kit.box(0.30, 0.02, 0.24, 0, 0.01 - up, -0.055, STEEL); kit.box(0.035, up - 0.05, 0.035, 0.07, -up / 2, -0.055, RUBBER); }
      kit.end(at(h.face)); return;
    }
    SHAPES[t.kind](kit, false); kit.end(at(t.yaw));
    if (up < 0.12) return; // it lies on the ground, or on a solid somebody put there
    // Something to stand on. A shelf from the wall is thin enough to read as furniture you lean over, not as a wall.
    const deep = h.wall + 0.17, wide = t.kind === 'radio' ? 0.36 : 0.27;
    if (h.wall < Infinity) {
      wood(new THREE.BoxGeometry(wide * 2, 0.03, deep).translate(0, -0.016, deep / 2 - h.wall).applyMatrix4(at(h.face)), side(h.face));
      for (const e of [-1, 1]) {
        wood(new THREE.BoxGeometry(0.035, 0.30, 0.03).translate(e * (wide - 0.06), -0.18, 0.015 - h.wall).applyMatrix4(at(h.face)));
        const run = deep * 0.72, len = Math.hypot(run, 0.27); wood(new THREE.BoxGeometry(0.03, 0.03, len).rotateX(Math.atan2(-0.27, run)).translate(e * (wide - 0.06), -0.175, run / 2 - h.wall + 0.01).applyMatrix4(at(h.face)));
      }
    } else {
      wood(new THREE.CylinderGeometry(0.21, 0.21, 0.03, 12).translate(0, -0.016, 0).applyMatrix4(at(t.yaw)));
      for (let i = 0; i < 3; i++) wood(new THREE.CylinderGeometry(0.016, 0.016, up, 6).applyMatrix4(_n.makeRotationFromEuler(_e.set(0.13, 0, 0))).translate(0, -up / 2 - 0.02, -0.13).rotateY(i * 2.094).applyMatrix4(at(t.yaw)));
    }
  }
}

const pose = (s: SolidInit) => _m.compose(_p.fromArray(s.p), _q.fromArray(s.q).normalize(), _s.setScalar(1));
const turn = (p: readonly number[], yaw: number) => _m.compose(_p.set(p[0], p[1], p[2]), _q.setFromAxisAngle(UP, yaw), _s.setScalar(1));
/** One point-sized triangle with every attribute the material reads. */
function speck(extra: Record<string, number>) { const g = new THREE.BufferGeometry(); for (const [n, k] of Object.entries({ position: 3, normal: 3, ...extra })) g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(3 * k), k)); return g; }
/** Swaps in new geometry and frees the old one. An empty mesh is hidden, which costs no draw call; its material stays compiled. */
function set(m: THREE.Mesh, parts: THREE.BufferGeometry[]) { m.visible = parts.length > 0; if (!parts.length) return; m.geometry.dispose(); m.geometry = mergeGeometries(parts)!; for (const p of parts) p.dispose(); }

/** Which way a turned box runs, plus a fraction that gives every board its own piece of the texture. */
function grainOf(hx: number, hy: number, hz: number, yaw: number, piece: number) { const across = Math.abs(Math.sin(yaw)) > 0.7, x = across ? hz : hx, z = across ? hx : hz; return (hy >= x && hy >= z ? 0 : x >= z ? 1 : 2) + 0.05 + (piece * 0.618) % 0.9; }
const yawOf = (s: SolidInit) => 2 * Math.atan2(s.q[1], s.q[3]);

/** Colour per corner: damp at the foot, darker in the corners of a room. Alpha is the sky: 0 under a roof (see triplanar.ts). */
function paint(src: THREE.BufferGeometry, w: WorldShape, out: RGB, room: RGB, grain = 0): THREE.BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src; if (g !== src) src.dispose(); g.deleteAttribute('uv');
  const p = g.attributes.position, n = g.attributes.normal, col = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    _v.fromBufferAttribute(p, i).addScaledVector(_s.fromBufferAttribute(n, i), 0.06); const h = w.indoors.find(r => inside(r, _v, 0.27)), y = p.getY(i);
    let k: number; if (h) {
      const s = Math.sin(h.yaw), c = Math.cos(h.yaw), dx = p.getX(i) - h.p[0], dz = p.getZ(i) - h.p[2], corner = Math.max(h.half[0] - Math.abs(dx * c - dz * s), h.half[2] - Math.abs(dx * s + dz * c));
      k = 0.55 + 0.45 * Math.min(clamp01(corner / 0.7), clamp01((h.half[1] - Math.abs(y - h.p[1])) / 0.6 + 0.2));
    } else k = 0.62 + 0.38 * clamp01((y - heightAt(w, p.getX(i), p.getZ(i))) / 0.7);
    const t = h ? room : out; col.set([t[0] * k, t[1] * k, t[2] * k, h ? 0 : 1], i * 4);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 4)); g.setAttribute('aGrain', new THREE.BufferAttribute(new Float32Array(p.count).fill(grain), 1)); return g;
}

// ---------- the things themselves ----------
// Tint alpha: 0 matt, 0..1 reflective like a road sign (throws the torch straight back, dull without it), above 1 it glows by itself.
const PAPER: RGB = [0.42, 0.39, 0.32], INK: RGB = [0.07, 0.07, 0.09], STEEL: RGB = [0.10, 0.105, 0.11], CASE: RGB = [0.095, 0.125, 0.115], RUBBER: RGB = [0.02, 0.02, 0.022], BRASS: RGB = [0.36, 0.22, 0.06], CLAY: RGB = [0.17, 0.15, 0.12];
const TAPE: RGB = [0.52, 0.30, 0.03], RED: RGB = [0.55, 0.045, 0.03], AMBER: RGB = [1.0, 0.46, 0.10], GREEN: RGB = [0.12, 0.85, 0.28], ALARM: RGB = [1.0, 0.09, 0.05], FOAM: RGB = [0.42, 0.13, 0.05];

/** Collects coloured boxes and tubes, in the thing's own space, then moves them into the world. */
class Kit {
  parts: THREE.BufferGeometry[] = []; swaps: { id: number; used: boolean; from: number; to: number }[] = [];
  private own: THREE.BufferGeometry[] = []; private marks: { used: boolean; from: number; to: number }[] = []; private id = 0; private open = 1; private count = 0; private base = 0;
  begin(id: number, open: number) { this.id = id; this.open = open; this.own = []; this.marks = []; this.count = 0; }
  add(src: THREE.BufferGeometry, x: number, y: number, z: number, c: RGB, shine = 0) {
    const g = src.index ? src.toNonIndexed() : src; if (g !== src) src.dispose(); g.deleteAttribute('uv'); g.translate(x, y, z); g.computeVertexNormals();
    const p = g.attributes.position, a = new Float32Array(p.count * 4), s = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { a.set([c[0], c[1], c[2], shine], i * 4); s.set([p.getX(i) + p.getY(i) * 0.6, this.id * 0.37, this.open], i * 3); }
    g.setAttribute('aTint', new THREE.BufferAttribute(a, 4)); g.setAttribute('aSpot', new THREE.BufferAttribute(s, 3)); this.own.push(g); this.count += p.count;
  }
  box(sx: number, sy: number, sz: number, x: number, y: number, z: number, c: RGB, shine = 0) { this.add(new THREE.BoxGeometry(sx, sy, sz), x, y, z, c, shine); }
  tube(r: number, len: number, axis: 'x' | 'y' | 'z', x: number, y: number, z: number, c: RGB, shine = 0, n = 12) { const g = new THREE.CylinderGeometry(r, r, len, n); if (axis === 'x') g.rotateZ(Math.PI / 2); if (axis === 'z') g.rotateX(Math.PI / 2); this.add(g, x, y, z, c, shine); }
  /** Whatever `f` adds shows only before or only after the thing was used. */
  when(used: boolean, f: () => void) { const from = this.count; f(); this.marks.push({ used, from, to: this.count }); }
  shift(x: number, y: number, z: number) { for (const g of this.own) g.translate(x, y, z); }
  end(m: THREE.Matrix4) {
    for (const k of this.marks) this.swaps.push({ id: this.id, used: k.used, from: k.from + this.base, to: k.to + this.base }); this.base += this.count;
    for (const g of this.own) this.parts.push(g.applyMatrix4(m));
  }
}

function fuse(k: Kit, axis: 'x' | 'y', x: number, y: number, z: number) {
  const at = (d: number): [number, number, number] => axis === 'x' ? [x + d, y, z] : [x, y + d, z];
  k.tube(0.042, 0.17, axis, ...at(0), CLAY); k.tube(0.043, 0.05, axis, ...at(0), TAPE, 1); for (const e of [-1, 1]) { k.tube(0.048, 0.05, axis, ...at(e * 0.105), BRASS, 0.35); k.tube(0.016, 0.05, axis, ...at(e * 0.15), BRASS, 0.35, 8); }
}
/** Things on a shelf have y = 0 on it and face +Z. Things on a wall are centred and have their back at z = -0.03. */
const SHAPES: Record<Exclude<InteractInit['kind'], 'campfire' | 'locker' | 'crank' | 'console' | 'pole' | 'duck' | 'cushion' | 'fish' | 'red_button' | 'bed' | 'lift_button' | 'mg' | 'med' | 'ammo_crate' | 'flood_switch' | 'claymore_switch'>, (k: Kit, hung: boolean) => void> = {
  note(k, hung) {
    // Written upright, then laid flat unless it hangs.
    const page = (g: THREE.BufferGeometry) => { if (!hung) g.rotateX(-Math.PI / 2); return g; }, put = (sx: number, sy: number, x: number, y: number, z: number, c: RGB, shine = 0) => k.add(page(new THREE.BoxGeometry(sx, sy, 0.003).translate(x, y, z)), 0, hung ? 0 : 0.003, 0, c, shine);
    put(0.25, 0.33, 0, 0, 0, PAPER, 0.10); put(0.16, 0.022, -0.02, 0.115, 0.002, INK);
    for (let i = 0; i < 6; i++) put([0.19, 0.17, 0.19, 0.12, 0.18, 0.09][i], 0.008, -0.095 + [0.19, 0.17, 0.19, 0.12, 0.18, 0.09][i] / 2, 0.07 - i * 0.032, 0.002, INK);
    if (hung) { put(0.09, 0.03, -0.09, 0.158, 0.004, TAPE, 0.8); put(0.09, 0.03, 0.09, 0.158, 0.004, TAPE, 0.8); } else { k.box(0.07, 0.016, 0.03, 0, 0.012, -0.15, STEEL); k.tube(0.008, 0.15, 'x', 0.02, 0.013, 0.10, TAPE, 0.7, 6); }
  },
  radio(k) {
    k.box(0.40, 0.23, 0.13, 0, 0.125, 0, CASE); k.box(0.41, 0.025, 0.14, 0, 0.02, 0, RUBBER); k.box(0.41, 0.025, 0.14, 0, 0.235, 0, RUBBER);
    k.tube(0.075, 0.012, 'z', -0.105, 0.125, 0.068, RUBBER, 0, 18); for (let i = 0; i < 5; i++) k.box(0.13 - Math.abs(i - 2) * 0.022, 0.007, 0.006, -0.105, 0.077 + i * 0.024, 0.076, STEEL, 0.15);
    k.box(0.15, 0.045, 0.006, 0.09, 0.175, 0.067, AMBER, 1.22); k.box(0.004, 0.045, 0.004, 0.11, 0.175, 0.071, RUBBER);
    for (const x of [0.045, 0.135]) k.tube(0.024, 0.03, 'z', x, 0.085, 0.075, STEEL, 0.2, 10); k.tube(0.007, 0.008, 'z', 0.09, 0.125, 0.068, ALARM, 1.6, 8);
    const mast = new THREE.CylinderGeometry(0.004, 0.006, 0.52, 5).translate(0, 0.26, 0).rotateZ(-0.42); k.add(mast, 0.16, 0.24, -0.04, STEEL, 0.5);
    for (const x of [-0.14, 0.14]) k.box(0.02, 0.06, 0.02, x, 0.27, 0, RUBBER); k.box(0.30, 0.02, 0.03, 0, 0.30, 0, RUBBER);
  },
  fuse(k) { k.when(false, () => { fuse(k, 'x', 0, 0.05, 0); k.box(0.10, 0.02, 0.10, -0.105, 0.01, 0, FOAM); k.box(0.10, 0.02, 0.10, 0.105, 0.01, 0, FOAM); }); },
  fuse_slot(k) {
    k.box(0.26, 0.46, 0.05, 0, 0, -0.005, CASE); k.box(0.28, 0.02, 0.07, 0, 0.235, 0, STEEL); k.box(0.16, 0.38, 0.01, 0.0, -0.015, 0.022, RUBBER);
    for (const s of [-1, 1]) { k.box(0.018, 0.40, 0.012, s * 0.115, -0.02, 0.024, TAPE, 1); for (const e of [-1, 1]) k.box(0.014, 0.035, 0.055, s * 0.052, e * 0.105 - 0.02, 0.05, BRASS, 0.3); }
    for (const e of [-1, 1]) k.box(0.11, 0.035, 0.012, 0, e * 0.105 - 0.02, 0.028, BRASS, 0.3);
    k.when(false, () => { k.box(0.05, 0.15, 0.004, 0, -0.02, 0.028, RED, 0.7); k.tube(0.014, 0.016, 'z', 0, 0.19, 0.026, ALARM, 1.9, 10); });
    k.when(true, () => { fuse(k, 'y', 0, -0.02, 0.066); k.tube(0.014, 0.016, 'z', 0, 0.19, 0.026, GREEN, 1.9, 10); });
  },
  switch(k) {
    k.box(0.24, 0.34, 0.09, 0, 0, 0.005, CASE); k.box(0.26, 0.36, 0.012, 0, 0, -0.035, STEEL); k.box(0.035, 0.20, 0.012, 0, -0.01, 0.053, RUBBER);
    for (const e of [-1, 1]) k.box(0.18, 0.022, 0.006, 0, e * 0.135, 0.052, TAPE, 1);
    const arm = new THREE.BoxGeometry(0.03, 0.03, 0.16).translate(0, 0, 0.08).rotateX(-0.55); k.add(arm, 0, 0, 0.045, STEEL, 0.2); const grip = new THREE.CylinderGeometry(0.028, 0.028, 0.13, 10).rotateZ(Math.PI / 2).translate(0, 0, 0.165).rotateX(-0.55); k.add(grip, 0, 0, 0.045, RED, 0.8);
    k.tube(0.02, 0.5, 'y', 0.075, 0.42, -0.02, STEEL, 0, 8);
  },
  gate(k) {
    k.box(0.22, 0.30, 0.09, 0, 0, 0.005, CASE); for (const e of [-1, 1]) k.box(0.22, 0.022, 0.006, 0, e * 0.13, 0.052, TAPE, 1);
    k.tube(0.055, 0.03, 'z', 0, 0, 0.06, RED, 0.8, 14); k.tube(0.062, 0.012, 'z', 0, 0, 0.052, STEEL, 0, 14);
  },
  flare_box(k) {
    k.box(0.34, 0.16, 0.22, 0, 0.08, 0, RED, 0.12); k.box(0.36, 0.02, 0.24, 0, 0.165, 0, STEEL); k.box(0.20, 0.05, 0.004, 0, 0.09, 0.112, TAPE, 1); k.box(0.05, 0.05, 0.02, 0, 0.15, 0.115, BRASS, 0.3);
    k.when(false, () => { for (let i = 0; i < 3; i++) k.tube(0.016, 0.20, 'x', 0, 0.19, -0.05 + i * 0.05, RED, 0.6, 8); });
  },
  keycard(k) { k.when(false, () => { k.box(0.12, 0.006, 0.08, 0, 0.005, 0, PAPER, 0.5); k.box(0.12, 0.003, 0.018, 0, 0.009, -0.022, RED, 0.8); k.box(0.03, 0.003, 0.035, -0.035, 0.009, 0.012, INK); k.box(0.012, 0.004, 0.16, 0.05, 0.004, 0.11, TAPE, 0.8); }); },
  terminal(k) {
    k.box(0.42, 0.33, 0.30, 0, 0.19, -0.03, CASE); k.box(0.36, 0.26, 0.01, 0, 0.20, 0.122, RUBBER); k.box(0.31, 0.21, 0.006, 0, 0.20, 0.127, [0.10, 0.62, 0.30], 1.10);
    for (let i = 0; i < 4; i++) k.box([0.22, 0.15, 0.24, 0.05][i], 0.012, 0.002, [-0.03, -0.065, -0.02, -0.115][i], 0.27 - i * 0.042, 0.131, GREEN, 1.7); k.box(0.40, 0.025, 0.14, 0, 0.014, 0.21, RUBBER);
  },
  /** Amplifier with a lit dial and a microphone on a stalk. */
  pa(k) {
    k.box(0.46, 0.20, 0.28, 0, 0.10, -0.04, CASE); k.box(0.42, 0.15, 0.01, 0, 0.10, 0.104, RUBBER); k.box(0.12, 0.05, 0.004, -0.11, 0.12, 0.111, GREEN, 1.3);
    for (let i = 0; i < 3; i++) k.box(0.035, 0.035, 0.02, 0.02 + i * 0.065, 0.10, 0.115, CASE);
    k.box(0.10, 0.02, 0.08, 0, 0.01, 0.20, RUBBER); k.box(0.014, 0.24, 0.014, 0, 0.13, 0.20, CASE); k.box(0.045, 0.06, 0.045, 0, 0.27, 0.20, RUBBER);
  },
};

function thingMaterial(time: { value: number }): THREE.Material {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0 }); m.name = 'things';
  m.onBeforeCompile = s => {
    s.uniforms.uTime = time;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aTint; attribute vec3 aSpot; varying vec4 vTint; varying vec3 vSpot;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvTint = aTint; vSpot = aSpot;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vTint; varying vec3 vSpot; uniform float uTime;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= vTint.rgb;')
      .replace('#include <lights_fragment_begin>', roofedLights('vSpot.z'))
      .replace('#include <emissivemap_fragment>', /* glsl */`
        float shine = vTint.a > 1.0 ? 0.0 : vTint.a, glint = ( fract( uTime * 0.27 + vSpot.y ) * 4.0 - 0.9 - vSpot.x ) * 9.0;
        totalEmissiveRadiance += vTint.rgb * ( max( vTint.a - 1.0, 0.0 ) + shine * 0.10 * exp( - glint * glint ) );`)
      // Retroreflection: a torch next to the eye gets its light thrown straight back, from across a room or a yard.
      .replace('#include <lights_fragment_end>', /* glsl */`#include <lights_fragment_end>
        #if NUM_SPOT_LIGHTS > 0
          if ( shine > 0.0 ) for ( int i = 0; i < NUM_SPOT_LIGHTS; i ++ ) {
            IncidentLight torch; getSpotLightInfo( spotLights[ i ], geometryPosition, torch );
            totalEmissiveRadiance += vTint.rgb * shine * torch.color * min( 0.24, length( vViewPosition ) * 0.03 ) * pow( max( dot( torch.direction, geometryViewDir ), 0.0 ), 60.0 );
          }
        #endif`);
  };
  m.customProgramCacheKey = () => 'things'; return m;
}
