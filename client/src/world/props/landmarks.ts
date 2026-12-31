// Landmark props of Pinefall: a rowing boat, the village well, a hand cart, oil lanterns on posts, a heap of bones and antlers,
// a fallen log, rusted barrels and wayside crosses. The big pieces are CC0 AssetHub models cut to 6k triangles or fewer
// (tools/sculta/world/props_bake.py, props_pack.py) and repainted with our own kit layers; the small ones are built from the
// same kit. All of it stands in world space and is handed to one Batch of textures/kit.ts, so it is one draw call beside the
// walls and roofs. PLACES below is the single source of truth for the collider table handed to server/src/maps/pinefall.rs.
import * as THREE from 'three';
import { LAYERS, kitMaterial } from '../../textures/kit';
import { Mold, type Look } from '../Mold';
import { lampLight, placesOf } from '../Places';
import { heightAt, type WorldShape } from '../terrain';
import { Batch } from '../Batch';
import { BAKED, POS_SCALE, type BakedMesh } from './pinefall_meshes';

export type LandmarkKind = 'boat' | 'well' | 'cart' | 'lantern' | 'bones' | 'skull' | 'barrel' | 'log' | 'cross';
export interface Place { kind: LandmarkKind; x: number; z: number; yaw: number; /** Tipped wreck or leaning cross. */ roll?: number; pitch?: number; scale?: number; /** Lift over the ground in metres. */ up?: number }

/** Where each prop stands on Pinefall. Keep in step with the collider table in the hand-back. */
export const PLACES: readonly Place[] = [
  // Clearing and the way out
  { kind: 'log', x: -83.0, z: 77.0, yaw: 0.7 },
  { kind: 'lantern', x: -80.5, z: 78.5, yaw: 2.2, roll: 0.07, pitch: -0.03 },
  { kind: 'lantern', x: -60.0, z: 72.5, yaw: 1.2, roll: -0.06, pitch: 0.04 },
  // Village street
  { kind: 'well', x: -42.5, z: 69.5, yaw: 0.35, roll: 0.045, pitch: 0.025 },
  { kind: 'cart', x: -47.8, z: 61.2, yaw: 0.85, roll: -0.04, pitch: 0.02 },
  { kind: 'barrel', x: -48.6, z: 64.8, yaw: 0.3, roll: 0.06, pitch: -0.03 },
  { kind: 'cross', x: -34.0, z: 66.8, yaw: -0.35, roll: 0.11, pitch: -0.04 },
  { kind: 'lantern', x: -39.0, z: 63.0, yaw: -1.4, roll: 0.09, pitch: 0.03 },
  // Quay and boathouse
  { kind: 'boat', x: -30.5, z: 45.5, yaw: 0.55, roll: 1.15, pitch: 0.04 },
  { kind: 'barrel', x: -30.5, z: 51.5, yaw: 1.1 },
  { kind: 'lantern', x: -29.5, z: 48.5, yaw: 0.2, roll: -0.08, pitch: -0.04 },
  // Trench mouth, yard and ossuary way
  { kind: 'bones', x: -49.5, z: 47.0, yaw: 0.4 },
  { kind: 'skull', x: -50.1, z: 46.6, yaw: 1.9, pitch: -0.25 },
  { kind: 'skull', x: -48.9, z: 46.5, yaw: -0.7, pitch: 0.15 },
  { kind: 'cross', x: 54.0, z: 46.0, yaw: 0.9, roll: -0.10, pitch: 0.05 },
  { kind: 'lantern', x: 52.8, z: 49.6, yaw: 2.7, roll: 0.12, pitch: -0.04 },
  { kind: 'bones', x: 55.2, z: 48.0, yaw: 2.1 },
  // Pump house yard and causeway
  { kind: 'barrel', x: -68.2, z: 10.2, yaw: 0.4, roll: -0.05, pitch: 0.04 },
  { kind: 'barrel', x: -69.4, z: 10.9, yaw: 1.9, roll: 0.04, pitch: 0.03 },
  { kind: 'lantern', x: -62.0, z: 13.5, yaw: -0.7, roll: -0.07, pitch: 0.05 },
  { kind: 'log', x: -64.0, z: -61.0, yaw: 1.9 },
];

const WOOD: Look = { layer: 'timber', tint: [0.46, 0.40, 0.34], lie: true };
const WOOD_DARK: Look = { layer: 'timber', tint: [0.30, 0.26, 0.22], lie: true };
const STONE: Look = { layer: 'masonry', tint: [0.66, 0.64, 0.59] };
const ROOF: Look = { layer: 'slate', tint: [0.23, 0.24, 0.24] };
const RUST: Look = { layer: 'corrugate', tint: [0.32, 0.26, 0.22] };
const IRON: Look = { layer: 'metal', tint: [0.22, 0.21, 0.20] };
const ROPE: Look = { layer: 'canvas', tint: [0.44, 0.36, 0.25] };
const BONE: Look = { layer: 'plaster', tint: [0.78, 0.72, 0.59] };
const MOSS: Look = { layer: 'ground', tint: [0.34, 0.46, 0.24] };
const BARK: Look = { layer: 'bark', tint: [0.68, 0.62, 0.56] };
// 1900 K flame: warm orange, dimmed so it glows ember-bright instead of burning out to white.
const GLOW: Look = { layer: 'canvas', tint: [1.0, 0.42, 0.10], glow: 0.5 };

/** The collider of one of these: it is drawn here, and nobody else has to guess what it might be. */
export const isProp = (w: WorldShape, s: { p: readonly number[] }) => w.map_id === 'pinefall' && PLACES.some(o => Math.hypot(o.x - s.p[0], o.z - s.p[2]) < 0.05);

const hash = (n: number) => { const t = Math.sin(n * 127.1 + 11.7) * 43758.5453; return t - Math.floor(t); };

function bytes(b64: string): Uint8Array { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
function decode(m: BakedMesh) {
  const pv = bytes(m.pos), dv = new DataView(pv.buffer, pv.byteOffset, pv.byteLength), pos = new Float32Array(m.verts * 3);
  for (let i = 0; i < pos.length; i++) pos[i] = dv.getInt16(i * 2, true) * POS_SCALE;
  const nv = bytes(m.nrm), nrm = new Float32Array(m.verts * 3);
  for (let i = 0; i < nrm.length; i++) nrm[i] = new Int8Array(nv.buffer, nv.byteOffset, nv.byteLength)[i] / 127;
  const iv = bytes(m.idx), idx = new Uint16Array(m.tris * 3), idv = new DataView(iv.buffer, iv.byteOffset, iv.byteLength);
  for (let i = 0; i < idx.length; i++) idx[i] = idv.getUint16(i * 2, true);
  return { pos, nrm, idx, part: bytes(m.part) };
}
const MESHES: Partial<Record<LandmarkKind, ReturnType<typeof decode>>> = {};
for (const k of Object.keys(BAKED) as (keyof typeof BAKED)[]) MESHES[k] = decode(BAKED[k]);

/** Picks the kit layer of one triangle of a baked model from its part and where its middle sits in the prop's own space. */
function lookFor(kind: LandmarkKind, part: string, _x: number, y: number, _z: number, ny: number): Look {
  switch (kind) {
    case 'boat': return part === 'oar' ? WOOD_DARK : WOOD;
    case 'well': return part === 'body' ? (y > 1.42 ? ROOF : STONE) : part === 'wood' ? WOOD_DARK : part === 'rope' ? ROPE : IRON;
    case 'cart': return part === 'body' ? WOOD : WOOD_DARK;
    case 'lantern': return part === 'glow' ? GLOW : y < 0.22 ? STONE : y < 1.28 ? WOOD : IRON;
    case 'bones': return y < 0.045 ? MOSS : BONE;
    case 'skull': return BONE;
    case 'barrel': return part === 'lid' ? IRON : RUST;
    case 'log': return ny > 0.5 && y > 0.17 ? MOSS : BARK;
    default: return WOOD;
  }
}

interface Buffers { pos: number[]; nor: number[]; uv: number[]; col: number[]; info: number[]; lamp: number[] }
const _m = new THREE.Matrix4(), _e = new THREE.Euler(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _n = new THREE.Vector3(), _p = new THREE.Vector3(), _sum = new THREE.Vector3(), _rot = new THREE.Matrix3(), _one = new THREE.Vector3(1, 1, 1), _t = new THREE.Vector3();

function pushVertex(out: Buffers, p: THREE.Vector3, n: THREE.Vector3, u: number, v: number, c: readonly number[], info: readonly number[], lamps: ReturnType<typeof placesOf>['lamps']) {
  out.pos.push(p.x, p.y, p.z); out.nor.push(n.x, n.y, n.z); out.uv.push(u, v);
  out.col.push(c[0], c[1], c[2], 1); out.info.push(info[0], info[1], info[2]);
  if (lamps.length) { lampLight(lamps, p, n, -1, _sum); out.lamp.push(_sum.x, _sum.y, _sum.z); } else out.lamp.push(0, 0, 0);
}

/** One baked prop appended to the kit buffers, already placed in the world on `ground`. */
function emit(kind: LandmarkKind, place: Place, ground: number, out: Buffers, lamps: ReturnType<typeof placesOf>['lamps']) {
  if (kind === 'cross') { crossAt(place, ground, out, lamps); return; }
  const mesh = MESHES[kind]; if (!mesh) return;
  const { pos, nrm, idx, part } = mesh, labels = BAKED[kind as keyof typeof BAKED].parts, s = place.scale ?? 1;
  _e.set(place.pitch ?? 0, place.yaw, place.roll ?? 0, 'YXZ'); _q.setFromEuler(_e); _m.compose(_v.set(place.x, 0, place.z), _q, _p.set(s, s, s));
  // Rest the rotated footprint on the ground under the middle: a tipped boat touches the earth, never sinks into it.
  let minY = Infinity; for (let i = 0; i < pos.length; i += 3) { _v.set(pos[i], pos[i + 1], pos[i + 2]).applyMatrix4(_m); if (_v.y < minY) minY = _v.y; }
  _m.elements[13] = ground + (place.up ?? 0) + 0.012 - minY;
  _rot.setFromMatrix4(_m);
  const lump = (v: number, amp: number): [number, number, number] => {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    if (!amp) return [x, y, z];
    return [x + (hash(x * 12.9 + y * 7.3 + z * 4.1 + place.x) - 0.5) * 2 * amp,
      y + (hash(x * 5.1 + y * 11.7 + z * 9.3 + place.z) - 0.5) * 2 * amp,
      z + (hash(x * 8.7 + y * 3.3 + z * 13.1 + place.x) - 0.5) * 2 * amp];
  };
  for (let t = 0; t < part.length; t++) {
    const a = idx[t * 3], c = idx[t * 3 + 1], d = idx[t * 3 + 2];
    const cx = (pos[a * 3] + pos[c * 3] + pos[d * 3]) / 3, cy = (pos[a * 3 + 1] + pos[c * 3 + 1] + pos[d * 3 + 1]) / 3, cz = (pos[a * 3 + 2] + pos[c * 3 + 2] + pos[d * 3 + 2]) / 3;
    const ny = (nrm[a * 3 + 1] + nrm[c * 3 + 1] + nrm[d * 3 + 1]) / 3;
    const label = labels[part[t]] ?? '';
    // Weathering: broken roof, missing stones, a chipped lantern arm, a missing base stone.
    if (kind === 'well' && label === 'body') {
      if (cy > 1.42) {
        const ex = (cx - 0.52) / 0.44, ez = (cz + 0.04) / 0.36;
        if ((ex * ex + ez * ez < 1 && hash(t * 1.7 + 3.1) > 0.52) || hash(t * 2.3 + place.x * 0.7) < 0.07) continue;
      } else if (cy > 0.06 && cy < 1.2 && hash(t * 3.7 + place.z * 0.9) < 0.012) continue;
    }
    if (kind === 'lantern' && label === 'body') {
      if (cy > 1.48 && cy < 1.74 && cx > 0.30 && hash(t * 2.9 + place.x) < 0.62) continue;
      if (cy < 0.22 && hash(t * 4.1 + place.z) < 0.14) continue;
    }
    const look = lookFor(kind, label, cx, cy, cz, ny), layer = LAYERS.indexOf(look.layer), gloss = look.gloss ?? 0, glow = look.glow ?? 0;
    const shade = 0.84 + 0.30 * hash(t * 1.618 + place.x * 0.37 + place.z * 0.11), tint = [look.tint[0] * shade, look.tint[1] * shade, look.tint[2] * shade], info = [layer, glow, gloss];
    const amp = kind === 'well' ? 0.010 : kind === 'lantern' && label !== 'glow' ? 0.008 : kind === 'barrel' ? 0.006 : 0;
    const small = kind === 'lantern' && label === 'glow';
    for (const v0 of [a, c, d]) {
      const v = v0;
      // Keep the flame small: the glow panes shrink to a little ember inside the lantern cage.
      let [px, py, pz] = lump(v, amp);
      if (small) { px = 0.29 + (px - 0.29) * 0.42; py = 1.42 + (py - 1.42) * 0.42; pz = -0.005 + (pz + 0.005) * 0.42; }
      _v.set(px, py, pz).applyMatrix4(_m);
      _n.set(nrm[v * 3], nrm[v * 3 + 1], nrm[v * 3 + 2]).applyMatrix3(_rot).normalize();
      // Kit uv in metres along the face and up it, the layout Mold.tri gives: boards follow the world they stand in.
      const flat = Math.abs(_n.y) > 0.75, len = Math.hypot(_n.z, _n.x), ax = flat ? 1 : len > 1e-5 ? _n.z / len : 0, az = flat ? 0 : len > 1e-5 ? -_n.x / len : 0;
      let u = _v.x * ax + _v.z * az, w = flat ? _v.z : _v.y; if (look.lie) [u, w] = [w, u];
      pushVertex(out, _v, _n, u, w, tint, info, lamps);
    }
  }
}

/** A weathered timber cross on a stone plinth, built from the kit's own boards and iron. */
function crossAt(place: Place, ground: number, out: Buffers, lamps: ReturnType<typeof placesOf>['lamps']) {
  const m = new Mold(), base = new THREE.Matrix4().compose(new THREE.Vector3(place.x, ground, place.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, place.yaw, place.roll ?? 0, 'YXZ')), _one);
  const at = (x: number, y: number, z: number, yaw = 0) => base.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(_t.set(0, 1, 0), yaw), _one));
  const wood: Look = { layer: 'timber', tint: [0.42, 0.37, 0.31] }, stone: Look = { layer: 'masonry', tint: [0.68, 0.66, 0.61] }, iron: Look = { layer: 'metal', tint: [0.22, 0.21, 0.20] };
  m.box(at(0, 0.11, 0, 0.07), 0.44, 0.11, 0.43, stone, { cut: 0.5, warp: 0.022 });
  m.box(at(0.04, 0.31, -0.03, 0.33), 0.30, 0.10, 0.31, stone, { cut: 0.5, warp: 0.018 });
  // Missing corner of the top stone: a smaller wedge stands in for it.
  m.box(at(0.30, 0.30, 0.24, -0.25), 0.10, 0.075, 0.11, stone, { cut: 0.3, warp: 0.02 });
  m.box(at(0, 1.36, 0, 0.08), 0.072, 1.02, 0.072, wood, { cut: 0.7 });
  // Crossbar: the right arm is chipped short with a splinter left on it.
  m.box(at(-0.17, 1.80, 0.004, -0.03), 0.31, 0.065, 0.062, wood, { cut: 0.7 });
  m.box(at(0.22, 1.80, 0.004, 0.04), 0.15, 0.058, 0.058, wood, { cut: 0.5 });
  m.box(at(0.40, 1.80, 0.004, 0.11), 0.055, 0.035, 0.045, wood, { cut: 0.4 });
  m.box(at(0, 2.30, 0), 0.085, 0.035, 0.085, iron, { cut: 0.4 });
  m.box(at(0, 1.80, 0), 0.10, 0.085, 0.076, iron, { cut: 0.4 });
  const g = m.finish((p, n, o) => { o.k = 1; o.open = 1; if (lamps.length) lampLight(lamps, p, n, -1, o.lamp); else o.lamp.set(0, 0, 0); });
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.aUv, col = g.attributes.color, info = g.attributes.aInfo, lamp = g.attributes.aLamp;
  for (let i = 0; i < p.count; i++) {
    out.pos.push(p.getX(i), p.getY(i), p.getZ(i)); out.nor.push(n.getX(i), n.getY(i), n.getZ(i)); out.uv.push(uv.getX(i), uv.getY(i));
    out.col.push(col.getX(i), col.getY(i), col.getZ(i), 1); out.info.push(info.getX(i), info.getY(i), info.getZ(i)); out.lamp.push(lamp.getX(i), lamp.getY(i), lamp.getZ(i));
  }
  g.dispose();
}

const emptyBuffers = (): Buffers => ({ pos: [], nor: [], uv: [], col: [], info: [], lamp: [] });
function finish(out: Buffers): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(out.nor, 3));
  g.setAttribute('aUv', new THREE.Float32BufferAttribute(out.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(out.col, 4));
  g.setAttribute('aInfo', new THREE.Float32BufferAttribute(out.info, 3)); g.setAttribute('aLamp', new THREE.Float32BufferAttribute(out.lamp, 3));
  g.computeBoundingSphere();
  return g;
}
/** One prop alone at the given ground height: the preview page and tests use it, and so can another map. */
export function propGeometry(kind: LandmarkKind, place: Place, ground = 0): THREE.BufferGeometry {
  const out = emptyBuffers(); emit(kind, place, ground, out, []); return finish(out);
}
/** All landmark geometry of a map (Pinefall only): ready for a Batch of kitMaterial(). Empty elsewhere. */
export function pinefallLandmarks(w: WorldShape): THREE.BufferGeometry[] {
  if (w.map_id !== 'pinefall') return [];
  const out = emptyBuffers(), lamps = placesOf(w).lamps;
  for (const def of PLACES) emit(def.kind, def, heightAt(w, def.x, def.z), out, lamps);
  return [finish(out)];
}

/** A ready batch for Forest.build: one draw call for every landmark of the map. */
export function landmarkBatch(w: WorldShape): Batch | null {
  const geos = pinefallLandmarks(w); if (!geos.length) return null;
  return new Batch(kitMaterial(), [], geos.map(g => ({ g })), { name: 'landmarks', tint: true, cast: true });
}
