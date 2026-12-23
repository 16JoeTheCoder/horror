// What is left of a place on an old tape: the ground, the trunks, the walls. Built once per tape from the WorldInit of the match, only
// as far as the picture reaches, in at most seven draw calls. It also knows what stands between two points, so that a camera can be put up.
import * as THREE from 'three';
import design from '../../../shared/game_design.json';
import type { BreakableSnap, StructureSnap, Vec3, WorldInit } from '../../../shared/protocol';
import { heightAt } from '../world/terrain';

const CELLS = 72, REACH = 34, MOST = 260;
interface Box { x: number; y: number; z: number; q: THREE.Quaternion; back: THREE.Quaternion; half: Vec3; r: number }
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _c = new THREE.Color(), UP = new THREE.Vector3(0, 1, 0);
const hash = (x: number, z: number) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };

export class Stage {
  readonly root = new THREE.Group();
  /** The campfire of the map, if it burns within reach. */
  readonly fire: THREE.Vector3 | null = null;
  private boxes: Box[] = []; private trunks: { x: number; z: number; r: number; top: number }[] = []; private made: { dispose(): void }[] = [];

  /** x, z: middle of what happens. spread: how far it wanders from there. */
  constructor(private w: WorldInit, x: number, z: number, spread: number, broken: readonly BreakableSnap[], built: readonly StructureSnap[]) {
    const R = REACH + spread, near = (p: Vec3, more = 0) => Math.hypot(p[0] - x, p[2] - z) < R + more; this.ground(x, z, R + 6);
    const box = (p: Vec3, half: Vec3, q: THREE.Quaternion) => { this.boxes.push({ x: p[0], y: p[1], z: p[2], q, back: q.clone().invert(), half, r: Math.hypot(...half) }); }, turn = (yaw: number) => new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    for (const s of w.solids) if (s.shape === 'box' && near(s.p, Math.max(s.half[0], s.half[2]))) box(s.p, s.half, new THREE.Quaternion().fromArray(s.q));
    for (const r of w.rocks) if ((r.kind === 'box' || r.kind === 'log') && near(r.p)) box(r.p, r.half, turn(r.yaw));
    for (const b of w.breakables) { const now = broken.find(k => k.id === b.id); if (/^(door|support|shutter|drum|fusebox)$/.test(b.kind) && near(b.p) && !(now && (now.hp <= 0 || (b.kind === 'door' || b.kind === 'shutter') && now.on))) box([b.p[0], b.p[1] + b.half[1], b.p[2]], b.half, turn(b.yaw)); }
    for (const s of built) { const half = design.buildables[s.kind].half as Vec3; if (near(s.p)) box([s.p[0], s.p[1] + half[1], s.p[2]], half, turn(s.yaw)); }
    const wood = this.keep(new THREE.MeshLambertMaterial({ color: 0xffffff })), cube = this.keep(new THREE.BoxGeometry(2, 2, 2));
    this.many(cube, wood, this.boxes, (b, i) => { _p.set(b.x, b.y, b.z); _q.copy(b.q); _s.fromArray(b.half); const k = 0.10 + 0.05 * hash(i, 3); _c.setRGB(k, k * 0.86, k * 0.68); });
    const trees = w.trees.filter(t => near(t.p)).sort((a, b) => Math.hypot(a.p[0] - x, a.p[2] - z) - Math.hypot(b.p[0] - x, b.p[2] - z)).slice(0, MOST), bark = this.keep(new THREE.MeshLambertMaterial({ color: 0xffffff }));
    for (const t of trees) this.trunks.push({ x: t.p[0], z: t.p[2], r: t.r, top: t.p[1] + t.h });
    const trunk = this.keep(new THREE.CylinderGeometry(0.45, 1, 1, 7, 1, true)), crown = this.keep(new THREE.ConeGeometry(1, 1, 7, 1, true)); trunk.translate(0, 0.5, 0); crown.translate(0, 0.5, 0);
    this.many(trunk, bark, trees, t => { _p.set(t.p[0], t.p[1] - 0.3, t.p[2]); _q.identity(); _s.set(t.r, t.h, t.r); const k = 0.055 + 0.03 * hash(t.p[0], t.p[2]); _c.setRGB(k, k * 0.84, k * 0.7); });
    this.many(crown, bark, trees, t => { const h = hash(t.p[2], t.p[0]); _p.set(t.p[0], t.p[1] + t.h * (0.42 + 0.1 * h), t.p[2]); _q.setFromAxisAngle(UP, h * 6); _s.set(t.h * 0.19, t.h * 0.62, t.h * 0.19); _c.setRGB(0.018, 0.026, 0.017); });
    this.many(this.keep(new THREE.IcosahedronGeometry(1, 1)), wood, w.rocks.filter(r => r.kind === 'ball' && near(r.p)), r => { _p.fromArray(r.p); _q.setFromAxisAngle(UP, r.yaw); _s.fromArray(r.half); _c.setRGB(0.075, 0.078, 0.085); });
    this.many(this.keep(new THREE.ConeGeometry(Math.SQRT2, 1, 4, 1, true)).rotateY(Math.PI / 4).translate(0, 0.5, 0), wood, w.rocks.filter(r => r.kind === 'tent' && near(r.p)), r => { _p.fromArray(r.p); _q.setFromAxisAngle(UP, r.yaw); _s.fromArray(r.half); _c.setRGB(0.13, 0.10, 0.06); });
    const f = w.landmarks.find(l => l.key.startsWith('campfire') && near(l.p)); if (f) this.fire = new THREE.Vector3(f.p[0], f.p[1] + 0.9, f.p[2]);
    this.root.traverse(o => { o.matrixAutoUpdate = false; });
  }
  private keep<T extends { dispose(): void }>(o: T): T { this.made.push(o); return o; }
  private many<T>(g: THREE.BufferGeometry, m: THREE.Material, list: readonly T[], place: (t: T, i: number) => void) {
    if (!list.length) return; const o = this.keep(new THREE.InstancedMesh(g, m, list.length)); list.forEach((t, i) => { place(t, i); o.setMatrixAt(i, _m.compose(_p, _q, _s)); o.setColorAt(i, _c); }); o.computeBoundingSphere(); this.root.add(o);
  }
  private ground(x: number, z: number, R: number) {
    const n = CELLS + 1, pos = new Float32Array(n * n * 3), col = new Float32Array(n * n * 3), idx: number[] = [], edge = this.w.map_size / 2 - 0.1;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const o = (j * n + i) * 3, px = THREE.MathUtils.clamp(x + (i / CELLS * 2 - 1) * R, -edge, edge), pz = THREE.MathUtils.clamp(z + (j / CELLS * 2 - 1) * R, -edge, edge), k = 0.030 + 0.035 * hash(i, j) * hash(j * 0.31, i);
      pos[o] = px; pos[o + 1] = heightAt(this.w, px, pz); pos[o + 2] = pz; col[o] = k; col[o + 1] = k * 0.88; col[o + 2] = k * 0.62; if (i < CELLS && j < CELLS) { const a = j * n + i; idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1); }
    }
    const g = this.keep(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals(); this.root.add(new THREE.Mesh(g, this.keep(new THREE.MeshLambertMaterial({ vertexColors: true }))));
  }

  /** Nothing solid at this point, with a hand's breadth to spare. */
  free(x: number, y: number, z: number): boolean {
    if (y < heightAt(this.w, x, z) + 0.12) return false;
    for (const t of this.trunks) if (y < t.top && (t.x - x) * (t.x - x) + (t.z - z) * (t.z - z) < (t.r + 0.1) * (t.r + 0.1)) return false;
    for (const b of this.boxes) { const dx = x - b.x, dy = y - b.y, dz = z - b.z, r = b.r + 0.12; if (dx * dx + dy * dy + dz * dz > r * r) continue; _p.set(dx, dy, dz).applyQuaternion(b.back); if (Math.abs(_p.x) < b.half[0] + 0.12 && Math.abs(_p.y) < b.half[1] + 0.12 && Math.abs(_p.z) < b.half[2] + 0.12) return false; }
    return true;
  }
  /** From a camera to a face. */
  sees(a: THREE.Vector3, b: THREE.Vector3): boolean { const n = Math.ceil(a.distanceTo(b) / 0.22); for (let i = 0; i < n; i++) { const k = i / n; if (!this.free(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k)) return false; } return true; }
  dispose(): void { this.root.removeFromParent(); for (const o of this.made) o.dispose(); this.made.length = this.boxes.length = this.trunks.length = 0; }
}
