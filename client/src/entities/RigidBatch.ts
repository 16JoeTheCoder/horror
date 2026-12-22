// A BatchedMesh whose instances follow Object3D nodes. Every rigid part of every character or monster is one
// instance: one draw call per pass, culled per part and per camera (fire shadow faces included).
// It leans on private fields of three 0.170's BatchedMesh, which package-lock pins.
import * as THREE from 'three';
import { partMaterial } from './partMaterial';

interface GeoInfo { start: number; count: number }
interface Internals {
  _instanceInfo: { geometryIndex: number }[]; _geometryInfo: GeoInfo[];
  _matricesTexture: THREE.DataTexture; _indirectTexture: THREE.DataTexture; _colorsTexture: THREE.DataTexture | null;
  _multiDrawCounts: Int32Array; _multiDrawStarts: Int32Array; _multiDrawCount: number;
}
const _m = new THREE.Matrix4(), _frustum = new THREE.Frustum(), _white = new THREE.Color(1, 1, 1);

export class RigidBatch extends THREE.BatchedMesh {
  /** Set after nodes moved. The next pass that draws this batch copies their matrixWorld once. */
  dirty = true;
  /** Where the last main pass looked from. The lurker's face needs to know. */
  readonly viewer = new THREE.Vector3(); viewed = false;
  /** Instances further than this from the last main camera cast no shadow. */
  shadowRange = Infinity;
  /** Instances further than this from the campfire stay out of its shadow map, which is up to six passes (camera.userData.hearth). */
  hearthRange = Infinity;
  /** Bodies move, so a shadow map that is drawn once and kept (camera.userData.still) leaves them out. */
  moves = true;
  private nodes: (THREE.Object3D | null)[] = [];
  private shown: Uint8Array; private world: Float32Array;       // sphere per instance: x y z r
  private ids = new Map<string, number>();
  private spheres: THREE.Sphere[] = [];
  private get p() { return this as unknown as Internals; }

  constructor(instances: number, vertices: number, material = partMaterial()) {
    super(instances, vertices, vertices * 3, material);
    this.frustumCulled = false; this.sortObjects = false; this.castShadow = this.receiveShadow = true;
    this.matrixAutoUpdate = false; this.matrixWorldAutoUpdate = false;
    this.shown = new Uint8Array(instances); this.world = new Float32Array(instances * 4);
    // Own depth materials: three's shared ones would swap programs on every step between batched and plain casters.
    this.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); this.customDistanceMaterial = new THREE.MeshDistanceMaterial();
    // A degenerate triangle fixes the buffer layout, so programs compile while the batch is still empty.
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(9).fill(1), 3));
    this.geometryId(g); const id = this.addInstance(0); this.setColorAt(id, _white); this.nodes[id] = null;
  }

  /** Registers a geometry once per uuid. Without `aPaint` it is white and takes its look from the instance. */
  geometryId(src: THREE.BufferGeometry): number {
    let id = this.ids.get(src.uuid); if (id !== undefined) return id;
    const n = src.attributes.position.count, g = new THREE.BufferGeometry(), copy = (name: string, size: number, fill: number) => {
      const a = src.attributes[name], out = new Float32Array(n * size).fill(fill); if (a) for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) out[i * size + k] = a.getComponent(i, k);
      g.setAttribute(name, new THREE.BufferAttribute(out, size));
    };
    if (!src.attributes.normal) src.computeVertexNormals();
    copy('position', 3, 0); copy('normal', 3, 0); copy('aPaint', 4, 1);
    const index = src.index ? Array.from(src.index.array) : Array.from({ length: n }, (_, i) => i); g.setIndex(index);
    if (this.unusedVertexCount < n || this.unusedIndexCount < index.length) {
      const b = this as unknown as { _maxVertexCount: number; _maxIndexCount: number };
      this.setGeometrySize(b._maxVertexCount * 2 + n, b._maxIndexCount * 2 + index.length);
    }
    id = this.addGeometry(g); g.computeBoundingSphere(); this.spheres[id] = g.boundingSphere!.clone(); this.ids.set(src.uuid, id); return id;
  }

  /** finish 0 = use the paint baked into the geometry, tinted by `color`. */
  attachNode(node: THREE.Object3D, geometry: number, color: THREE.Color, finish: number): number {
    if (this.instanceCount >= this.maxInstanceCount) {
      const n = this.maxInstanceCount * 2; this.setInstanceCount(n);
      const s = new Uint8Array(n), w = new Float32Array(n * 4); s.set(this.shown); w.set(this.world); this.shown = s; this.world = w;
    }
    const id = this.addInstance(geometry); this.paint(id, color, finish); this.nodes[id] = node; this.shown[id] = 1; this.dirty = true; return id;
  }
  paint(id: number, color: THREE.Color, finish: number) { this.setColorAt(id, color); this.p._colorsTexture!.image.data[id * 4 + 3] = finish; }
  show(id: number, on: boolean) { if (this.shown[id] !== +on) { this.shown[id] = +on; this.dirty = true; } }
  /** Draws the instance at another node from now on (a severed limb changes hands). */
  follow(id: number, node: THREE.Object3D) { this.nodes[id] = node; this.dirty = true; }
  drop(id: number) { this.nodes[id] = null; this.shown[id] = 0; this.deleteInstance(id); }

  private flush() {
    this.dirty = false; const p = this.p, info = p._instanceInfo, out = p._matricesTexture.image.data as unknown as Float32Array;
    for (let i = 0; i < info.length; i++) {
      const n = this.nodes[i]; if (!n || !this.shown[i]) continue;
      const e = n.matrixWorld.elements, s = this.spheres[info[i].geometryIndex], c = s.center, o = i * 4;
      for (let k = 0, j = i * 16; k < 16; k++) out[j + k] = e[k];
      this.world[o] = e[0] * c.x + e[4] * c.y + e[8] * c.z + e[12]; this.world[o + 1] = e[1] * c.x + e[5] * c.y + e[9] * c.z + e[13]; this.world[o + 2] = e[2] * c.x + e[6] * c.y + e[10] * c.z + e[14];
      this.world[o + 3] = s.radius * Math.sqrt(Math.max(e[0] * e[0] + e[1] * e[1] + e[2] * e[2], e[4] * e[4] + e[5] * e[5] + e[6] * e[6], e[8] * e[8] + e[9] * e[9] + e[10] * e[10]));
    }
    p._matricesTexture.needsUpdate = true;
  }

  // Called for the main pass, and by onBeforeShadow for every shadow camera.
  override onBeforeRender = (renderer: THREE.WebGLRenderer, scene: unknown, camera: THREE.Camera, geometry: THREE.BufferGeometry) => {
    if (this.moves && camera.userData.still) { this.p._multiDrawCount = 0; return; }
    if (this.dirty) this.flush(); if (scene) { this.viewer.setFromMatrixPosition(camera.matrixWorld); this.viewed = true; }
    const p = this.p, info = p._instanceInfo, geo = p._geometryInfo, starts = p._multiDrawStarts, counts = p._multiDrawCounts, order = p._indirectTexture.image.data as unknown as Uint32Array;
    const bytes = geometry.index!.array.BYTES_PER_ELEMENT, w = this.world, planes = _frustum.setFromProjectionMatrix(_m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), renderer.coordinateSystem).planes;
    const e = this.viewer, far = scene || !this.viewed ? Infinity : this.shadowRange * this.shadowRange; let n = 0;
    // The face that looks up only darkens treetops, and the one that looks down sees no further than its own ring.
    const c = camera.matrixWorld.elements, hearth = this.hearthRange < Infinity && camera.userData.hearth; let reach = Infinity; if (hearth) { reach = c[9] < -0.9 ? 0 : c[9] > 0.9 ? 1.5 : this.hearthRange; reach *= reach; }
    next: for (let i = 1; i < info.length; i++) {
      if (!this.shown[i] || !this.nodes[i]) continue; const o = i * 4, x = w[o], y = w[o + 1], z = w[o + 2], r = -w[o + 3];
      if (far !== Infinity && (x - e.x) * (x - e.x) + (z - e.z) * (z - e.z) > far) continue;
      if (reach !== Infinity && (x - c[12]) * (x - c[12]) + (z - c[14]) * (z - c[14]) > reach) continue;
      for (let k = 0; k < 6; k++) { const q = planes[k], v = q.normal; if (v.x * x + v.y * y + v.z * z + q.constant < r) continue next; }
      const g = geo[info[i].geometryIndex]; starts[n] = g.start * bytes; counts[n] = g.count; order[n++] = i;
    }
    p._indirectTexture.needsUpdate = true; p._multiDrawCount = n;
  };

  override dispose(): this {
    (this.customDepthMaterial as THREE.Material).dispose(); (this.customDistanceMaterial as THREE.Material).dispose();
    this.removeFromParent(); this.nodes.length = 0; super.dispose(); return this;
  }
}
