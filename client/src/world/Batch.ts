// Many pieces that stand still, one draw call: a BatchedMesh that leaves out what the camera cannot see, piece by piece, and
// what is too far away to matter. The world of a big map is made of these: ground, stones, walls, things.
import * as THREE from 'three';

const _cam = new THREE.PerspectiveCamera(), _white = new THREE.Color(1, 1, 1), _one = new THREE.Matrix4();
type Internals = { _multiDrawCount: number; _colorsTexture: THREE.DataTexture; _matricesTexture: THREE.DataTexture };
export interface BatchOptions { name: string; /** Metres after which the main camera sees none of it. */ far?: number; cast?: boolean; receive?: boolean; /** Colour and roof per instance. */ tint?: boolean }
export interface Piece { g: THREE.BufferGeometry | number; at?: THREE.Matrix4; tint?: THREE.Color; /** 1 = under the sky, 0 = under a roof. Materials of textures/kit.ts read it. */ open?: number }

/** The same view, cut off at `far` metres: what haze hides anyway is not drawn. */
export function shortened(c: THREE.Camera, far: number): THREE.Camera {
  const e = _cam.projectionMatrix.copy(c.projectionMatrix).elements, near = e[14] / (e[10] - 1); if (e[11] !== -1) return c;
  e[10] = -(far + near) / (far - near); e[14] = -2 * far * near / (far - near); _cam.matrixWorldInverse.copy(c.matrixWorldInverse); return _cam;
}

export class Batch {
  readonly mesh: THREE.BatchedMesh; readonly ids: number[] = []; far: number;
  private static farScale = 1;
  /** Factor on every finite `far`, of standing batches too (QualitySpec.farScale). Shadow passes are not shortened. */
  static setFarScale(scale: number) { Batch.farScale = scale; }
  /** Low and Very low presets (farScale below 0.9): every solid trunk stays, crowns and undergrowth are thinned. */
  static lowDetail() { return Batch.farScale < 0.9; }
  /** Shared shapes first, then the pieces: a piece names its shape by index or brings its own, which is freed here. */
  constructor(material: THREE.Material, shapes: readonly THREE.BufferGeometry[], pieces: readonly Piece[], o: BatchOptions) {
    const own = pieces.map(p => p.g).filter(g => typeof g !== 'number'), all = [...shapes, ...own], count = (g: THREE.BufferGeometry) => g.attributes.position.count;
    const m = this.mesh = new THREE.BatchedMesh(Math.max(1, pieces.length), Math.max(3, all.reduce((n, g) => n + count(g), 0)), 0, material);
    m.name = o.name; m.sortObjects = false; m.frustumCulled = false; m.matrixAutoUpdate = false; m.castShadow = !!o.cast; m.receiveShadow = o.receive !== false; this.far = o.far ?? Infinity;
    // The BatchedMesh takes over a sphere that is there, stale or not, and culls by it: make each one afresh.
    for (const g of all) { g.computeBoundingBox(); g.computeBoundingSphere(); }
    const known = shapes.map(g => m.addGeometry(g));
    for (const p of pieces) { const id = m.addInstance(typeof p.g === 'number' ? known[p.g] : m.addGeometry(p.g)); this.ids.push(id); m.setMatrixAt(id, p.at ?? _one); if (o.tint) this.paint(id, p.tint ?? _white, p.open ?? 1); }
    for (const g of own) g.dispose();
    const cull = m.onBeforeRender; m.onBeforeRender = (r, s, c, g, mat, group) => cull.call(m, r, s, s && this.far < Infinity ? shortened(c, this.far * Batch.farScale) as THREE.PerspectiveCamera : c, g, mat, group);
    if (o.cast) { m.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); m.customDistanceMaterial = new THREE.MeshDistanceMaterial(); }
  }
  paint(id: number, c: THREE.Color, open: number) { this.mesh.setColorAt(id, c); const t = (this.mesh as unknown as Internals)._colorsTexture; t.image.data[id * 4 + 3] = open; t.needsUpdate = true; }
  /** Leaves the whole batch out of the pass that is about to draw it. Call it from onBeforeRender or onBeforeShadow. */
  static skip(m: THREE.BatchedMesh) { (m as unknown as Internals)._multiDrawCount = 0; }
  dispose() { const m = this.mesh; m.removeFromParent(); (m.customDepthMaterial as THREE.Material | undefined)?.dispose(); (m.customDistanceMaterial as THREE.Material | undefined)?.dispose(); m.dispose(); }
}
