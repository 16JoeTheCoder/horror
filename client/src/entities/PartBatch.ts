// Draws every rigid mesh below its adopted roots in one call per pass. The meshes stay in the scene graph,
// because animation, clones, ragdolls and dismemberment live there, but on a layer no camera looks at.
// Object3D.copy keeps that layer: a clone stays invisible until its own root is adopted.
import * as THREE from 'three';
import { RIM, paintOf } from './partMaterial';
import { RigidBatch } from './RigidBatch';
import { tileOf } from './SkinTiles';

const SOURCE_LAYER = 31, KEEP_FRAMES = 120;
interface Slot { mesh: THREE.Mesh; id: number; geometry: THREE.BufferGeometry; material: THREE.Material; seen: number; rim: number }
const _c = new THREE.Color();

export class PartBatch {
  readonly batch = new RigidBatch(512, 40000);
  private roots: THREE.Object3D[] = [];
  private slots = new Map<THREE.Object3D, Slot>(); private list: Slot[] = [];
  private frame = 0;

  constructor(private scene: THREE.Object3D) { this.batch.name = 'parts'; scene.add(this.batch); }

  adopt(root: THREE.Object3D) { if (!this.roots.includes(root)) this.roots.push(root); }
  /** Meshes go back to being drawn by the renderer, if they are still in the scene. */
  release(root: THREE.Object3D) {
    const i = this.roots.indexOf(root); if (i >= 0) this.roots.splice(i, 1);
    root.traverse(o => { const s = this.slots.get(o); if (s) this.free(s); o.layers.mask === 1 << SOURCE_LAYER && o.layers.set(0); });
  }

  update() {
    this.frame++;
    for (let i = 0; i < this.roots.length; i++) if (this.reaches(this.roots[i])) this.walk(this.roots[i], 0);
    for (let i = this.list.length - 1; i >= 0; i--) { const s = this.list[i], on = s.seen === this.frame; this.batch.show(s.id, on); if (!on && this.frame - s.seen > KEEP_FRAMES) this.free(s); }
    this.batch.dirty = true;
  }

  /** Multiplies the paint of one mesh that brings its own (wear on a cart, a breathing glow). Kept for as long as the mesh lives. */
  tint(m: THREE.Mesh, c: THREE.Color) { if (!m.userData.tint?.isColor) m.userData.tint = new THREE.Color(); m.userData.tint.copy(c); // a cloned node only has its JSON
    const s = this.slots.get(m); if (s) this.batch.paint(s.id, c, 0); }

  /** In our scene, with nothing hidden on the way up. */
  private reaches(o: THREE.Object3D | null): boolean { for (; o; o = o.parent) { if (!o.visible) return false; if (o === this.scene) return true; } return false; }
  /** rim: `userData.rim` of the nearest one above that has it, the colour a squad member is outlined in (Avatar.ts). */
  private walk(o: THREE.Object3D, rim: number) {
    if (!o.visible) return; rim = o.userData.rim ?? rim;
    if ((o as THREE.Mesh).isMesh) this.touch(o as THREE.Mesh, rim);
    const c = o.children; for (let i = 0; i < c.length; i++) this.walk(c[i], rim);
  }
  private touch(m: THREE.Mesh, rim: number) {
    let s = this.slots.get(m); const mat = m.material as THREE.Material;
    if (!s) {
      // Rings, flashes and other see-through or unlit helpers are not body parts.
      if (Array.isArray(mat) || mat.transparent || !(mat as THREE.MeshStandardMaterial).isMeshStandardMaterial || (m as THREE.InstancedMesh).isInstancedMesh) return;
      m.layers.set(SOURCE_LAYER); const finish = this.look(m, mat, rim);
      s = { mesh: m, id: this.batch.attachNode(m, this.shape(m, mat), _c, finish), geometry: m.geometry, material: mat, seen: 0, rim }; this.slots.set(m, s); this.list.push(s);
    } else if (s.geometry !== m.geometry || s.material !== mat || s.rim !== rim) {
      const finish = this.look(m, mat, rim); s.rim = rim;
      this.batch.setGeometryIdAt(s.id, this.shape(m, mat)); this.batch.paint(s.id, _c, finish); s.geometry = m.geometry; s.material = mat;
    }
    s.seen = this.frame;
  }
  private shape(m: THREE.Mesh, mat: THREE.Material) { return this.batch.geometryId(m.geometry, m.geometry.attributes.aPaint ? 0 : tileOf(mat)); }
  /** Fills _c. A geometry that brings its own paint (Weapons.ts) is drawn as it is. */
  private look(m: THREE.Mesh, mat: THREE.Material, rim: number) { if (m.geometry.attributes.aPaint) { if (m.userData.tint?.isColor) _c.copy(m.userData.tint); else _c.setScalar(1); return 0; } return paintOf(mat, m.name + '/' + (m.parent?.name ?? ''), _c) + rim * RIM; }
  private free(s: Slot) { this.slots.delete(s.mesh); const i = this.list.indexOf(s); this.list[i] = this.list[this.list.length - 1]; this.list.pop(); this.batch.drop(s.id); }

  dispose() { while (this.roots.length) this.release(this.roots[0]); this.batch.dispose(); this.slots.clear(); this.list.length = 0; }
}
