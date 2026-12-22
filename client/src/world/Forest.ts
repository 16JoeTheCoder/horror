// Night forest: terrain, instanced pines and rocks, campfire, sky, flashlights, props.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PropSnap, RockInit } from '../../../shared/protocol';
import { CAMP_RADIUS, GRID_RES, MAP_SIZE, MAX_PLAYERS } from '../../../shared/protocol';
import { heightAt, rng, type WorldShape } from './terrain';

const NIGHT = 0x0b1230;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

function tint(g: THREE.BufferGeometry, f: (x: number, y: number, z: number, out: THREE.Color) => void) {
  const p = g.attributes.position, a = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { f(p.getX(i), p.getY(i), p.getZ(i), _c); _c.toArray(a, i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
const flat = (g: THREE.BufferGeometry) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); n.computeVertexNormals(); return n; };

/** Unit pine: 1 m tall, trunk radius 1 (both scaled per instance in the shader-free way below). */
function pineParts(seed: number) {
  const r = rng(seed), cones: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    const k = i / 5, rad = (1 - k * 0.8) * 0.17, h = 0.26 - k * 0.07;
    const g = new THREE.ConeGeometry(rad, h, 7, 1, true);
    g.rotateY(r() * 6); g.rotateZ((r() - 0.5) * 0.12);
    const pos = g.attributes.position;
    for (let v = 0; v < pos.count; v++) if (pos.getY(v) < 0) pos.setY(v, pos.getY(v) - r() * 0.03);
    g.translate(0, 0.32 + k * 0.62 + h * 0.15, 0);
    cones.push(tint(flat(g), (_x, y, _z, c) => c.setHSL(0.40 - k * 0.03, 0.32, 0.10 + k * 0.05 + (y > 0.3 ? 0.015 : 0))));
  }
  return mergeGeometries(cones)!;
}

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
    this.group.add(new THREE.HemisphereLight(0x6a78d8, 0x231c33, 1.35));
    const moon = new THREE.DirectionalLight(0x9db4ff, 0.75); moon.position.set(-30, 50, -40); this.group.add(moon);
    this.lobbyKey.position.set(2.5, 4, 9); this.group.add(this.lobbyKey);
    this.buildSky(); this.buildFire();
    // Always present and only dimmed: changing the light count would recompile every material.
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const s = new THREE.SpotLight(0xfff0d0, 0, 34, 0.42, 0.55, 1.3);
      s.position.set(0, -50, 0); s.target.position.set(0, -50, 1);
      if (i === 0) { s.castShadow = true; s.shadow.mapSize.set(1024, 1024); s.shadow.camera.near = 0.3; s.shadow.camera.far = 34; s.shadow.bias = -0.002; }
      this.flashlights.push(s); this.group.add(s, s.target);
    }
  }

  build(w: WorldShape) {
    this.world.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
    this.world.clear(); this.props.clear();
    this.heights = w.heights;
    this.buildTerrain(w); this.buildTrees(w); this.buildRocks(w); this.buildGrass(w);
  }

  private buildTerrain(w: WorldShape) {
    const n = GRID_RES, pos: number[] = [], idx: number[] = [];
    for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) pos.push((ix / (n - 1) - 0.5) * MAP_SIZE, w.heights[iz * n + ix], (iz / (n - 1) - 0.5) * MAP_SIZE);
    for (let iz = 0; iz < n - 1; iz++) for (let ix = 0; ix < n - 1; ix++) {
      const a = iz * n + ix, b = a + 1, c = a + n, d = c + 1;
      idx.push(a, c, b, b, c, d);           // diagonal b-c, as in Rapier
    }
    const g0 = new THREE.BufferGeometry(); g0.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g0.setIndex(idx);
    const g = g0.toNonIndexed(); g.computeVertexNormals(); const r = rng(5);
    const nrm = g.attributes.normal, p = g.attributes.position, col = new Float32Array(p.count * 3);
    const dirt = new THREE.Color(0x4a3626), moss = new THREE.Color(0x26392b), leaf = new THREE.Color(0x33402a), rock = new THREE.Color(0x4a4f5e);
    for (let i = 0; i < p.count; i += 3) {
      const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3, d = Math.hypot(x, z);
      _c.copy(moss).lerp(leaf, r()).multiplyScalar(0.85 + r() * 0.3);
      _c.lerp(dirt, THREE.MathUtils.clamp((CAMP_RADIUS - 3 - d) / 6 + (r() - 0.5) * 0.35, 0, 1));
      if (nrm.getY(i) < 0.72) _c.copy(rock).multiplyScalar(0.7 + r() * 0.35);
      for (let k = 0; k < 3; k++) _c.toArray(col, (i + k) * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
    m.receiveShadow = true; this.world.add(m);
  }

  private buildTrees(w: WorldShape) {
    const trunkGeo = tint(flat(new THREE.CylinderGeometry(0.45, 1, 1, 7)), (_x, y, _z, c) => c.setHSL(0.06, 0.28, 0.13 + (y + 0.5) * 0.03));
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const trunks = new THREE.InstancedMesh(trunkGeo, mat, w.trees.length);
    const kinds = [pineParts(1), pineParts(2), pineParts(3)], r = rng(9);
    const crowns = kinds.map(g => new THREE.InstancedMesh(g, mat, Math.ceil(w.trees.length / 3)));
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
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
    const bark = new THREE.MeshStandardMaterial({ color: 0x4b3222, roughness: 1 });
    w.rocks.forEach((o, i) => {
      if (o.kind === 'tent') { this.buildTent(o); return; }
      let g: THREE.BufferGeometry;
      if (o.kind === 'log') { g = new THREE.CylinderGeometry(o.half[1], o.half[1] * 1.05, o.half[0] * 2, 9); g.rotateZ(Math.PI / 2); }
      else {
        const r = rng(i * 31 + 7);
        if (o.kind === 'ball') g = new THREE.IcosahedronGeometry(o.half[0], 1);
        else {
          // Chamfered block that fills its box collider.
          g = new THREE.BoxGeometry(o.half[0] * 2, o.half[1] * 2, o.half[2] * 2, 2, 2, 2);
          const p = g.attributes.position;
          for (let v = 0; v < p.count; v++) {
            const e = [p.getX(v) / o.half[0], p.getY(v) / o.half[1], p.getZ(v) / o.half[2]], corner = e.filter(k => Math.abs(k) > 0.9).length;
            const k = corner === 3 ? 0.84 : corner === 2 ? 0.93 : 1; p.setXYZ(v, p.getX(v) * k, p.getY(v) * k, p.getZ(v) * k);
          }
        }
        g = tint(flat(g), (_x, y, _z, c) => c.setHSL(0.62, 0.09, 0.22 + (y > 0 ? 0.05 : 0) + r() * 0.03));
      }
      const m = new THREE.Mesh(g, o.kind === 'log' ? bark : mat);
      m.position.fromArray(o.p); m.rotation.y = o.yaw; m.castShadow = m.receiveShadow = true; this.world.add(m);
    });
  }

  private buildGrass(w: WorldShape) {
    const blade = new THREE.BufferGeometry();
    blade.setAttribute('position', new THREE.Float32BufferAttribute([-0.05, 0, 0, 0.05, 0, 0, 0.03, 0.34, 0.06, 0, 0, -0.05, 0, 0, 0.05, -0.07, 0.26, 0.02, -0.04, 0, 0.03, 0.04, 0, -0.03, 0.08, 0.22, -0.08], 3));
    blade.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(27).fill(0).map((_, i) => i % 3 === 1 ? 1 : 0), 3));
    const N = 3400, m = new THREE.InstancedMesh(blade, new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), N), r = rng(21);
    for (let i = 0; i < N; i++) {
      const a = r() * 6.283, d = 7.5 + Math.sqrt(r()) * 37, x = Math.cos(a) * d, z = Math.sin(a) * d, s = 0.6 + r() * 1.1;
      m.setMatrixAt(i, _m.compose(_p.set(x, heightAt(w.heights, x, z) - 0.02, z), _q.setFromAxisAngle(UP, r() * 6.28), _s.set(s, s, s)));
      m.setColorAt(i, _c.setHSL(0.27 + r() * 0.1, 0.3, 0.13 + r() * 0.1));
    }
    m.receiveShadow = true; m.computeBoundingSphere(); this.world.add(m);
  }

  private buildTent(o: RockInit) {
    const [w, h, l] = o.half, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-w, 0, l, -w, 0, -l, 0, h, -l, -w, 0, l, 0, h, -l, 0, h, l, w, 0, -l, w, 0, l, 0, h, l, w, 0, -l, 0, h, l, 0, h, -l, w, 0, -l, 0, h, -l, -w, 0, -l, -w, 0, l, 0, h, l, w, 0, l], 3));
    g.computeVertexNormals();
    // Both ends are closed flaps, because the collider is solid.
    const t = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: o.p[0] < 0 ? 0x8a4b2f : 0x3f5a63, side: THREE.DoubleSide, roughness: 0.95 }));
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
    const logs = new THREE.MeshStandardMaterial({ color: 0x2c1c12, roughness: 1 }), stone = new THREE.MeshStandardMaterial({ color: 0x5a5a63, roughness: 1, flatShading: true });
    for (let i = 0; i < 5; i++) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 0.85, 6), logs), a = i / 5 * 6.283;
      m.position.set(Math.cos(a) * 0.17, 0.27, Math.sin(a) * 0.17); m.rotation.set(Math.sin(a) * 0.75, 0, -Math.cos(a) * -0.75); this.group.add(m);
    }
    for (let i = 0; i < 11; i++) {
      const a = i / 11 * 6.283, m = new THREE.Mesh(new THREE.DodecahedronGeometry(0.13 + (i % 3) * 0.02), stone);
      m.position.set(Math.cos(a) * 0.6, 0.07, Math.sin(a) * 0.6); m.rotation.set(i, i * 2, i * 3); this.group.add(m);
    }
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

function crate(h: number): THREE.Object3D {
  const g = new THREE.Group(), wood = new THREE.MeshStandardMaterial({ color: 0x7a5a36, roughness: 0.9 }), trim = new THREE.MeshStandardMaterial({ color: 0x4f3820, roughness: 0.9 });
  const add = (x: number, y: number, z: number, px: number, py: number, pz: number, m: THREE.Material) => { const b = new THREE.Mesh(new THREE.BoxGeometry(x, y, z), m); b.position.set(px, py, pz); b.castShadow = b.receiveShadow = true; g.add(b); };
  add(h * 1.94, h * 1.94, h * 1.94, 0, 0, 0, wood);
  const e = h - h * 0.09, w = h * 0.18;
  for (const a of [-1, 1]) for (const b of [-1, 1]) { add(h * 2, w, w, 0, a * e, b * e, trim); add(w, h * 2, w, a * e, 0, b * e, trim); add(w, w, h * 2, a * e, b * e, 0, trim); }
  return g;
}
function barrel(r: number, hh: number): THREE.Object3D {
  const g = new THREE.Group(), body = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.96, r * 0.96, hh * 2, 14), new THREE.MeshStandardMaterial({ color: 0x7c3a22, roughness: 0.55, metalness: 0.45 }));
  const ring = new THREE.MeshStandardMaterial({ color: 0x3a3f45, roughness: 0.5, metalness: 0.6 }); g.add(body);
  for (const y of [-0.92, -0.33, 0.33, 0.92]) { const t = new THREE.Mesh(new THREE.CylinderGeometry(r, r, hh * 0.09, 14), ring); t.position.y = y * hh; g.add(t); }
  g.traverse(o => { o.castShadow = o.receiveShadow = true; });
  return g;
}
