// Puts together what tools/sculta/haunters/confessor_kit.py has carved: one atlas, one skeleton, at most two or three skinned meshes per body.
// The Confessor, the Spindle and the Seamstress share it. Whatever can be worked out again here (normals, the triangles and UVs of the face,
// the right hand from the left) is not in the file.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export type BoneRow = [name: string, parent: string, x: number, y: number, z: number];
export type Bones = Record<string, THREE.Bone>;
type Rigs = Record<'close' | 'body', BoneRow[]>;
interface Soup { pos: number[]; nor: number[]; uv: number[]; col: number[]; joint: number[]; weight: number[]; index: number[] }
export interface Figure { root: THREE.Group; bones: Bones; rest: Record<string, THREE.Vector3>; meshes: THREE.SkinnedMesh[] }

const { clamp } = THREE.MathUtils, other = (n: string) => n.endsWith('L') ? n.slice(0, -1) + 'R' : n;
/** Also downhill, when a > b: three.js would only do it upwards. */
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** A blow: all of it at once, and then it stays. */
export const snap = (a: number, b: number, x: number) => 1 - (1 - clamp((x - a) / (b - a), 0, 1)) ** 3;
/** The same luck for the same number, 0..1. */
export const luck = (n: number) => { const x = Math.sin(n * 91.7 + 3.1) * 43758.5453; return x - Math.floor(x); };
/** A joint that lies still and then jumps: -1..1, `rate` jumps a second. */
export const twitch = (t: number, rate: number, s: number) => { const n = Math.floor(t * rate + s), f = t * rate + s - n; return THREE.MathUtils.lerp(luck(n + s * 17) * 2 - 1, luck(n + 1 + s * 17) * 2 - 1, smooth(0.82, 1, f)); };

/** Smooth by area, and one normal wherever points lie in the same place. */
function normals(pos: ArrayLike<number>, index: ArrayLike<number>): Float32Array {
  const n = pos.length / 3, key = new Map<string, number>(), at = new Int32Array(n), sum: number[] = []; for (let i = 0; i < n; i++) { const k = `${Math.round(pos[i * 3] * 2e4)},${Math.round(pos[i * 3 + 1] * 2e4)},${Math.round(pos[i * 3 + 2] * 2e4)}`; let j = key.get(k); if (j === undefined) { key.set(k, j = key.size); sum.push(0, 0, 0); } at[i] = j; }
  for (let t = 0; t < index.length; t += 3) { const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3, ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const i of [a, b, c]) { const j = at[i / 3] * 3; sum[j] += x; sum[j + 1] += y; sum[j + 2] += z; } }
  const o = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const j = at[i] * 3, l = Math.hypot(sum[j], sum[j + 1], sum[j + 2]) || 1; for (let k = 0; k < 3; k++) o[i * 3 + k] = sum[j + k] / l; } return o;
}
const places = (m: THREE.Mesh | THREE.Object3D, g: THREE.BufferGeometry) => { const a = g.attributes.position, s = m.scale.x, o = new Float32Array(a.count * 3); for (let i = 0; i < a.count; i++) { o[i * 3] = a.getX(i) * s + m.position.x; o[i * 3 + 1] = a.getY(i) * s + m.position.y; o[i * 3 + 2] = a.getZ(i) * s + m.position.z; } return o; };

export class Kit {
  private soups = new Map<string, Soup>(); private geometries = new Map<string, THREE.BufferGeometry>();
  private constructor(private rigs: Rigs, private scene: THREE.Object3D, readonly skin: THREE.MeshStandardMaterial) {}
  /** `skin` holds everything that is not see-through: the maps say what is dry, what is woven and what is wet. */
  static async load(url: string, albedo: string, normal: string, orm: string): Promise<Kit> {
    const l = new THREE.TextureLoader(), map = async (u: string, srgb = false) => { const t = await l.loadAsync(u); t.flipY = false; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
    const [g, a, n, o] = await Promise.all([new GLTFLoader().loadAsync(url), map(albedo, true), map(normal), map(orm)]);
    return new Kit(g.scene.userData.rigs as Rigs, g.scene, new THREE.MeshStandardMaterial({ map: a, normalMap: n, roughnessMap: o, aoMap: o, roughness: 1, metalness: 0, vertexColors: true, side: THREE.DoubleSide }));
  }
  private soup(rig: string, mat: string): Soup { const k = `${rig}/${mat}`; let s = this.soups.get(k); if (!s) this.soups.set(k, s = { pos: [], nor: [], uv: [], col: [], joint: [], weight: [], index: [] }); return s; }

  /** Puts the face on `head` and `jaw` of a rig. step 1 = all of it, 3 = every third row and column. */
  face(rig: 'close' | 'body', step = 1, at = new THREE.Vector3(), size = 1): this {
    const o = this.scene.getObjectByName('face') as THREE.Mesh, { cols, cut, v } = o.userData as { cols: number; cut: number; v: number[] }, p = places(o, o.geometry), jaw = o.geometry.getAttribute('_jaw'), names = this.rigs[rig].map(b => b[0]), head = names.indexOf('head'), low = names.indexOf('jaw'), rows: number[] = [], columns: number[] = [];
    for (let i = 0, from = 0; i < v.length; i++) { if (i > 0 && v[i] === v[i - 1]) from = i; const edge = i === v.length - 1 || v[i] === v[i + 1]; if (edge || (i - from) % step === 0) rows.push(i); } for (let c = 0; c < cols; c += step) columns.push(c); if (columns[columns.length - 1] !== cols - 1) columns.push(cols - 1);
    const s = this.soup(rig, 'skin'), base = s.pos.length / 3, C = columns.length, pos: number[] = [], idx: number[] = [];
    for (const r of rows) for (const c of columns) { const i = r * cols + c, w = jaw.getX(i); pos.push(p[i * 3] * size + at.x, p[i * 3 + 1] * size + at.y, p[i * 3 + 2] * size + at.z); s.uv.push(c / (cols - 1), v[r]); s.col.push(1, 1, 1); s.joint.push(head, low, 0, 0); s.weight.push(1 - w, w, 0, 0); }
    // Between the two lips there is nothing: that is the mouth.
    for (let r = 0; r + 1 < rows.length; r++) if (rows[r] !== cut) for (let c = 0; c + 1 < C; c++) { const a = r * C + c, q = [a, a + C, a + C + 1, a, a + C + 1, a + 1]; for (let t = 0; t < 6; t += 3) if (area(pos, q[t], q[t + 1], q[t + 2]) > 1e-10) idx.push(q[t], q[t + 1], q[t + 2]); }
    s.pos.push(...pos); s.nor.push(...normals(pos, idx)); for (const i of idx) s.index.push(i + base); return this;
  }
  /** All parts of a rig that the file holds, and the mirrored ones twice. */
  parts(rig: 'close' | 'body'): this {
    const names = this.rigs[rig].map(b => b[0]); this.scene.traverse(o => {
      const u = o.userData as { rig?: string; mat?: string; mirror?: boolean; joint?: number }; if (u.rig !== rig || !(o as THREE.Mesh).isMesh) return; const g = (o as THREE.Mesh).geometry, p = places(o, g), t = g.getAttribute('_tint'), uv = g.attributes.uv, J = g.attributes.skinIndex, W = g.attributes.skinWeight, s = this.soup(rig, u.mat!), ix = Array.from(g.index!.array);
      for (const flip of u.mirror ? [false, true] : [false]) {
        const base = s.pos.length / 3, q = Array.from(p), to = (j: number) => flip ? names.indexOf(other(names[j])) : j, tri = ix.slice(); if (flip) { for (let i = 0; i < q.length; i += 3) q[i] = -q[i]; for (let i = 0; i < tri.length; i += 3) [tri[i + 1], tri[i + 2]] = [tri[i + 2], tri[i + 1]]; }
        s.nor.push(...normals(q, tri)); for (const v of q) s.pos.push(v); for (const i of tri) s.index.push(i + base);
        for (let i = 0; i < p.length / 3; i++) { s.uv.push(uv.getX(i), uv.getY(i)); s.col.push(t.getX(i) ** 2, t.getY(i) ** 2, t.getZ(i) ** 2); if (u.joint !== undefined) { s.joint.push(to(u.joint), 0, 0, 0); s.weight.push(1, 0, 0, 0); } else { s.joint.push(to(J.getX(i)), to(J.getY(i)), to(J.getZ(i)), to(J.getW(i))); s.weight.push(W.getX(i), W.getY(i), W.getZ(i), W.getW(i)); } }
      }
    }); return this;
  }
  /** Cloth, hair or thread made here: a grid of points, each hung on one bone or between two. */
  sheet(rig: 'close' | 'body', mat: string, rows: number, cols: number, f: (u: number, v: number) => { p: [number, number, number]; uv: [number, number]; on: [string, number][]; tint?: number }): this {
    const s = this.soup(rig, mat), names = this.rigs[rig].map(b => b[0]), base = s.pos.length / 3, pos: number[] = [], idx: number[] = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const o = f(c / (cols - 1), r / (rows - 1)), k = o.tint ?? 1, sum = o.on.reduce((a, b) => a + b[1], 0) || 1; pos.push(...o.p); s.uv.push(...o.uv); s.col.push(k, k, k); for (let i = 0; i < 4; i++) { s.joint.push(o.on[i] ? Math.max(0, names.indexOf(o.on[i][0])) : 0); s.weight.push(o.on[i] ? o.on[i][1] / sum : 0); } if (r + 1 < rows && c + 1 < cols) { const a = r * cols + c; idx.push(a, a + cols, a + cols + 1, a, a + cols + 1, a + 1); } }
    for (const v of pos) s.pos.push(v); s.nor.push(...normals(pos, idx)); for (const i of idx) s.index.push(i + base); return this;
  }
  /** A new one of them: its own bones, everything else shared. `mats` = how the see-through parts are drawn. */
  figure(rig: 'close' | 'body', mats: Record<string, THREE.Material> = {}): Figure {
    const root = new THREE.Group(), bones: Bones = {}, rest: Figure['rest'] = {}, list: THREE.Bone[] = [], world = new Map(this.rigs[rig].map(b => [b[0], b])), meshes: THREE.SkinnedMesh[] = [];
    for (const [name, parent, x, y, z] of this.rigs[rig]) { const b = new THREE.Bone(), p = world.get(parent); b.name = name; b.position.set(x - (p?.[2] ?? 0), y - (p?.[3] ?? 0), z - (p?.[4] ?? 0)); rest[name] = b.position.clone(); (p ? bones[parent] : root).add(b); bones[name] = b; list.push(b); }
    root.updateMatrixWorld(true); const skeleton = new THREE.Skeleton(list);
    for (const [k, s] of this.soups) {
      const [r, mat] = k.split('/'); if (r !== rig) continue; let g = this.geometries.get(k); if (!g) { g = new THREE.BufferGeometry(); const f = (n: string, a: number[], c: number) => g!.setAttribute(n, new THREE.BufferAttribute(new Float32Array(a), c)); f('position', s.pos, 3); f('normal', s.nor, 3); f('uv', s.uv, 2); f('color', s.col, 3); f('skinWeight', s.weight, 4); g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(s.joint), 4)); g.setIndex(s.index); this.geometries.set(k, g); }
      const m = new THREE.SkinnedMesh(g, mat === 'skin' ? this.skin : mats[mat]); m.name = mat; m.bind(skeleton, new THREE.Matrix4()); m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.1, 0), 3.4); root.add(m); meshes.push(m);
    } return { root, bones, rest, meshes };
  }
  /** After the last figure has been asked for once: the lists the geometry was built from are not needed again. */
  done(): this { for (const s of this.soups.values()) for (const k of Object.keys(s) as (keyof Soup)[]) s[k] = []; return this; }
}
function area(p: number[], a: number, b: number, c: number) { a *= 3; b *= 3; c *= 3; const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2]; return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2; }

// ---------- limbs ----------
const V = () => new THREE.Vector3(), _a = V(), _b = V(), _c = V(), _d = V(), _e = V(), _m = V(), _q = new THREE.Quaternion(), _p = new THREE.Quaternion();
/** Turns a bone so that its child points along `to` (world). */
export function aim(b: THREE.Object3D, child: THREE.Object3D, to: THREE.Vector3) { b.parent!.getWorldQuaternion(_p).invert(); _q.setFromUnitVectors(_d.copy(child.position).normalize(), _e.copy(to).normalize().applyQuaternion(_p)); b.quaternion.copy(_q); b.updateWorldMatrix(false, false); }
/** Two bones to a place, with the joint between them on the side of `out` (all world). */
export function reach(a: THREE.Object3D, b: THREE.Object3D, c: THREE.Object3D, to: THREE.Vector3, out: THREE.Vector3) {
  a.parent!.updateWorldMatrix(true, false); a.getWorldPosition(_a); const l1 = b.position.length(), l2 = c.position.length(), d = clamp(_b.subVectors(to, _a).length(), Math.abs(l1 - l2) + 0.02, l1 + l2 - 0.005); _b.normalize(); const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), y = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  _c.copy(out).addScaledVector(_b, -out.dot(_b)).normalize().multiplyScalar(y).addScaledVector(_b, x); _m.copy(_c); aim(a, b, _c); aim(b, c, _m.negate().addScaledVector(_b, d));
}


// ---------- see-through things, painted here so that they cost no download ----------
function paint(w: number, h: number, f: (x: number, y: number) => [number, number]): THREE.DataTexture {
  const d = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [v, a] = f(x, y), i = (y * w + x) * 4; d[i] = d[i + 1] = d[i + 2] = clamp(v, 0, 1) * 255; d[i + 3] = clamp(a, 0, 1) * 255; }
  const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
}
/** Smooth noise that repeats after n cells. */
function lumps(n: number, s: number) { const v = Float64Array.from({ length: n * n }, (_, i) => luck(i + s * 131)); return (x: number, y: number) => { x = (x % 1 + 1) % 1 * n; y = (y % 1 + 1) % 1 * n; const i = Math.floor(x), j = Math.floor(y), a = smooth(0, 1, x - i), b = smooth(0, 1, y - j), p = (j % n) * n, q = ((j + 1) % n) * n, l = i % n, r = (i + 1) % n; return (v[p + l] * (1 - a) + v[p + r] * a) * (1 - b) + (v[q + l] * (1 - a) + v[q + r] * a) * b; }; }
/** Painted on the first call, then the same one for everybody. */
const once = <T>(make: () => T) => { let made: T | undefined; return () => made ??= make(); };
/** Old gauze: threads both ways, moth holes, and rags towards v = 1. */
export const gauze = once(() => {
  const a = lumps(7, 1), b = lumps(23, 2), c = lumps(61, 3), long = Float64Array.from({ length: 256 }, (_, x) => 0.30 * a(x / 256, 0.3)), short = Float64Array.from({ length: 256 }, (_, x) => 0.10 * b(x / 256, 0.7)); // the hem depends on the column alone
  return paint(256, 256, (x, y) => { const u = x / 256, v = y / 256, m = a(u, v), thread = 0.62 + 0.2 * Math.sin(x * 1.57 + 3 * m) + 0.2 * Math.sin(y * 1.57), n = m * 0.5 + b(u, v) * 0.35 + c(u, v) * 0.15, hole = smooth(0.30, 0.36, n), rag = smooth(0, 0.05, 1 - v - long[x] - short[x]); return [0.55 + 0.45 * n, thread * (0.45 + 0.75 * n) * hole * rag]; });
});
/** Hair stuck together, thinner and thinner towards v = 1. */
export const hair = once(() => {
  const W = 128, H = 256, s = Array.from({ length: 46 }, (_, i) => [luck(i), 0.006 + 0.016 * luck(i + 50), 0.35 + 0.75 * luck(i + 99), luck(i + 150) * 6, luck(i + 200)]), A = new Float64Array(W), K = new Float64Array(W); let row = -1;
  return paint(W, H, (x, y) => {
    // A row at a time, and of each strand only the few pixels it is wide: every strand asked at every pixel held up the start.
    if (y !== row) {
      row = y; A.fill(0); K.fill(0); const v = y / H; for (const [at, w, len, p, tone] of s) {
        const f = 1 - v / len; if (f <= 0) continue; const bend = 0.035 * Math.sin(v * 7 + p), curl = 0.012 * Math.sin(v * 23 + p), half = w * (0.35 + 0.65 * f), mid = (at + bend + curl) * W;
        for (let i = Math.floor(mid - half * W) - 1, to = Math.ceil(mid + half * W) + 1; i <= to; i++) { const j = (i % W + W) % W, d = Math.abs(((j / W - at - bend - curl + 1.5) % 1) - 0.5) / half; if (d < 1) { A[j] = Math.max(A[j], 1 - d * d * 0.6); K[j] = Math.max(K[j], (1 - d) * (0.4 + 0.6 * tone)); } }
      }
    }
    return [0.25 + 0.75 * K[x], A[x]];
  });
});
export const veilOf = (color: number, map: THREE.Texture, opacity = 1) => new THREE.MeshStandardMaterial({ color, map, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, roughness: 0.95, metalness: 0, vertexColors: true });
export const hairOf = (color: number, map: THREE.Texture, roughness = 0.35) => new THREE.MeshStandardMaterial({ color, map, alphaTest: 0.42, side: THREE.DoubleSide, roughness, metalness: 0, vertexColors: true });

/** Ink in water: what a face leaves behind when it is pulled out of the picture. Camera space, one draw call, a pure function of `k` (0..1) and the seed. */
export class Ink {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; private n: number;
  constructor(n = 34) {
    this.n = n; const g = new THREE.BufferGeometry(), idx: number[] = [], uv: number[] = []; for (let i = 0; i < n; i++) { const a = i * 4; idx.push(a, a + 1, a + 2, a, a + 2, a + 3); uv.push(0, 0, 1, 0, 1, 1, 0, 1); } g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 12), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2)); g.setIndex(idx);
    const a = lumps(5, 9), b = lumps(13, 11); this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x020203, map: paint(64, 64, (x, y) => { const d = Math.hypot(x - 31.5, y - 31.5) / 32, m = a(x / 64, y / 64) * 0.6 + b(x / 64, y / 64) * 0.4; return [1, smooth(1, 0.1, d + (m - 0.5) * 0.9) * smooth(1, 0.82, d)]; }), transparent: true, opacity: 0.9, depthWrite: false, fog: false, side: THREE.DoubleSide, forceSinglePass: true })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; this.mesh.visible = false;
  }
  /** Around (x, y, -d), thrown outwards and back from the lens. */
  at(k: number, seed: number, x: number, y: number, d: number) {
    this.mesh.visible = k > 0 && k < 1; if (!this.mesh.visible) return; const p = this.mesh.geometry.attributes.position as THREE.BufferAttribute, out = 1 - (1 - k) ** 3; this.mesh.material.opacity = 0.95 * smooth(0, 0.12, k) * (1 - smooth(0.62, 1, k));
    for (let i = 0; i < this.n; i++) { const s = i + seed * 7.3, a = luck(s) * 6.283, r = Math.sqrt(luck(s + 40)) * 0.10 + out * (0.08 + 0.34 * luck(s + 80)), size = (0.05 + 0.10 * luck(s + 120)) * (0.6 + 1.7 * out), z = -d - 0.10 * luck(s + 160) - out * 0.35 * luck(s + 200), turn = luck(s + 240) * 6.283 + k * 2.4 * (luck(s + 280) - 0.5), cx = x + Math.cos(a) * r, cy = y + Math.sin(a) * r * 1.15 + out * 0.05; for (let q = 0; q < 4; q++) { const b = turn + q * 1.5708; p.setXYZ(i * 4 + q, cx + Math.cos(b) * size, cy + Math.sin(b) * size, z); } } p.needsUpdate = true;
  }
}
