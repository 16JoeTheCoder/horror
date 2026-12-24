// Mist, pieces and what stays on the floor: three instanced pools, three draw calls.
import * as THREE from 'three';
import { type Kit, seeded } from '../zombies/context';

const PUFFS = 160, CHUNKS = 64, DECALS = 256;
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _n = new THREE.Vector3(), _c = new THREE.Color(), UP = new THREE.Vector3(0, 1, 0);

function canvas(size: number, draw: (g: CanvasRenderingContext2D) => void) { const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d')!); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
/** Three spatters and one drag smear in the four quarters. */
function atlas() {
  const r = seeded(31);
  return canvas(512, g => {
    for (let cell = 0; cell < 3; cell++) {
      const cx = 128 + (cell % 2) * 256, cy = 128 + Math.floor(cell / 2) * 256, dot = (x: number, y: number, s: number, a: number) => { g.fillStyle = `rgba(${52 + r() * 30},2,2,${a})`; g.beginPath(); g.arc(x, y, s, 0, 7); g.fill(); };
      for (let i = 0; i < 26; i++) dot(cx + (r() - 0.5) * 70, cy + (r() - 0.5) * 70, 8 + r() * 24, 0.55 + r() * 0.3);
      for (let i = 0; i < 130; i++) { const a = r() * 7, d = 30 + r() * r() * 92, s = 1 + r() * 5 * (1 - d / 130); dot(cx + Math.cos(a) * d, cy + Math.sin(a) * d, s, 0.85); if (r() < 0.25) dot(cx + Math.cos(a) * d * 0.86, cy + Math.sin(a) * d * 0.86, s * 0.6, 0.8); }
    }
    for (let i = 0; i < 46; i++) { const x = 256 + 70 + r() * 116, w = 2 + r() * 9; g.fillStyle = `rgba(${40 + r() * 30},2,2,${0.3 + r() * 0.5})`; g.beginPath(); g.ellipse(x, 384 + (r() - 0.5) * 40, w, 60 + r() * 55, (r() - 0.5) * 0.12, 0, 7); g.fill(); }
  });
}

export class Splatter {
  private mist: THREE.InstancedMesh; private chunks: THREE.InstancedMesh; private decals: THREE.InstancedMesh; private fade = new Float32Array(PUFFS); private cell = new Float32Array(DECALS * 2); private nextDecal = 0; private nextPuff = 0; private nextChunk = 0;
  private puffs = Array.from({ length: PUFFS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), t: 1, life: 1, s: 0.1, grow: 1, fall: 4 }));
  private bits = Array.from({ length: CHUNKS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), w: new THREE.Vector3(), r: new THREE.Euler(), s: 1, t: 0, live: false }));
  private rnd = seeded(5);
  constructor(private kit: Kit) {
    const soft = canvas(64, g => { const r = seeded(3); for (let i = 0; i < 90; i++) { const a = r() * 7, d = r() * r() * 26, x = 32 + Math.cos(a) * d, y = 32 + Math.sin(a) * d, h = g.createRadialGradient(x, y, 0, x, y, 2 + r() * 7); h.addColorStop(0, 'rgba(255,255,255,.5)'); h.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = h; g.fillRect(0, 0, 64, 64); } });
    const quad = new THREE.PlaneGeometry(1, 1); quad.setAttribute('aFade', new THREE.InstancedBufferAttribute(this.fade, 1).setUsage(THREE.DynamicDrawUsage));
    const mm = new THREE.MeshLambertMaterial({ map: soft, transparent: true, depthWrite: false, emissive: 0x0a0000 });
    mm.onBeforeCompile = s => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aFade; varying float vFade;').replace('#include <defaultnormal_vertex>', 'vec3 transformedNormal = vec3( 0.0, 0.0, 1.0 );')
        .replace('#include <project_vertex>', 'vFade = aFade; vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ); mvPosition.xy += position.xy * length( instanceMatrix[ 0 ].xyz ); gl_Position = projectionMatrix * mvPosition;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFade;').replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a *= vFade;');
    };
    this.mist = new THREE.InstancedMesh(quad, mm, PUFFS); this.mist.name = 'redline_mist';
    const bit = new THREE.IcosahedronGeometry(0.035, 0), a = bit.attributes.position; for (let i = 0; i < a.count; i++) { const k = 0.6 + 0.8 * Math.abs(Math.sin(a.getX(i) * 913 + a.getY(i) * 517 + a.getZ(i) * 331)); a.setXYZ(i, a.getX(i) * k, a.getY(i) * k * 0.7, a.getZ(i) * k); } bit.computeVertexNormals();
    this.chunks = new THREE.InstancedMesh(bit, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.14 }), CHUNKS); this.chunks.name = 'redline_chunks';
    const flat = new THREE.PlaneGeometry(1, 1); flat.rotateX(-Math.PI / 2); flat.setAttribute('aCell', new THREE.InstancedBufferAttribute(this.cell, 2).setUsage(THREE.DynamicDrawUsage));
    const dm = new THREE.MeshStandardMaterial({ map: atlas(), transparent: true, depthWrite: false, roughness: 0.12, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    dm.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aCell;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = uv * 0.5 + aCell;'); };
    dm.customProgramCacheKey = () => 'redline-decal'; mm.customProgramCacheKey = () => 'redline-mist';
    this.decals = new THREE.InstancedMesh(flat, dm, DECALS); this.decals.name = 'redline_decals';
    for (const m of [this.decals, this.chunks, this.mist]) { m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); for (let i = 0; i < m.instanceMatrix.count; i++) { m.setMatrixAt(i, _m.makeScale(0, 0, 0)); m.setColorAt(i, _c.set(0xffffff)); } kit.root.add(m); }
    this.decals.count = 0; this.chunks.count = 0; this.mist.visible = false;
  }
  /** colour: blood unless told otherwise. */
  puff(at: THREE.Vector3, dir: THREE.Vector3, n: number, spread: number, size = 0.14, color = 0x4a0305, life = 0.55, fall = 4) {
    for (let i = 0; i < n; i++) {
      const j = this.nextPuff = (this.nextPuff + 1) % PUFFS, q = this.puffs[j], r = this.rnd;
      q.p.copy(at); q.v.copy(dir).multiplyScalar(0.4 + r()).add(_n.set((r() - 0.5) * spread, (r() - 0.3) * spread, (r() - 0.5) * spread)); q.t = 0; q.life = life * (0.6 + r() * 0.8); q.s = size * (0.5 + r()); q.grow = 1.5 + r() * 2; q.fall = fall;
      this.mist.setColorAt(j, _c.set(color)); this.mist.instanceColor!.needsUpdate = true; this.mist.visible = true;
    }
  }
  chunk(at: THREE.Vector3, dir: THREE.Vector3, n: number) {
    for (let i = 0; i < n; i++) {
      const j = this.nextChunk = (this.nextChunk + 1) % CHUNKS, q = this.bits[j], r = this.rnd;
      q.p.copy(at); q.v.copy(dir).multiplyScalar(1 + 2 * r()).add(_n.set((r() - 0.5) * 3, 1.5 + r() * 2.5, (r() - 0.5) * 3)); q.w.set(r() * 14 - 7, r() * 14 - 7, r() * 14 - 7); q.s = 0.6 + r() * 1.1; q.live = true; q.t = 0;
      this.chunks.setColorAt(j, _c.set(r() < 0.2 ? 0x8d7d64 : 0x2e0403)); this.chunks.count = Math.max(this.chunks.count, j + 1); this.chunks.instanceColor!.needsUpdate = true;
    }
  }
  /** A splash (or with `yaw` a drag smear) on the floor under x, z. */
  decal(x: number, z: number, size: number, near: number, yaw?: number) {
    const i = this.nextDecal; this.nextDecal = (i + 1) % DECALS; const k = this.kit, y = k.ground(x, z, near); if (Math.abs(y - near) > 2.2) return;
    const e = 0.25; _n.set(k.ground(x - e, z, near) - k.ground(x + e, z, near), 2 * e, k.ground(x, z - e, near) - k.ground(x, z + e, near)).normalize(); if (_n.y < 0.6) _n.set(0, 1, 0);
    _q.setFromUnitVectors(UP, _n).multiply(_q2.setFromAxisAngle(UP, yaw ?? this.rnd() * 6.28));
    this.decals.setMatrixAt(i, _m.compose(_p.set(x, y + 0.012 + (i % 7) * 0.001, z), _q, _s.set(size * (yaw === undefined ? 1 : 0.55), 1, size)));
    const c = yaw === undefined ? Math.floor(this.rnd() * 3) : 3; this.cell[i * 2] = (c % 2) * 0.5; this.cell[i * 2 + 1] = c < 2 ? 0.5 : 0;
    this.decals.count = Math.max(this.decals.count, i + 1); this.decals.instanceMatrix.needsUpdate = true; this.decals.geometry.attributes.aCell.needsUpdate = true;
  }
  update(dt: number) {
    let live = 0;
    if (this.mist.visible) {
      for (let i = 0; i < PUFFS; i++) {
        const q = this.puffs[i]; if (q.t >= q.life) continue; q.t += dt;
        if (q.t >= q.life) { this.mist.setMatrixAt(i, _m.makeScale(0, 0, 0)); this.fade[i] = 0; continue; }
        live++; q.v.multiplyScalar(Math.max(0, 1 - dt * 3)); q.v.y -= q.fall * dt; q.p.addScaledVector(q.v, dt); const k = q.t / q.life;
        this.mist.setMatrixAt(i, _m.makeScale(1, 1, 1).multiplyScalar(q.s * (1 + q.grow * k)).setPosition(q.p)); this.fade[i] = (1 - k) * 0.9;
      }
      this.mist.visible = live > 0; this.mist.instanceMatrix.needsUpdate = true; this.mist.geometry.attributes.aFade.needsUpdate = true;
    }
    let moved = false;
    for (let i = 0; i < CHUNKS; i++) {
      const q = this.bits[i]; if (!q.live) continue; moved = true; q.t += dt; q.v.y -= 14 * dt; q.p.addScaledVector(q.v, dt); q.r.x += q.w.x * dt; q.r.y += q.w.y * dt; q.r.z += q.w.z * dt;
      const g = this.kit.ground(q.p.x, q.p.z, q.p.y - 1) + 0.02; if (q.p.y < g) { q.p.y = g; if (q.v.y < -2) { q.v.y *= -0.3; q.v.x *= 0.5; q.v.z *= 0.5; q.w.multiplyScalar(0.4); } else { q.live = false; this.decal(q.p.x, q.p.z, 0.22, q.p.y); } }
      if (q.t > 4) q.live = false;
      this.chunks.setMatrixAt(i, _m.compose(q.p, _q.setFromEuler(q.r), _s.setScalar(q.s)));
    }
    if (moved) this.chunks.instanceMatrix.needsUpdate = true;
  }
  clear() { for (const q of this.puffs) q.t = q.life; for (const q of this.bits) q.live = false; this.fade.fill(0); this.decals.count = this.chunks.count = 0; this.mist.visible = false; this.nextDecal = 0; this.rnd = seeded(5); }
  dispose() { for (const m of [this.decals, this.chunks, this.mist]) { m.removeFromParent(); const mat = m.material as THREE.MeshStandardMaterial; mat.map?.dispose(); mat.dispose(); m.geometry.dispose(); m.dispose(); } }
}
