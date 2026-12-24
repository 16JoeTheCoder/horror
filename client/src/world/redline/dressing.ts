// Sector-9 beyond what the world code draws (plan 3.3): sandbags over the parapets, timber in trench and cave, wire, the hardware exactly
// where the solids and interacts are, and the dead. Every kind of thing is one instanced or merged mesh.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cave, OUTPOSTS, REDLINE, spot, trench } from '../../../../shared/redline';
import type { RedlineSnap, Snapshot, Vec3, WorldInit } from '../../../../shared/protocol';
import { pbr } from '../../textures/pbr';
import type { Corpses } from '../../gore/corpses';
import type { Splatter } from '../../gore/splatter';
import { Batch } from '../Batch';
import { type Kit, seeded } from '../../zombies/context';

const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _s = new THREE.Vector3(), _c = new THREE.Color();
const at = (x: number, y: number, z: number, yaw = 0, sx = 1, sy = 1, sz = 1, pitch = 0, roll = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(_e.set(pitch, yaw, roll)), new THREE.Vector3(sx, sy, sz));

/** Boxes of one colour each, to be merged into one mesh. */
class Lump {
  private list: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, color: number, m: THREE.Matrix4) {
    g.applyMatrix4(m); g.deleteAttribute('uv'); const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const k = 0.85 + 0.3 * Math.abs(Math.sin(i * 12.9898) * 43758.5453 % 1); a.set([c.r * k, c.g * k, c.b * k], i * 3); }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3)); this.list.push(g);
  }
  box(base: THREE.Matrix4, color: number, w: number, h: number, d: number, x = 0, y = 0, z = 0, roll = 0) { this.add(new THREE.BoxGeometry(w, h, d), color, base.clone().multiply(at(x, y, z, 0, 1, 1, 1, 0, roll))); }
  tube(base: THREE.Matrix4, color: number, r: number, len: number, x: number, y: number, z: number, pitch = 0, roll = 0) { this.add(new THREE.CylinderGeometry(r, r, len, 8), color, base.clone().multiply(at(x, y, z, 0, 1, 1, 1, pitch, roll))); }
  merge() { const g = this.list.length ? mergeGeometries(this.list) : new THREE.BufferGeometry(); for (const o of this.list) o.dispose(); this.list = []; return g; }
}

function handTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d')!, r = seeded(17);
  for (const [x, y, a] of [[80, 110, -0.3], [180, 160, 0.25], [140, 70, 0.1]]) {
    g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = 'rgba(70,4,3,.9)'; g.beginPath(); g.ellipse(0, 12, 19, 22, 0, 0, 7); g.fill();
    for (let i = 0; i < 4; i++) { g.beginPath(); g.ellipse(-16 + i * 11, -20 - (i === 1 || i === 2 ? 6 : 0), 4.5, 17, (i - 1.5) * 0.12, 0, 7); g.fill(); g.fillRect(-18 + i * 11, 20, 4, 30 + r() * 80); }
    g.beginPath(); g.ellipse(24, 4, 5, 15, 0.9, 0, 7); g.fill(); g.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function bag() {
  const g = new THREE.BoxGeometry(1, 1, 1, 4, 2, 2), a = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i); const x = v.x * 2, y = v.y * 2, z = v.z * 2; v.y *= 1 - 0.34 * x ** 4 - 0.12 * z ** 4; v.z *= 1 - 0.18 * x ** 4 - 0.14 * y ** 2; v.x *= 1 - 0.07 * y * y; v.y += 0.04 * Math.sin(x * 7 + z * 3); a.setXYZ(i, v.x, v.y, v.z); }
  g.computeVertexNormals(); return g;
}
function coil() {
  const pts = Array.from({ length: 64 }, (_, i) => { const t = i / 63, a = t * Math.PI * 14; return new THREE.Vector3(t * 1.4 - 0.7, 0.24 + Math.sin(a) * 0.2 * (1 + 0.15 * Math.sin(i)), Math.cos(a) * 0.2 + 0.05 * Math.sin(a * 0.31)); });
  const parts: THREE.BufferGeometry[] = [new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 90, 0.006, 3, false)];
  for (let i = 2; i < 63; i += 3) { const g = new THREE.ConeGeometry(0.004, 0.07, 3); g.rotateZ(i * 2.3); g.rotateX(i); g.translate(pts[i].x, pts[i].y, pts[i].z); parts.push(g); }
  const out = mergeGeometries(parts); for (const p of parts) p.dispose(); return out;
}

export class Dressing {
  private group = new THREE.Group(); private own: (THREE.BufferGeometry | THREE.Material | THREE.Texture | THREE.InstancedMesh | Batch)[] = [];
  private crosses!: THREE.InstancedMesh; private levers!: THREE.InstancedMesh; private wires!: THREE.InstancedMesh; private cones!: THREE.InstancedMesh; private pools!: THREE.InstancedMesh; private flaps!: THREE.InstancedMesh; private spins!: THREE.InstancedMesh; private hands!: THREE.InstancedMesh;
  private leverAt: { m: THREE.Matrix4; zone: number; flood: boolean }[] = []; private vents: Vec3[] = []; private doors: { id: number; a: number; marks: THREE.Matrix4[] }[] = [];
  private open = 0; private smoke = 0; private twitch = 3; private twitching = 0; private who = 0; private rnd = seeded(41); instances = 0;
  constructor(private kit: Kit, w: WorldInit, corpses: Corpses, private splat: Splatter) { this.group.name = 'redline_dressing'; kit.root.add(this.group); this.build(w, corpses); }

  private inst(name: string, g: THREE.BufferGeometry, m: THREE.Material, list: THREE.Matrix4[], shared = false): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(g, m, Math.max(1, list.length)); mesh.name = `redline_${name}`; list.forEach((x, i) => mesh.setMatrixAt(i, x)); mesh.count = list.length; mesh.matrixAutoUpdate = false; mesh.receiveShadow = true;
    mesh.computeBoundingSphere(); this.group.add(mesh); this.own.push(g, mesh); if (!shared) this.own.push(m); this.instances += list.length; return mesh;
  }
  private glow(color: number, opacity: number) { return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }); }

  private build(w: WorldInit, corpses: Corpses) {
    const r = seeded(9), G = (x: number, z: number) => this.kit.ground(x, z), bags: THREE.Matrix4[] = [], timber: THREE.Matrix4[] = [], wire: THREE.Matrix4[] = [], ropes: THREE.Matrix4[] = [];
    const metal = new Lump(), lit = new Lump(), crosses: THREE.Matrix4[] = [], wires: THREE.Matrix4[] = [], cones: THREE.Matrix4[] = [], pools: THREE.Matrix4[] = [];
    const beam = (a: THREE.Vector3, b: THREE.Vector3, thick: number) => { const d = b.clone().sub(a), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.clone().normalize()); timber.push(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(thick, thick, d.length()))); };
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

    // Sandbags over whatever the server put up as parapet.
    for (const s of w.solids) {
      if (Math.abs(s.half[0] - 2) > 0.01 || Math.abs(s.half[2] - 0.35) > 0.01) continue; const yaw = 2 * Math.atan2(s.q[1], s.q[3]), c = Math.cos(yaw), sn = Math.sin(yaw), base = s.p[1] - s.half[1];
      for (let row = 0; row < 4; row++) { const n = row % 2 ? 5 : 6, len = 4 / 6; for (let i = 0; i < n; i++) for (const d of [-0.17, 0.17]) { const x = (i - (n - 1) / 2) * len + (r() - 0.5) * 0.05, z = d + (r() - 0.5) * 0.04; bags.push(at(s.p[0] + c * x + sn * z, base + 0.125 + row * 0.25, s.p[2] - sn * x + c * z, yaw + (r() - 0.5) * 0.12, len * 1.04, 0.29, 0.38, (r() - 0.5) * 0.06, (r() - 0.5) * 0.08)); } }
    }
    // Timber: posts against the walls, boards along the rims, beams overhead.
    const line = (pts: Vec3[], half: number, roof: number | null, every: number, rim: boolean) => {
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dz = b[2] - a[2], len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len, nx = uz, nz = -ux, n = Math.max(1, Math.round(len / every));
        for (let j = 0; j < n; j++) {
          const t = (j + 0.5) / n, x = a[0] + dx * t, z = a[2] + dz * t, floor = a[1] + (b[1] - a[1]) * t; if (floor > -0.7) continue; const top = roof === null ? 0.05 : floor + roof;
          for (const k of [-1, 1]) { const px = x + nx * k * (half - 0.08), pz = z + nz * k * (half - 0.08); beam(V(px, floor - 0.1, pz), V(px + nx * k * 0.05, top + 0.12 + r() * 0.1, pz + nz * k * 0.05), 0.13);
            for (let h = 0; h < 3; h++) beam(V(px + nx * k * 0.08 - ux * len / n * 0.5, floor + 0.35 + h * 0.55 + (r() - 0.5) * 0.08, pz + nz * k * 0.08 - uz * len / n * 0.5), V(px + nx * k * 0.08 + ux * len / n * 0.5, floor + 0.35 + h * 0.55 + (r() - 0.5) * 0.08, pz + nz * k * 0.08 + uz * len / n * 0.5), h === 1 && r() < 0.3 ? 0.08 : 0.11);
          if (rim) { const e = half + 0.55, from = V(x + nx * k * e - ux * len / n * 0.5, 0, z + nz * k * e - uz * len / n * 0.5), to = V(from.x + ux * len / n, 0, from.z + uz * len / n); from.y = G(from.x, from.z) + 0.05; to.y = G(to.x, to.z) + 0.05; beam(from, to, 0.14); if (r() < 0.55) wire.push(at(x + nx * k * (half + 1.1), G(x + nx * k * (half + 1.1), z + nz * k * (half + 1.1)), z + nz * k * (half + 1.1), Math.atan2(-uz, ux) + (r() - 0.5) * 0.3, 1.3, 0.8 + r() * 0.5, 1)); }
          }
          if (roof !== null || j % 2 === 0) beam(V(x - nx * half, top - 0.02, z - nz * half), V(x + nx * half, top - 0.02 + (r() - 0.5) * 0.1, z + nz * half), 0.15);
        }
      }
    };
    for (const z of OUTPOSTS) { line(trench(z), REDLINE.trench.half, null, 2.4, true); line(cave(z), REDLINE.cave.half, REDLINE.cave.roof, 3.2, false); }

    // Hardware, where the server has it.
    const key = new Map(w.interacts.map(t => [t.key, t]));
    const frame = (k: string) => { const t = key.get(k); return t ? { t, m: at(t.p[0], G(t.p[0], t.p[2]), t.p[2], t.yaw) } : null; };
    for (let z = 0; z <= 4; z++) {
      const med = frame(`med_${z}`), ammo = frame(`ammo_${z}`);
      if (med) { const m = med.m; metal.box(m, 0x6d726a, 0.86, 1.5, 0.54, 0, 0.75, 0); metal.box(m, 0x2a2d28, 0.9, 0.08, 0.6, 0, 1.55, 0); metal.box(m, 0x3b4038, 0.02, 1.3, 0.56, 0, 0.75, 0); for (const k of [-1, 1]) { metal.box(m, 0x151515, 0.03, 0.2, 0.05, 0.08 * k, 0.8, -0.29); metal.tube(m, 0x551210, 0.05, 0.3, 0.3 * k, 1.74, 0); }
        const x = new THREE.Vector3().setFromMatrixPosition(m); crosses.push(at(x.x, x.y + 1.22, x.z, med.t.yaw)); }
      if (ammo) { const m = ammo.m; for (const [y, dx, turn] of [[0.2, 0, 0], [0.59, -0.06, 0.06]] as const) { metal.box(m, 0x3d4224, 1.32, 0.37, 0.74, dx, y, 0, turn * 0.3); for (const k of [-1, 1]) { metal.box(m, 0x181a12, 0.07, 0.39, 0.77, dx + 0.45 * k, y, 0); metal.box(m, 0x8a7a2a, 0.22, 0.05, 0.02, dx + 0.2 * k, y + 0.05, -0.385); } } for (let i = 0; i < 7; i++) metal.tube(m, 0x8c6b2c, 0.012, 0.11, -0.4 + i * 0.055, 0.8, -0.1 + (i % 3) * 0.05, Math.PI / 2, i * 0.4); }
    }
    for (const z of OUTPOSTS) {
      for (const [k, flood] of [[`flood_${z}`, true], [`clay_${z}`, false]] as const) { const h = frame(k); if (!h) continue; const m = h.m; metal.box(m, 0x31352f, 0.1, 1.2, 0.1, 0, 0.6, 0); metal.box(m, flood ? 0x8a7a22 : 0x6e1d16, 0.24, 0.34, 0.18, 0, 1.2, 0); metal.box(m, 0x101010, 0.19, 0.26, 0.02, 0, 1.2, -0.1); this.leverAt.push({ m: m.clone().multiply(at(0, 1.2, -0.12)), zone: z, flood }); }
      const mon = frame(`monitor_${z}`); if (mon) { const m = mon.m; metal.box(m, 0x2c302a, 1.16, 0.08, 0.56, 0, 0.72, 0); for (const k of [-1, 1]) metal.box(m, 0x1a1c18, 0.06, 0.72, 0.5, 0.52 * k, 0.36, 0); for (let i = -1; i <= 1; i++) { const s = m.clone().multiply(at(i * 0.37, 0.96, 0.08, -i * 0.22)); metal.box(s, 0x20231f, 0.35, 0.29, 0.22); lit.box(s, 0x0c2a1c, 0.29, 0.21, 0.004, 0, 0.01, -0.113); for (let l = 0; l < 4; l++) lit.box(s, 0x1d5a3a, 0.2 - l * 0.03, 0.006, 0.002, 0, -0.06 + l * 0.04, -0.117); } metal.box(m, 0x111210, 0.5, 0.03, 0.18, 0, 0.78, -0.16); metal.tube(m, 0x0b0b0b, 0.012, 1.0, 0.5, 0.5, 0.26, 0.2); }
      // Floodlight on its pole.
      const [lx, lz] = spot(z, REDLINE.outpost.lamp[0], REDLINE.outpost.lamp[1]), yaw = REDLINE.zones[z].yaw, pole = at(lx, G(lx, lz), lz, yaw);
      metal.tube(pole, 0x2b2e2a, 0.05, 3.4, 0, 1.7, 0); metal.box(pole, 0x3a3d36, 0.62, 0.36, 0.2, 0, 3.42, 0); for (const k of [-1, 1]) { metal.tube(pole, 0x23251f, 0.03, 1.1, 0.28 * k, 0.45, 0, 0, 0.55 * k); }
      cones.push(at(lx, G(lx, lz) + 3.42, lz, yaw, 1, 1, 1, 0.24)); const [gx, gz] = spot(z, 2, 17); pools.push(at(gx, G(gx, gz) + 0.04, gz, yaw, 8, 1, 10));
      // The mine at the way in, and its wire of light.
      const [cx, cz] = spot(z, REDLINE.outpost.claymore[0], REDLINE.outpost.claymore[1]), mine = at(cx, G(cx, cz), cz, yaw);
      metal.box(mine, 0x3c4428, 0.22, 0.13, 0.05, 1.9, 0.19, 0, 0); for (const k of [-1, 1]) metal.tube(mine, 0x1a1a14, 0.008, 0.15, 1.9 + 0.07 * k, 0.07, 0, 0, 0.3 * k); metal.tube(mine, 0x23251f, 0.02, 0.45, -2.1, 0.22, 0);
      wires.push(mine.clone().multiply(at(-0.1, 0.24, 0, 0, 4, 0.006, 0.006)));
      // Wire and stakes in front of the parapet.
      for (let i = -5; i <= 5; i++) { const a = i * 0.13, [x, zz] = spot(z, Math.sin(a) * 12.4, Math.cos(a) * 12.4); wire.push(at(x, G(x, zz), zz, yaw + a + (r() - 0.5) * 0.2, 1.25, 1, 1)); if (i % 2 === 0) beam(V(x, G(x, zz) - 0.1, zz), V(x + (r() - 0.5) * 0.2, G(x, zz) + 0.75, zz + (r() - 0.5) * 0.2), 0.08); }
      // Spent brass and rubble by the gun.
      for (let i = 0; i < 40; i++) { const [x, zz] = spot(z, (r() - 0.5) * 2.4, 7.2 + (r() - 0.5) * 1.6); metal.tube(at(x, G(x, zz) + 0.012, zz, r() * 6.28), 0x9a7630, 0.009, 0.06, 0, 0, 0, Math.PI / 2); }
    }
    const con = frame('console');
    if (con) { const m = con.m; metal.box(m, 0x2b302b, 1.8, 0.78, 0.8, 0, 0.39, 0); metal.box(m, 0x3d443d, 1.86, 0.07, 0.86, 0, 0.82, 0); for (let row = 0; row < 3; row++) for (let i = 0; i < 4; i++) { const s = m.clone().multiply(at(-0.6 + i * 0.4, 1.01 + row * 0.26, 0.12, 0, 1, 1, 1, -0.06)); metal.box(s, 0x171a17, 0.37, 0.24, 0.12); lit.box(s, (row * 4 + i) % 5 === 3 ? 0x141818 : 0x0d2c1e, 0.32, 0.19, 0.004, 0, 0, -0.064); lit.box(s, 0x25603f, 0.26, 0.005, 0.002, 0, -0.05 + ((i * 3 + row) % 5) * 0.022, -0.068); } for (let i = 0; i < 14; i++) lit.box(m, i % 4 === 0 ? 0x7a1808 : i % 3 === 0 ? 0x8a6a10 : 0x145a2a, 0.035, 0.012, 0.035, -0.65 + i * 0.1, 0.862, -0.28); }
    // The bunker inside: pipes, cable trays, caged bulbs; nothing stands out further than a hand from the walls.
    if (key.has('console')) {
      const b = REDLINE.bunker, h = b.half - 0.2;
      for (let side = 0; side < 4; side++) {
        const m = at(0, G(0, 0), 0, side * Math.PI / 2);
        metal.tube(m, 0x4a3b2c, 0.055, b.half * 2 - 0.5, 0, 2.92, h - 0.1, 0, Math.PI / 2); metal.tube(m, 0x252a27, 0.035, b.half * 2 - 0.5, 0, 2.74, h - 0.08, 0, Math.PI / 2); metal.box(m, 0x1b1d1a, b.half * 2 - 0.4, 0.04, 0.2, 0, 3.12, h - 0.1);
        for (const x of [-5.6, -2.4, 2.4, 5.6]) { metal.box(m, 0x222520, 0.1, 3.2, 0.08, x, 1.6, h - 0.02); metal.box(m, 0x151614, 0.16, 0.05, 0.14, x, 2.52, h - 0.08); lit.box(m, 0xb06a28, 0.07, 0.11, 0.07, x, 2.43, h - 0.09); for (const k of [-1, 1]) metal.box(m, 0x101010, 0.008, 0.16, 0.008, x + 0.05 * k, 2.43, h - 0.14); }
        for (const x of [-4.2, 4.2]) { metal.box(m, 0x4c5142, 0.9, 1.9, 0.22, x, 0.95, h); metal.box(m, 0x2a2d24, 0.02, 1.8, 0.23, x, 0.95, h); }
        lit.box(m, 0x6a5208, 1.9, 0.01, 0.12, 0, 0.02, h - 0.4);
      }
    }
    // Cables and junk on the floor of the trenches, flat.
    for (const z of OUTPOSTS) { const l = trench(z); for (let i = 1; i + 2 < l.length; i++) for (let k = 0; k < 5; k++) { const t = r(), x = l[i][0] + (l[i + 1][0] - l[i][0]) * t + (r() - 0.5) * 3, zz = l[i][2] + (l[i + 1][2] - l[i][2]) * t + (r() - 0.5) * 3; metal.box(at(x, G(x, zz) + 0.02, zz, r() * 6.28), r() < 0.5 ? 0x2a251c : 0x3a3d34, 0.1 + r() * 0.25, 0.025, 0.05 + r() * 0.1); } }

    const std = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.25 });
    // By the quarter of the map they lie in: what is behind you is not drawn.
    const quarters = (name: string, g: THREE.BufferGeometry, m: THREE.Material, list: THREE.Matrix4[], solid = false) => { for (let k = 0; k < 4; k++) { const some = list.filter(({ elements: e }) => (Math.abs(e[12]) > Math.abs(e[14]) ? e[12] > 0 ? 0 : 1 : e[14] > 0 ? 2 : 3) === k); if (some.length) { const mesh = this.inst(name, g, m, some, solid); mesh.computeBoundingSphere(); mesh.frustumCulled = true; } } };
    quarters('bags', bag(), pbr('canvas', { tint: 0x8d7a55 }), bags, true);
    quarters('timber', new THREE.BoxGeometry(1, 1, 1), pbr('timber', { tint: 0x8a7866 }), timber, true);
    // Coils are the most expensive thing out here: each for itself, and none beyond the fog.
    const strand = coil(), rows = strand.toNonIndexed(), steel = new THREE.MeshStandardMaterial({ color: 0x6b5446, roughness: 0.34, metalness: 0.75 }), coils = new Batch(steel, [rows], wire.map(m => ({ g: 0, at: m })), { name: 'redline_wire', far: 45 });
    this.group.add(coils.mesh); this.own.push(strand, rows, steel, coils); this.instances += wire.length;
    for (const [name, lump, m] of [['hardware', metal, std()], ['lamps', lit, new THREE.MeshBasicMaterial({ vertexColors: true })]] as const) { const mesh = new THREE.Mesh(lump.merge(), m); mesh.name = `redline_${name}`; mesh.matrixAutoUpdate = false; mesh.receiveShadow = true; this.group.add(mesh); this.own.push(mesh.geometry, m); }
    const plus = mergeGeometries([new THREE.BoxGeometry(0.3, 0.09, 0.02), new THREE.BoxGeometry(0.09, 0.3, 0.02)]); plus.translate(0, 0, -0.29);
    this.crosses = this.inst('crosses', plus, new THREE.MeshBasicMaterial({ color: 0xffffff }), crosses); crosses.forEach((_, i) => this.crosses.setColorAt(i, _c.set(0x35e070)));
    const lever = new THREE.BoxGeometry(0.035, 0.17, 0.035); lever.translate(0, 0.075, 0);
    this.levers = this.inst('levers', lever, new THREE.MeshStandardMaterial({ color: 0xb8b2a0, roughness: 0.3, metalness: 0.8 }), this.leverAt.map(l => l.m));
    this.wires = this.inst('claywire', new THREE.BoxGeometry(1, 1, 1), this.glow(0xff1a10, 0.9), wires);
    const beamGeo = new THREE.ConeGeometry(4, 18, 24, 1, true); beamGeo.translate(0, -9, 0); beamGeo.rotateX(-Math.PI / 2); shade(beamGeo, p => Math.max(0, 1 - p.z / 18) ** 2);
    const coneMat = this.glow(0xbfd2e0, 0.11); coneMat.vertexColors = true; this.cones = this.inst('floodcones', beamGeo, coneMat, cones);
    const disc = new THREE.CircleGeometry(1, 28); disc.rotateX(-Math.PI / 2); shade(disc, p => Math.hypot(p.x, p.z) < 0.5 ? 1 : 0);
    const poolMat = this.glow(0x6c7c86, 0.16); poolMat.vertexColors = true; poolMat.polygonOffset = true; poolMat.polygonOffsetFactor = -2; this.pools = this.inst('floodpools', disc, poolMat, pools);

    // Vents in the ceiling: a grate that drops open, smoke, a red light going round.
    this.vents = w.landmarks.filter(l => l.key === 'vent').map(l => l.p);
    const slats = mergeGeometries([...Array.from({ length: 6 }, (_, i) => new THREE.BoxGeometry(1.1, 0.03, 0.07).translate(0, 0, 0.08 + i * 0.19)), ...[-0.56, 0.56].map(x => new THREE.BoxGeometry(0.07, 0.06, 1.2).translate(x, 0, 0.6))]);
    this.flaps = this.inst('grates', slats, new THREE.MeshStandardMaterial({ color: 0x3b3f3a, roughness: 0.45, metalness: 0.7 }), this.vents.map(v => at(v[0], v[1] - 0.04, v[2] - 0.6)));
    const sweep = new THREE.ConeGeometry(0.45, 2.6, 12, 1, true); sweep.translate(0, -1.3, 0); sweep.rotateX(-Math.PI / 2 + 0.45); shade(sweep, p => Math.max(0, 1 - Math.hypot(p.x, p.y, p.z) / 2.6));
    const sweepMat = this.glow(0xff1c0c, 0.35); sweepMat.vertexColors = true; this.spins = this.inst('beacons', sweep, sweepMat, this.vents.map(v => at(v[0] + 0.75, v[1] - 0.15, v[2]))); this.spins.visible = false;

    // Handprints on the blast doors.
    const marks: THREE.Matrix4[] = [];
    for (const d of w.breakables) {
      if (d.kind !== 'door' || Math.hypot(d.p[0], d.p[2]) > 12) continue; const list: THREE.Matrix4[] = [];
      for (const k of [-1, 1]) { const off = d.half[2] + 0.012; list.push(at(d.p[0] + Math.sin(d.yaw) * off * k, d.p[1] + 1.25 + 0.1 * k, d.p[2] + Math.cos(d.yaw) * off * k, d.yaw + (k < 0 ? Math.PI : 0), 1.1, 1.1, 1)); }
      this.doors.push({ id: d.id, a: marks.length, marks: list }); marks.push(...list);
    }
    const tex = handTexture(); this.own.push(tex);
    this.hands = this.inst('handprints', new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 0.1, polygonOffset: true, polygonOffsetFactor: -2 }), marks);

    this.dead(w, corpses, ropes);
    this.inst('ropes', new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x3a3022, roughness: 0.9 }), ropes);
  }

  /** Pits by the outposts, guards over the sandbags, what hangs in the caves, what lies in the trenches. */
  private dead(w: WorldInit, corpses: Corpses, ropes: THREE.Matrix4[]) {
    const r = seeded(77), G = (x: number, z: number) => this.kit.ground(x, z), look = () => Math.floor(r() * 4);
    if (!w.interacts.some(t => t.key === 'console')) return;
    for (const z of OUTPOSTS) {
      const yaw = REDLINE.zones[z].yaw;
      for (let i = 0; i < 6; i++) { const [x, zz] = spot(z, 13 + (r() - 0.5) * 2.2, -3 + (r() - 0.5) * 3); corpses.prop(look(), at(x, G(x, zz) - 0.04 + (i % 3) * 0.07, zz, r() * 6.28), r() < 0.25 ? 1 : 0, undefined, z * 31 + i); }
      for (const a of [-0.63, 0.63]) {
        const [x, zz] = spot(z, Math.sin(a) * REDLINE.outpost.parapet, Math.cos(a) * REDLINE.outpost.parapet), k = r();
        corpses.prop(0, at(x, G(x, zz), zz, yaw + a), 0, (s, tw) => {
          s.nodes['hips'].position.set(0, 1.12, -0.12); s.set('hips', 1.15, 0, 0.1 * (k - 0.5)); s.set('spine_01', 0.5); s.set('spine_02', 0.45); s.set('head', 0.4, 0.6 * (k - 0.5), 0.3); s.set('jaw', 0.5);
          for (const [side, m] of [['l', 1], ['r', -1]] as const) { s.set(`upperArm_${side}`, -2.0 - 0.3 * k * m, 0, m * 0.25); s.set(`forearm_${side}`, -0.3); s.set(`hand_${side}`, -0.4 * (side === 'r' ? 1 + tw : 1)); s.set(`thigh_${side}`, -1.15 + 0.2 * m * k, 0, m * 0.08); s.set(`shin_${side}`, 0.25 + (side === 'l' ? 0.18 * tw : 0)); s.set(`foot_${side}`, 0.6); }
        });
      }
      const c = cave(z);
      for (let i = 0; i < 3; i++) {
        const at0 = c[3 + i * 2], next = c[4 + i * 2], dx = next[0] - at0[0], dz = next[2] - at0[2], len = Math.hypot(dx, dz), side = i % 2 ? 1 : -1, off = REDLINE.cave.half - 0.14;
        const x = (at0[0] + next[0]) / 2 + dz / len * off * side, zz = (at0[2] + next[2]) / 2 - dx / len * off * side, roof = at0[1] + REDLINE.cave.roof, k = r();
        corpses.prop(i === 1 ? 1 : look(), at(x, roof - 2.3, zz, Math.atan2(dx, dz)), 8 | (k < 0.3 ? 1 : 0), s => {
          for (const [n, m] of [['l', 1], ['r', -1]] as const) { s.set(`upperArm_${n}`, 0, 0, m * 3.02); s.set(`forearm_${n}`, 0, 0, m * 0.1); s.set(`thigh_${n}`, -0.05 * m, 0, m * 0.03); s.set(`foot_${n}`, 0.7); }
          s.set('head', 0.55, 0, (k - 0.5) * 0.9); s.set('neck', 0.3); s.set('jaw', 0.55);
        });
        ropes.push(at(x, roof - 0.14, zz, 0, 0.025, 0.3, 0.025));
      }
      const l = trench(z); for (let i = 0; i < 1; i++) { const a = l[3], b = l[4], x = a[0] + (b[0] - a[0]) * 0.5, zz = a[2] + (b[2] - a[2]) * 0.5; corpses.prop(look(), at(x + (r() - 0.5), G(x, zz) - 0.03, zz + (r() - 0.5), r() * 6.28), 0, undefined, 500 + z); this.splat.decal(x, zz, 1.7, G(x, zz)); }
      for (let i = 0; i < 5; i++) { const [x, zz] = spot(z, (r() - 0.5) * 9, 9.8 + r() * 4); this.splat.decal(x, zz, 0.8 + r(), G(x, zz)); }
    }
  }

  snapshot(s: Snapshot) {
    if (!s.breakables) return;
    for (const d of this.doors) { const b = s.breakables.find(b => b.id === d.id); if (!b) continue; const gone = b.hp <= 0 || b.on; d.marks.forEach((m, i) => this.hands.setMatrixAt(d.a + i, gone ? _m.makeScale(0, 0, 0) : m)); this.hands.instanceMatrix.needsUpdate = true; }
  }
  update(dt: number, red: RedlineSnap | null, gentle: boolean, corpses: Corpses) {
    const t = this.kit.time.value, over = !!red?.zones[0]?.overrun;
    for (let i = 0; i < this.crosses.count; i++) this.crosses.setColorAt(i, _c.set((red?.gear[i]?.med_cd ?? 0) > 0 ? 0x10281a : 0x35e070)); if (this.crosses.instanceColor) this.crosses.instanceColor.needsUpdate = true;
    for (let i = 0; i < this.leverAt.length; i++) { const l = this.leverAt[i], g = red?.gear[l.zone], up = !!g && (l.flood ? g.flood > 0 : g.armed); this.levers.setMatrixAt(i, _m.copy(l.m).multiply(_new.makeRotationX(up ? -0.6 : -2.5))); }
    this.levers.instanceMatrix.needsUpdate = true;
    this.only(this.wires, i => !!red?.gear[i + 1]?.armed); this.only(this.cones, i => (red?.gear[i + 1]?.flood ?? 0) > 0); this.only(this.pools, i => (red?.gear[i + 1]?.flood ?? 0) > 0);
    this.open = THREE.MathUtils.clamp(this.open + (over ? dt * 2.5 : -dt * 0.6), 0, 1); this.spins.visible = over;
    for (let i = 0; i < this.vents.length; i++) {
      const v = this.vents[i]; this.flaps.setMatrixAt(i, _m.compose(_p.set(v[0], v[1] - 0.04, v[2] - 0.6), _q.setFromEuler(_e.set(this.open * 1.45, 0, 0)), _s.set(1, 1, 1)));
      if (over) { this.spins.setMatrixAt(i, _m.compose(_p.set(v[0] + 0.75, v[1] - 0.15, v[2]), _q.setFromEuler(_e.set(0, gentle ? i * 2 : t * 4.5 + i * 3, 0)), _s.set(1, 1, 1))); }
    }
    this.flaps.instanceMatrix.needsUpdate = true; this.spins.instanceMatrix.needsUpdate = true;
    if (over && (this.smoke -= dt) <= 0) { this.smoke = 0.12; for (const v of this.vents) this.splat.puff(_p.set(v[0] + this.rnd() - 0.5, v[1] - 0.2, v[2] + this.rnd() - 0.5), _s.set(0, -0.7, 0), 1, 0.5, 0.4, 0x23231f, 1.6, 0.1); }
    // Now and then one of the dead moves a finger.
    if ((this.twitch -= dt) <= 0) { this.twitch = 4 + this.rnd() * 9; this.twitching = 0.5; this.who = Math.floor(this.rnd() * 64); }
    if (this.twitching > 0) { this.twitching = Math.max(0, this.twitching - dt); corpses.twitch(this.who, this.twitching > 0 ? Math.abs(Math.sin(this.twitching * 26)) : 0); }
  }
  private stored = new Map<THREE.InstancedMesh, { all: THREE.Matrix4[]; mask: number }>();
  /** Shows the instances `on` says, and hides the others. */
  private only(mesh: THREE.InstancedMesh, on: (i: number) => boolean) {
    let s = this.stored.get(mesh); if (!s) { s = { all: [], mask: -1 }; for (let i = 0; i < mesh.count; i++) { const m = new THREE.Matrix4(); mesh.getMatrixAt(i, m); s.all.push(m); } this.stored.set(mesh, s); }
    let mask = 0; for (let i = 0; i < s.all.length; i++) if (on(i)) mask |= 1 << i;
    mesh.visible = mask !== 0; if (mask === s.mask) return; s.mask = mask; s.all.forEach((m, i) => mesh.setMatrixAt(i, mask & 1 << i ? m : _m.makeScale(0, 0, 0))); mesh.instanceMatrix.needsUpdate = true;
  }
  dispose() { this.group.removeFromParent(); for (const o of this.own) o.dispose(); this.own.length = 0; this.stored.clear(); }
}
const _new = new THREE.Matrix4();
/** Vertex colours as brightness, for additive light that fades out. */
function shade(g: THREE.BufferGeometry, k: (p: THREE.Vector3) => number) {
  const a = g.attributes.position, c = new Float32Array(a.count * 3), p = new THREE.Vector3(); for (let i = 0; i < a.count; i++) { const v = k(p.fromBufferAttribute(a, i)); c.set([v, v, v], i * 3); } g.setAttribute('color', new THREE.BufferAttribute(c, 3));
}
