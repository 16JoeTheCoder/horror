// Night forest: terrain, instanced pines and rocks, campfire, sky, flashlights, props.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PropSnap, RockInit } from '../../../shared/protocol';
import { CAMP_RADIUS, MAX_PLAYERS } from '../../../shared/protocol';
import { pbr } from '../textures/pbr';
import { terrainMaterial, triMaterial } from '../textures/triplanar';
import { heightAt, rng, type WorldShape } from './terrain';

const NIGHT = 0x0b1230;
// App.ts drives torch intensity (around 100). The dim colour and slow falloff turn that into a beam that
// neither burns out bark at arm's length nor dies before the treeline.
const TORCH = new THREE.Color(0xfff0d0).multiplyScalar(0.088);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

function tint(g: THREE.BufferGeometry, f: (x: number, y: number, z: number, out: THREE.Color) => void) {
  const p = g.attributes.position, a = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { f(p.getX(i), p.getY(i), p.getZ(i), _c); _c.toArray(a, i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
const flat = (g: THREE.BufferGeometry) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); n.computeVertexNormals(); return n; };

/** Moves a part into place and strips it to what a merged triplanar mesh needs. */
function place(g: THREE.BufferGeometry, m: THREE.Matrix4, shade = 1) {
  g.applyMatrix4(m); const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv');
  return n.attributes.color ? n : tint(n, (_x, _y, _z, c) => c.setScalar(shade));
}

/** Unit pine crown: 1 m tall skirts with ragged hems. */
function pineParts(seed: number) {
  const r = rng(seed), cones: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const k = i / 6, rad = (1 - k * 0.8) * 0.17, h = 0.24 - k * 0.07, n = 14;
    const g = new THREE.ConeGeometry(rad, h, n, 1, true), pos = g.attributes.position;
    for (let v = 0; v < pos.count; v++) if (pos.getY(v) < 0) {
      const a = v % (n + 1) % n, out = a % 2 ? 0.74 : 1; // the seam column repeats the first one
      pos.setXYZ(v, pos.getX(v) * out, pos.getY(v) + (a % 2 ? 0.022 : -0.012 - ((a * 7 + seed * 3 + i) % 5) * 0.006), pos.getZ(v) * out);
    }
    g.rotateY(r() * 6); g.rotateZ((r() - 0.5) * 0.12); g.translate(0, 0.32 + k * 0.64 + h * 0.15, 0);
    const lo = 0.32 + k * 0.64 - h * 0.35;
    cones.push(tint(flat(g), (_x, y, _z, c) => c.setHSL(0.36 - k * 0.03, 0.3, 0.13 + k * 0.05 + (y - lo < h * 0.3 ? 0.05 : 0))));
  }
  return mergeGeometries(cones)!;
}

// Foliage is plain Lambert and lives as long as the page, like the shared pbr() materials.
const needles = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
const grass = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
// Blades are lit from above on both faces. The default flip would turn every second blade black.
grass.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;'); };
grass.customProgramCacheKey = () => 'grass';

export class Forest {
  readonly group = new THREE.Group();
  readonly flashlights: THREE.SpotLight[] = [];
  readonly fireLight = new THREE.PointLight(0xffa662, 36, 34, 1.65);
  /** Soft key from the lobby camera so faces and outfits read; off while playing. */
  readonly lobbyKey = new THREE.DirectionalLight(0xcdd6ff, 0);
  heights: number[] = [];
  private world = new THREE.Group();
  private flames: THREE.Mesh[] = [];
  private embers!: THREE.Points;
  private props = new Map<number, { mesh: THREE.Object3D; p: THREE.Vector3; q: THREE.Quaternion }>();
  private t = 0; private frame = 0;

  constructor(readonly scene: THREE.Scene) {
    scene.fog = new THREE.FogExp2(NIGHT, 0.030);
    scene.background = new THREE.Color(NIGHT);
    scene.add(this.group); this.group.add(this.world);
    this.group.add(new THREE.HemisphereLight(0x7482d6, 0x3a3358, 1.7));
    const moon = new THREE.DirectionalLight(0x8b98f0, 1.25); moon.position.set(-30, 50, -40); this.group.add(moon);
    this.lobbyKey.position.set(2.5, 4, 9); this.group.add(this.lobbyKey);
    this.buildSky(); this.buildFire();
    // Always present and only dimmed: changing the light count would recompile every material.
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const s = new THREE.SpotLight(TORCH, 0, 34, 0.44, 0.6, 0.28);
      s.position.set(0, -50, 0); s.target.position.set(0, -50, 1);
      if (i === 0) { s.castShadow = true; s.shadow.mapSize.set(1024, 1024); s.shadow.camera.near = 0.3; s.shadow.camera.far = 34; s.shadow.bias = -0.002; }
      this.flashlights.push(s); this.group.add(s, s.target);
    }
  }

  /**
   * Fog and sky are drawn as display colours when rendering straight to the canvas. A post pass that applies
   * ACES (exposure 1.25) and sRGB itself needs the linear value that comes out as NIGHT, or the night turns black.
   */
  setPostGraded(on: boolean) {
    for (const c of [(this.scene.fog as THREE.FogExp2).color, this.scene.background as THREE.Color]) { if (on) c.setRGB(0.01041, 0.01421, 0.04151, THREE.LinearSRGBColorSpace); else c.setHex(NIGHT); }
  }

  build(w: WorldShape) {
    // Every material in here is shared and outlives the world: free only geometry and instance buffers.
    this.world.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose(); } });
    this.world.clear(); this.props.clear();
    this.heights = w.heights;
    this.buildTerrain(w); this.buildTrees(w); this.buildRocks(w); this.buildGrass(w);
  }

  private buildTerrain(w: WorldShape) {
    const n = w.grid_res, size = w.map_size, pos: number[] = [], idx: number[] = [];
    for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) pos.push((ix / (n - 1) - 0.5) * size, w.heights[iz * n + ix], (iz / (n - 1) - 0.5) * size);
    for (let iz = 0; iz < n - 1; iz++) for (let ix = 0; ix < n - 1; ix++) {
      const a = iz * n + ix, b = a + 1, c = a + n, d = c + 1;
      idx.push(a, c, b, b, c, d);           // diagonal b-c, as in Rapier
    }
    const g0 = new THREE.BufferGeometry(); g0.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g0.setIndex(idx);
    g0.computeVertexNormals();
    const p0 = g0.attributes.position, n0 = g0.attributes.normal, col = new Float32Array(n * n * 3), mix = new Float32Array(n * n * 2), r = rng(5);
    for (let i = 0; i < n * n; i++) {
      const d = Math.hypot(p0.getX(i), p0.getZ(i));
      _c.setHSL(0.08 + r() * 0.14, 0.12, 0.8 + r() * 0.14).toArray(col, i * 3);
      mix[i * 2] = THREE.MathUtils.clamp((d - CAMP_RADIUS + 5) / 9, 0, 1) * (0.5 + r() * 0.25);
      mix[i * 2 + 1] = THREE.MathUtils.smoothstep(0.93 - n0.getY(i), 0, 0.22);
    }
    g0.setAttribute('color', new THREE.BufferAttribute(col, 3)); g0.setAttribute('aMix', new THREE.BufferAttribute(mix, 2));
    // Soil is smooth, cliffs keep hard facets.
    const g = g0.toNonIndexed(), p = g.attributes.position, nrm = g.attributes.normal, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a); b.cross(c).normalize();
      if (b.y < 0.72) for (let k = 0; k < 3; k++) nrm.setXYZ(i + k, b.x, b.y, b.z);
    }
    const m = new THREE.Mesh(g, terrainMaterial()); m.receiveShadow = true; this.world.add(m);
  }

  private buildTrees(w: WorldShape) {
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.45, 1, 1, 10, 1, true), pbr('bark'), w.trees.length);
    const kinds = [pineParts(1), pineParts(2), pineParts(3)], r = rng(9);
    const crowns = kinds.map(g => new THREE.InstancedMesh(g, needles, Math.ceil(w.trees.length / 3)));
    w.trees.forEach((t, i) => {
      _q.setFromAxisAngle(UP, r() * 6.28);
      trunks.setMatrixAt(i, _m.compose(_p.set(t.p[0], t.p[1] + t.h / 2 - 0.3, t.p[2]), _q, _s.set(t.r, t.h, t.r)));
      const wide = t.h * (0.85 + r() * 0.35);
      crowns[i % 3].setMatrixAt(Math.floor(i / 3), _m.compose(_p.set(t.p[0], t.p[1] - 0.3, t.p[2]), _q, _s.set(wide, t.h * 1.12, wide)));
      crowns[i % 3].setColorAt(Math.floor(i / 3), _c.setScalar(0.75 + r() * 0.5));
    });
    crowns.forEach((c, k) => { c.count = Math.ceil((w.trees.length - k) / 3); });
    for (const m of [trunks, ...crowns]) { m.castShadow = true; m.receiveShadow = true; m.computeBoundingSphere(); this.world.add(m); }
  }

  private buildRocks(w: WorldShape) {
    // Stones and logs never move, so each kind is baked into one mesh. Logs keep their own space for the bark grain.
    const stones: THREE.BufferGeometry[] = [], bark = pbr('bark');
    w.rocks.forEach((o, i) => {
      if (o.kind === 'tent') { this.buildTent(o); return; }
      if (o.kind === 'log') {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(o.half[1], o.half[1] * 1.05, o.half[0] * 2, 12), bark);
        m.position.fromArray(o.p); m.rotation.set(0, o.yaw, Math.PI / 2); m.castShadow = m.receiveShadow = true; this.world.add(m); return;
      }
      const r = rng(i * 31 + 7), ball = o.kind === 'ball', g: THREE.BufferGeometry = ball ? new THREE.IcosahedronGeometry(o.half[0], 3) : new THREE.BoxGeometry(o.half[0] * 2, o.half[1] * 2, o.half[2] * 2, 2, 2, 2);
      const p = g.attributes.position;
      if (ball) {
        // Shave flats off the sphere. At most 8% deep, so the round collider still fits.
        const R = o.half[0];
        for (let k = 0; k < 16; k++) {
          const y = r() * 1.7 - 0.7, a = r() * 6.283, s = Math.sqrt(Math.max(0, 1 - y * y)), d = _s.set(Math.cos(a) * s, y, Math.sin(a) * s).normalize(), cut = R * (0.92 + r() * 0.05);
          for (let v = 0; v < p.count; v++) { const e = _p.fromBufferAttribute(p, v).dot(d) - cut; if (e > 0) { _p.addScaledVector(d, -e); p.setXYZ(v, _p.x, _p.y, _p.z); } }
        }
      } else for (let v = 0; v < p.count; v++) {
        // Chamfered block that fills its box collider.
        const e = [p.getX(v) / o.half[0], p.getY(v) / o.half[1], p.getZ(v) / o.half[2]], corner = e.filter(k => Math.abs(k) > 0.9).length;
        const k = corner === 3 ? 0.84 : corner === 2 ? 0.93 : 1; p.setXYZ(v, p.getX(v) * k, p.getY(v) * k, p.getZ(v) * k);
      }
      const tone = 0.8 + r() * 0.3, h = o.half[1] || o.half[0];
      const shaded = tint(flat(g), (_x, y, _z, c) => c.setScalar(tone * (0.72 + 0.28 * THREE.MathUtils.clamp(y / h + 0.8, 0, 1))));
      stones.push(place(shaded, _m.compose(_p.fromArray(o.p), _q.setFromAxisAngle(UP, o.yaw), _s.set(1, 1, 1))));
    });
    if (stones.length) this.addMerged(this.world, stones, triMaterial('rock', { vertexColors: true }));
  }

  private addMerged(parent: THREE.Object3D, parts: THREE.BufferGeometry[], mat: THREE.Material) {
    const m = new THREE.Mesh(mergeGeometries(parts)!, mat); parts.forEach(g => g.dispose()); m.castShadow = m.receiveShadow = true; parent.add(m); return m;
  }

  private buildGrass(w: WorldShape) {
    const blade = new THREE.BufferGeometry();
    blade.setAttribute('position', new THREE.Float32BufferAttribute([-0.05, 0, 0, 0.05, 0, 0, 0.03, 0.34, 0.06, 0, 0, -0.05, 0, 0, 0.05, -0.07, 0.26, 0.02, -0.04, 0, 0.03, 0.04, 0, -0.03, 0.08, 0.22, -0.08], 3));
    blade.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(27).fill(0).map((_, i) => i % 3 === 1 ? 1 : 0), 3));
    const N = 3400, m = new THREE.InstancedMesh(blade, grass, N), r = rng(21);
    for (let i = 0; i < N; i++) {
      const a = r() * 6.283, d = 7.5 + Math.sqrt(r()) * 37, x = Math.cos(a) * d, z = Math.sin(a) * d, s = 0.6 + r() * 1.1;
      m.setMatrixAt(i, _m.compose(_p.set(x, heightAt(w, x, z) - 0.02, z), _q.setFromAxisAngle(UP, r() * 6.28), _s.set(s, s, s)));
      m.setColorAt(i, _c.setHSL(0.2 + r() * 0.12, 0.28, 0.17 + r() * 0.11));
    }
    m.receiveShadow = true; m.computeBoundingSphere(); this.world.add(m);
  }

  private buildTent(o: RockInit) {
    const [w, h, l] = o.half, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-w, 0, l, -w, 0, -l, 0, h, -l, -w, 0, l, 0, h, -l, 0, h, l, w, 0, -l, w, 0, l, 0, h, l, w, 0, -l, 0, h, l, 0, h, -l, w, 0, -l, 0, h, -l, -w, 0, -l, -w, 0, l, 0, h, l, w, 0, l], 3));
    g.computeVertexNormals();
    // Both ends are closed flaps, because the collider is solid.
    const t = new THREE.Mesh(g, triMaterial('canvas', { tint: o.p[0] < 0 ? 0xb8604a : 0x7d9ca3, doubleSided: true }));
    t.position.fromArray(o.p); t.rotation.y = o.yaw; t.castShadow = t.receiveShadow = true; this.world.add(t);
  }

  private buildSky() {
    const r = rng(3), pos: number[] = [];
    for (let i = 0; i < 700; i++) { const a = r() * 6.283, y = 0.12 + r() * 0.88, h = Math.sqrt(1 - y * y); pos.push(Math.cos(a) * h * 90, y * 90, Math.sin(a) * h * 90); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xc9d4ff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.75, depthWrite: false }));
    const moon = new THREE.Mesh(new THREE.CircleGeometry(4.2, 32), new THREE.MeshBasicMaterial({ color: 0xe8ecff, fog: false }));
    moon.position.set(-34, 46, -62); moon.lookAt(0, 0, 0);
    this.sky.add(stars, moon); this.group.add(this.sky);
  }
  private sky = new THREE.Group();

  private buildFire() {
    const logs: THREE.BufferGeometry[] = [], stones: THREE.BufferGeometry[] = [], one = new THREE.Vector3(1, 1, 1), e = new THREE.Euler();
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * 6.283; _q.setFromEuler(e.set(Math.sin(a) * 0.75, 0, Math.cos(a) * 0.75));
      logs.push(place(new THREE.CylinderGeometry(0.055, 0.075, 0.85, 8), _m.compose(_p.set(Math.cos(a) * 0.17, 0.27, Math.sin(a) * 0.17), _q, one), 0.55));
    }
    for (let i = 0; i < 11; i++) {
      const a = i / 11 * 6.283; _q.setFromEuler(e.set(i, i * 2, i * 3));
      stones.push(place(new THREE.DodecahedronGeometry(0.13 + (i % 3) * 0.02), _m.compose(_p.set(Math.cos(a) * 0.6, 0.07, Math.sin(a) * 0.6), _q, one), 0.8));
    }
    // The fire's own light sits inside the ring, so neither part may cast into it.
    this.addMerged(this.group, logs, triMaterial('bark', { vertexColors: true })).castShadow = false;
    this.addMerged(this.group, stones, triMaterial('rock', { vertexColors: true })).castShadow = false;
    [[0.30, 0.85, 0xff5a14], [0.21, 0.66, 0xff9a26], [0.11, 0.42, 0xffe08a]].forEach(([r, h, c]) => {
      const g = new THREE.ConeGeometry(r, h, 7, 4, true); g.translate(0, h / 2, 0);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.82, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
      m.userData.base = (g.attributes.position.array as Float32Array).slice(); m.position.y = 0.12; this.flames.push(m); this.group.add(m);
    });
    const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(36 * 3), 3));
    this.embers = new THREE.Points(eg, new THREE.PointsMaterial({ color: 0xffa040, size: 0.035, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.embers.frustumCulled = false; this.group.add(this.embers);
    this.fireLight.position.set(0, 1.15, 0); this.fireLight.castShadow = true;
    this.fireLight.shadow.mapSize.set(512, 512); this.fireLight.shadow.camera.near = 0.35; this.fireLight.shadow.camera.far = 16; this.fireLight.shadow.bias = -0.01; this.fireLight.shadow.radius = 3;
    this.group.add(this.fireLight);
  }

  setProps(list: PropSnap[], snap: boolean) {
    for (const s of list) {
      let e = this.props.get(s.id);
      if (!e) {
        const mesh = s.kind === 'crate' ? crate(s.half[0]) : barrel(s.half[0], s.half[1]);
        this.world.add(mesh); this.props.set(s.id, e = { mesh, p: new THREE.Vector3(), q: new THREE.Quaternion() }); snap = true;
      }
      e.p.fromArray(s.p); e.q.fromArray(s.q);
      if (snap) { e.mesh.position.copy(e.p); e.mesh.quaternion.copy(e.q); }
    }
  }

  update(dt: number, cam: THREE.Vector3) {
    this.t += dt; const t = this.t;
    // Six shadow faces are the priciest pass in the frame: refresh them every third one, near camp only.
    this.fireLight.shadow.autoUpdate = false; this.fireLight.shadow.needsUpdate = this.frame++ % 3 === 0 && cam.lengthSq() < 34 * 34;
    this.sky.position.copy(cam);
    const k = 1 - Math.exp(-18 * dt);
    for (const e of this.props.values()) { e.mesh.position.lerp(e.p, k); e.mesh.quaternion.slerp(e.q, k); }
    const f = 0.86 + Math.sin(t * 11) * 0.05 + Math.sin(t * 17.3 + 1) * 0.045 + Math.sin(t * 29.7) * 0.035;
    this.fireLight.intensity = 36 * f; this.fireLight.position.x = Math.sin(t * 9) * 0.03; this.fireLight.position.z = Math.cos(t * 7.3) * 0.03;
    this.flames.forEach((m, i) => {
      const p = m.geometry.attributes.position as THREE.BufferAttribute, b = m.userData.base as Float32Array;
      for (let v = 0; v < p.count; v++) {
        const y = b[v * 3 + 1], w = y * y * 0.55;
        p.setX(v, b[v * 3] + Math.sin(t * 9 + y * 7 + i * 2) * w * 0.35); p.setZ(v, b[v * 3 + 2] + Math.cos(t * 8 + y * 6 + i) * w * 0.35);
        p.setY(v, y * (0.9 + 0.16 * Math.sin(t * 13 + i * 1.7)));
      }
      p.needsUpdate = true; m.rotation.y = t * (0.6 + i * 0.4);
    });
    const e = this.embers.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < e.count; i++) {
      const l = (t * (0.28 + (i % 5) * 0.05) + i * 0.37) % 1, a = i * 2.4 + l * 2;
      e.setXYZ(i, Math.cos(a) * (0.1 + l * 0.45), 0.3 + l * 2.6, Math.sin(a) * (0.1 + l * 0.45));
    }
    e.needsUpdate = true;
  }
}

// One mesh and one material per prop. Trim and hoops are told apart by vertex colour.
function solid(parts: THREE.BufferGeometry[], mat: THREE.Material): THREE.Object3D {
  const m = new THREE.Mesh(mergeGeometries(parts)!, mat); parts.forEach(g => g.dispose()); m.castShadow = m.receiveShadow = true; return m;
}
function crate(h: number): THREE.Object3D {
  const parts: THREE.BufferGeometry[] = [], add = (x: number, y: number, z: number, px: number, py: number, pz: number, shade: number) => parts.push(place(new THREE.BoxGeometry(x, y, z), _m.makeTranslation(px, py, pz), shade));
  add(h * 1.88, h * 1.88, h * 1.88, 0, 0, 0, 1);
  const e = h - h * 0.09, w = h * 0.18;
  for (const a of [-1, 1]) for (const b of [-1, 1]) { add(h * 2, w, w, 0, a * e, b * e, 0.42); add(w, h * 2, w, a * e, 0, b * e, 0.42); add(w, w, h * 2, a * e, b * e, 0, 0.42); }
  return solid(parts, triMaterial('timber', { vertexColors: true }));
}
function barrel(r: number, hh: number): THREE.Object3D {
  const paint = (g: THREE.BufferGeometry, y: number, hex: number) => place(tint(g, (_x, _y, _z, c) => c.setHex(hex)), _m.makeTranslation(0, y, 0));
  const parts = [paint(new THREE.CylinderGeometry(r * 0.96, r * 0.96, hh * 2, 18), 0, 0x9a5a3c)];
  for (const y of [-0.92, -0.33, 0.33, 0.92]) parts.push(paint(new THREE.CylinderGeometry(r, r, hh * 0.09, 18), y * hh, 0x6d747c));
  return solid(parts, triMaterial('metal', { vertexColors: true }));
}
