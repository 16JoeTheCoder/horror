// CS19: the slung hands. One GLB and one 1024 atlas (albedo, normal, ORM, emissive): worn leather work gloves, wet canvas
// sleeves and an aluminium torch with a warm lens. One mesh, one material, one draw call, one program compiled at boot.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import glbUrl from './gloves.glb?url';
import albedoUrl from './albedo.webp?url';
import normalUrl from './normal.webp?url';
import ormUrl from './orm.webp?url';
import emissiveUrl from './emissive.webp?url';

/** Where the lens sits in the model's own view space, for the torch's point light. */
const LENS = new THREE.Vector3(-0.200, -0.150, -0.615);

export interface FreeHandsState {
  visible: boolean; run: number; crouch: boolean; use: number; bob: number; time: number; roll: number; fear: number;
  swayX: number; swayY: number; light: number;
}

function canvasTexture(r: number, g: number, b: number): THREE.Texture {
  const c = document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d')!;
  x.fillStyle = `rgb(${r} ${g} ${b})`; x.fillRect(0, 0, 1, 1);
  const t = new THREE.Texture(c); t.flipY = false; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error(`could not load ${url}`)); im.src = url; });
}

export class FreeHands {
  readonly root = new THREE.Group();
  readonly mesh: THREE.Mesh;
  private material: THREE.MeshStandardMaterial;
  private albedo = canvasTexture(110, 90, 72); private normal = canvasTexture(128, 128, 255);
  private orm = canvasTexture(255, 178, 10); private emissive = canvasTexture(0, 0, 0);
  private lift = 0; private showK = 0; private shown = false;
  private lensPos = new THREE.Vector3();

  constructor(private scene: THREE.Scene) {
    // Placeholder 1-pixel maps with the final slots present, so BodycamPass.warm compiles this exact program before the match.
    this.albedo.colorSpace = THREE.SRGBColorSpace; this.emissive.colorSpace = THREE.SRGBColorSpace;
    this.material = new THREE.MeshStandardMaterial({
      name: 'hands_free', map: this.albedo, normalMap: this.normal, roughnessMap: this.orm, metalnessMap: this.orm,
      emissiveMap: this.emissive, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0,
      roughness: 1, metalness: 1, side: THREE.DoubleSide,
    });
    this.material.normalScale.set(0.55, 0.55);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1e-4, 0, 0, 0, 1e-4, 0], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
    this.mesh = new THREE.Mesh(g, this.material); this.mesh.name = 'free_hands'; this.mesh.visible = false; this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = true;
    this.root.add(this.mesh); this.root.visible = false; scene.add(this.root);
    void this.load();
  }

  private async load() {
    try {
      const [gltf, a, n, o, e] = await Promise.all([new GLTFLoader().loadAsync(glbUrl), loadImage(albedoUrl), loadImage(normalUrl), loadImage(ormUrl), loadImage(emissiveUrl)]);
      const geos: THREE.BufferGeometry[] = []; gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse(obj => { const m = obj as THREE.Mesh; if (m.isMesh && !geos.length) { const g = m.geometry.clone(); g.applyMatrix4(m.matrixWorld); geos.push(g); } });
      const geo = geos[0];
      if (geo) {
        for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') geo.deleteAttribute(k);
        geo.computeBoundingSphere(); geo.computeBoundingBox();
        this.mesh.geometry.dispose(); this.mesh.geometry = geo;
      }
      this.albedo.image = a; this.albedo.needsUpdate = true;
      this.normal.image = n; this.normal.needsUpdate = true;
      this.orm.image = o; this.orm.needsUpdate = true;
      this.emissive.image = e; this.emissive.needsUpdate = true;
    } catch { /* the placeholder stays: nothing throws, nothing white */ }
  }

  /** True once the GLB replaced the seed triangle. */
  get ready() { return !!this.mesh.geometry.attributes.position && this.mesh.geometry.attributes.position.count > 3; }

  /** World (viewmodel camera) point of the torch lens, after lift and bob. */
  lens(out: THREE.Vector3): THREE.Vector3 { return out.copy(LENS).applyQuaternion(this.root.quaternion).add(this.root.position); }
  get lensPoint() { return this.lens(this.lensPos); }

  update(dt: number, s: FreeHandsState) {
    if (!s.visible) { if (this.shown) { this.shown = false; this.mesh.visible = false; this.root.visible = false; this.material.emissiveIntensity = 0; } return; }
    if (!this.shown) { this.shown = true; this.showK = 0; this.lift = 0; this.mesh.visible = true; this.root.visible = true; }
    this.showK += (1 - this.showK) * (1 - Math.exp(-15 * dt)); if (this.showK > 0.996) this.showK = 1;
    const goal = Math.min(1, Math.max(s.run, s.crouch ? 0.72 : 0, s.use));
    this.lift += (goal - this.lift) * (1 - Math.exp(-8 * dt));
    const enter = 1 - this.showK;
    const run = s.run;
    const bobX = Math.sin(s.bob) * 0.0065 * run, bobY = -Math.abs(Math.cos(s.bob)) * 0.0075 * run + Math.sin(s.time * 1.35) * 0.0016;
    this.root.position.set(
      bobX + s.swayX * 0.6 + enter * 0.018,
      bobY + 0.030 * this.lift - 0.15 * enter + s.swayY * 0.6,
      enter * 0.06,
    );
    this.root.rotation.set(-0.04 * this.lift - 0.05 * enter + s.swayY * 0.7, -0.01 * this.lift, -s.roll * 0.06 + s.swayX * 0.7 - 0.018 * enter);
    this.material.emissiveIntensity = s.light > 0.001 ? 0.03 + 1.25 * s.light : 0;
  }

  dispose() { this.scene.remove(this.root); this.mesh.geometry.dispose(); this.material.dispose(); this.albedo.dispose(); this.normal.dispose(); this.orm.dispose(); this.emissive.dispose(); }
}
