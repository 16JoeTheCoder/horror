// Builds geometry for textures/kit.ts out of boxes, sheets and models: positions, uv in metres, a surface and a tint per corner.
// uv come from where a face stands in the world, so boards and blocks run on from one piece of wall to the next.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { LAYERS, type Layer } from '../textures/kit';

export type RGB = readonly [number, number, number];
export interface Look { layer: Layer; tint: RGB; /** Boards lie along the wall instead of standing. */ lie?: boolean; gloss?: number; glow?: number }
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _n = new THREE.Vector3(), _t = new THREE.Vector3(), _x = new THREE.Vector3(), _m = new THREE.Matrix4();

/** Value noise in space, -1..1, two octaves. Neighbouring walls get the same bumps where they meet. */
export function bumps(x: number, y: number, z: number): number { return (lattice(x, y, z) * 0.68 + lattice(x * 2.3 + 11, y * 2.3 + 5, z * 2.3 + 7) * 0.32) * 2 - 1; }
function lattice(x: number, y: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), e = (t: number) => t * t * (3 - 2 * t), u = e(x - i), v = e(y - j), w = e(z - k); let s = 0;
  for (let c = 0; c < 8; c++) { let h = Math.imul(i + (c & 1), 374761393) ^ Math.imul(j + (c >> 1 & 1), 668265263) ^ Math.imul(k + (c >> 2), 1440662683); h = Math.imul(h ^ (h >>> 13), 1274126177); s += ((h ^ (h >>> 16)) >>> 0) / 4294967296 * (c & 1 ? u : 1 - u) * (c & 2 ? v : 1 - v) * (c & 4 ? w : 1 - w); }
  return s;
}

export class Mold {
  private pos: number[] = []; private nor: number[] = []; private uv: number[] = []; private col: number[] = []; private info: number[] = [];
  get count() { return this.pos.length / 3; }

  /** One triangle, anticlockwise. Without uv it takes them from the world: along the face and up it. */
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, k: Look, n?: THREE.Vector3, uv?: readonly number[], shade = 1) {
    if (!n) n = _n.subVectors(b, a).cross(_t.subVectors(c, a)).normalize();
    const flat = Math.abs(n.y) > 0.75; if (flat) _x.set(1, 0, 0); else _x.set(n.z, 0, -n.x).normalize();
    [a, b, c].forEach((p, i) => {
      this.pos.push(p.x, p.y, p.z); this.nor.push(n!.x, n!.y, n!.z);
      let u = uv ? uv[i * 2] : p.dot(_x), v = uv ? uv[i * 2 + 1] : flat ? p.z : p.y; if (k.lie) [u, v] = [v, u]; this.uv.push(u, v);
      this.col.push(k.tint[0] * shade, k.tint[1] * shade, k.tint[2] * shade, 1); this.info.push(LAYERS.indexOf(k.layer), k.glow ?? 0, k.gloss ?? 0);
    });
  }
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, k: Look, uv?: readonly number[], shade = 1) {
    this.tri(a, b, c, k, undefined, uv && [uv[0], uv[1], uv[2], uv[3], uv[4], uv[5]], shade); this.tri(a, c, d, k, undefined, uv && [uv[0], uv[1], uv[4], uv[5], uv[6], uv[7]], shade);
  }
  /** nu by nv cells of a surface f(u, v), u and v 0..1, seen from the side where u runs right and v runs up. uv in metres = u, v times `size`. */
  sheet(nu: number, nv: number, f: (u: number, v: number, out: THREE.Vector3) => void, k: Look | ((u: number, v: number) => Look), size?: readonly [number, number], smooth = false, shade?: (u: number, v: number) => number) {
    const p: THREE.Vector3[] = [], w = nu + 1; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const o = new THREE.Vector3(); f(i / nu, j / nv, o); p.push(o); }
    const n = smooth ? p.map(() => new THREE.Vector3()) : null, each = (g: (a: number, b: number, c: number, i: number, j: number) => void) => { for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * w + i; if ((i + j) & 1) { g(a, a + 1, a + w, i, j); g(a + 1, a + w + 1, a + w, i, j); } else { g(a, a + 1, a + w + 1, i, j); g(a, a + w + 1, a + w, i, j); } } };
    if (n) { each((a, b, c) => { _n.subVectors(p[b], p[a]).cross(_t.subVectors(p[c], p[a])); for (const q of [a, b, c]) n[q].add(_n); }); for (const q of n) q.normalize(); }
    each((a, b, c, i, j) => {
      const l = typeof k === 'function' ? k((i + 0.5) / nu, (j + 0.5) / nv) : k, at = (q: number) => size ? [q % w / nu * size[0], Math.floor(q / w) / nv * size[1]] : [], uv = size ? [...at(a), ...at(b), ...at(c)] : undefined, from = this.count;
      this.tri(p[a], p[b], p[c], l, undefined, uv, shade ? shade((i + 0.5) / nu, (j + 0.5) / nv) : 1);
      if (typeof k === 'function') [a, b, c].forEach((q, e) => { const t = k(q % w / nu, Math.floor(q / w) / nv).tint, o = (from + e) * 4, g = shade ? shade((i + 0.5) / nu, (j + 0.5) / nv) : 1; for (let x = 0; x < 3; x++) this.col[o + x] = t[x] * g; }); // the surface belongs to the cell, its colour to the corner
      if (n) [a, b, c].forEach((q, e) => { const o = (from + e) * 3; this.nor[o] = n[q].x; this.nor[o + 1] = n[q].y; this.nor[o + 2] = n[q].z; });
    });
  }
  /** Half sizes. `cut` = longest edge of a cell, `skip` = faces to leave out (local: x X y Y z Z, capitals are +), `off` moves its texture. */
  box(m: THREE.Matrix4, hx: number, hy: number, hz: number, k: Look | ((face: string) => Look | null), o: { cut?: number; skip?: string; warp?: number; off?: number; shade?: number; own?: boolean } = {}) {
    const h = [hx, hy, hz], cut = o.cut ?? 9;
    for (const [face, ax, s] of [['x', 0, -1], ['X', 0, 1], ['y', 1, -1], ['Y', 1, 1], ['z', 2, -1], ['Z', 2, 1]] as const) {
      if (o.skip?.includes(face)) continue; const l = typeof k === 'function' ? k(face) : k; if (!l) continue;
      const iu = ax === 0 ? 2 : 0, iv = ax === 1 ? 2 : 1, su = ax === 0 ? -s : ax === 1 ? 1 : s, sv = ax === 1 ? -s : 1, nu = Math.max(1, Math.ceil(h[iu] * 2 / cut)), nv = Math.max(1, Math.ceil(h[iv] * 2 / cut)), from = this.count;
      this.sheet(nu, nv, (u, v, p) => { p.setComponent(ax, s * h[ax]); p.setComponent(iu, (u * 2 - 1) * h[iu] * su); p.setComponent(iv, (v * 2 - 1) * h[iv] * sv); p.applyMatrix4(m); if (o.warp) warp(p, o.warp); }, l, o.own ? [h[iu] * 2, h[iv] * 2] : undefined, false, o.shade === undefined ? undefined : () => o.shade!);
      if (o.off) for (let i = from * 2; i < this.uv.length; i++) this.uv[i] += o.off * (i & 1 ? 1.7 : 1);
    }
  }
  /** A squared timber from a to b, w wide and t thick; `up` = where its thickness points. Its boards run along it. */
  beam(a: THREE.Vector3, b: THREE.Vector3, w: number, t: number, up: THREE.Vector3, k: Look, off = 0, shade = 1) {
    const y = _a.subVectors(b, a), len = y.length(); y.divideScalar(len); const z = _b.copy(up).addScaledVector(y, -up.dot(y)).normalize(), x = _t.crossVectors(y, z); _m.makeBasis(x, y, z).setPosition((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    this.box(_m.clone(), w / 2, len / 2, t / 2, k, { own: true, off: off + 0.01, shade });
  }
  /** A cone or a prism standing at `at`. */
  spike(at: THREE.Vector3, r: number, tip: THREE.Vector3, sides: number, k: Look, turn = 0) {
    const ring = Array.from({ length: sides }, (_, i) => { const a = turn + i / sides * Math.PI * 2, q = r * (0.8 + 0.4 * ((i * 7 + 3) % 5) / 4); return new THREE.Vector3(at.x + Math.cos(a) * q, at.y, at.z + Math.sin(a) * q); }), down = tip.y < at.y;
    for (let i = 0; i < sides; i++) { const a = ring[i], b = ring[(i + 1) % sides]; if (down) this.tri(a, b, tip, k); else this.tri(b, a, tip, k); }
  }
  /** Runs over every corner once at the end: `f` returns shade, roof and lamp light through `o`. */
  finish(f?: (p: THREE.Vector3, n: THREE.Vector3, o: { k: number; open: number; lamp: THREE.Vector3 }) => void): THREE.BufferGeometry {
    const n = this.count, lamp = new Float32Array(n * 3), o = { k: 1, open: 1, lamp: new THREE.Vector3() }, p = new THREE.Vector3(), q = new THREE.Vector3();
    if (f) for (let i = 0; i < n; i++) { p.fromArray(this.pos, i * 3); q.fromArray(this.nor, i * 3); o.k = o.open = 1; o.lamp.set(0, 0, 0); f(p, q, o); const c = i * 4; this.col[c] *= o.k; this.col[c + 1] *= o.k; this.col[c + 2] *= o.k; this.col[c + 3] = o.open; o.lamp.toArray(lamp, i * 3); }
    const g = new THREE.BufferGeometry(), set = (name: string, a: number[] | Float32Array, k: number) => g.setAttribute(name, new THREE.BufferAttribute(a instanceof Float32Array ? a : new Float32Array(a), k));
    set('position', this.pos, 3); set('normal', this.nor, 3); set('aUv', this.uv, 2); set('color', this.col, 4); set('aInfo', this.info, 3); set('aLamp', lamp, 3); return g;
  }
}
/** Moves a point by at most `k` metres, always the same way at the same place. */
export function warp(p: THREE.Vector3, k: number) { const { x, y, z } = p; p.set(x + bumps(x * 1.1, y * 1.3, z * 1.1) * k, y + bumps(x * 1.3 + 40, y, z * 1.3) * k * 0.6, z + bumps(x * 1.1, y * 1.3 + 40, z * 1.1) * k); }
/** A triangle of nothing with every attribute: shaders compile with it before a map is there. */
export function mote(): THREE.BufferGeometry { const m = new Mold(), o = new THREE.Vector3(); m.tri(o, o, o, { layer: 'rock', tint: [1, 1, 1] }, new THREE.Vector3(0, 1, 0)); return m.finish(); }

/** Named groups of a GLB as geometry for the kit, each around its own pivot. The start of a material's name says which layer it takes; `glow_wick` burns on the first line, `glow_cage` on the pumps', `glow_candle` as a candle. */
export async function loadKit(url: string): Promise<(name: string) => THREE.BufferGeometry> {
  const scene = (await new GLTFLoader().loadAsync(url)).scene; scene.updateMatrixWorld(true);
  return name => {
    const root = scene.getObjectByName(name), k = new Mold(), v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], n = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], c = new THREE.Color(); if (!root) throw new Error(`no ${name} in ${url}`); const inv = root.matrixWorld.clone().invert();
    root.traverse(o => {
      const mesh = o as THREE.Mesh; if (!mesh.isMesh) return; const m = _m.multiplyMatrices(inv, mesh.matrixWorld).clone(), nm = new THREE.Matrix3().getNormalMatrix(m), g = mesh.geometry, p = g.attributes.position, q = g.attributes.normal, mat = mesh.material as THREE.MeshStandardMaterial, tag = mat.name.split('_'), glow = tag[0] === 'glow' ? tag[1] === 'wick' ? 1 : tag[1] === 'cage' ? 3 : 5 : 0;
      c.copy(glow ? mat.emissive : mat.color); const l: Look = { layer: (LAYERS as readonly string[]).includes(tag[0]) ? tag[0] as Layer : 'metal', tint: [c.r, c.g, c.b], glow, lie: tag[1] === 'x', gloss: /meat|dark/.test(tag[1] ?? '') ? 0.7 : 0 }, N = g.index ? g.index.count : p.count;
      for (let i = 0; i < N; i += 3) {
        for (let e = 0; e < 3; e++) { const a = g.index ? g.index.getX(i + e) : i + e; v[e].fromBufferAttribute(p, a).applyMatrix4(m); n[e].fromBufferAttribute(q, a).applyMatrix3(nm).normalize(); }
        const from = k.count; k.tri(v[0], v[1], v[2], l); for (let e = 0; e < 3; e++) n[e].toArray((k as unknown as { nor: number[] }).nor, (from + e) * 3);
      }
    });
    return k.finish();
  };
}
