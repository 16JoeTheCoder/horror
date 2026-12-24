// The Confessor: 2.4 m of black habit that glides, and a porcelain face behind gauze.
import * as THREE from 'three';
import type { ArchetypeBody, ArchetypeModel } from '../../../horror/types';
import albedo from './albedo.webp?url';
import model from './confessor.glb?url';
import { gauze, Kit, smooth, twitch, veilOf, type Figure } from './kit';
import normal from './normal.webp?url';
import orm from './orm.webp?url';

const HEAD = new THREE.Vector3(0, 2.150, 0.045), { lerp } = THREE.MathUtils;

/** What of it moves by itself. It has no steps: whatever carries it is under the cloth. */
class Body implements ArchetypeBody {
  readonly root: THREE.Object3D; readonly mouth = new THREE.Object3D(); private seed: number; private run = 0; private hit = 0; private open = 0; private reach = 0; private yaw = 0; private turn = 0;
  constructor(private f: Figure, n: number) { this.seed = n * 1.7; this.root = f.root; f.bones.jaw.add(this.mouth); this.mouth.position.set(0, -0.06, 0.08); for (const m of f.meshes) { m.castShadow = m.name === 'skin'; m.receiveShadow = true; } }
  update(p: Parameters<ArchetypeBody['update']>[0], c: Parameters<ArchetypeBody['update']>[1]) {
    const { bones: b, rest: r } = this.f, t = c.time + this.seed, ease = 1 - Math.exp(-c.dt * 7), hurt = p.state === 'recoil' || p.state === 'stagger', on = p.state === 'chase' || p.state === 'windup' || p.state === 'attack', still = p.phase === 4;
    this.run += (Math.min(1.2, p.speed / 5.5) - this.run) * ease; this.hit += ((hurt ? 1 : 0) - this.hit) * (1 - Math.exp(-c.dt * (hurt ? 22 : 4))); this.reach += ((p.state === 'attack' ? 1.25 : p.state === 'windup' ? 1 : p.state === 'chase' ? 0.72 : 0) - this.reach) * ease;
    const mouth = Math.max(p.voice, hurt ? 1 : p.state === 'attack' ? 0.95 : on ? 0.55 + 0.12 * Math.sin(t * 17) : 0.03 + 0.03 * Math.sin(t * 7.3) * Math.sin(t * 1.9)); this.open += (mouth - this.open) * (1 - Math.exp(-c.dt * 16));
    let d = p.yaw - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.yaw = p.yaw; this.turn = lerp(this.turn, Math.max(-1, Math.min(1, d / Math.max(0.004, c.dt) * 0.3)), ease);
    const h = this.hit, k = this.run, shake = h * (c.gentle ? 0.3 : 1), rattle = Math.sin(t * 53) * shake;
    // Upright and gliding; the faster it is, the more it hangs forward out of its own cloth.
    b.hips.position.y = r.hips.y + 0.035 * Math.sin(t * 1.1) * (still ? 0.2 : 1) + 0.03 * k; b.hips.rotation.set(0.20 * k - 0.26 * h, 0, 0.03 * Math.sin(t * 0.7)); b.spine.rotation.set(0.10 * k + 0.10 * this.reach - 0.30 * h, 0.05 * Math.sin(t * 0.5), 0); b.chest.rotation.set(0.10 + 0.08 * this.reach - 0.34 * h + 0.012 * Math.sin(t * 1.6), 0, rattle * 0.03);
    const tip = still || !on ? twitch(t, 0.35, this.seed) : 0; b.neck.rotation.set(-0.14 * k - 0.12 * this.reach - 0.42 * h, -this.turn * 0.35, 0.30 * tip + rattle * 0.10); b.head.rotation.set(0.10 - 0.15 * k - 0.12 * this.reach - 0.45 * h, 0.25 * twitch(t, 0.5, this.seed + 3) * (on ? 0.2 : 1), 0.22 * tip + 0.05 * Math.sin(t * 31) * this.reach * (c.gentle ? 0.2 : 1));
    b.jaw.rotation.x = 0.92 * this.open; b.jaw.position.y = r.jaw.y - 0.055 * smooth(0.3, 1, this.open);
    for (const s of ['L', 'R'] as const) {
      const q = s === 'L' ? 1 : -1, w = this.reach * (s === 'L' ? 1 : 0.86) * (1 - h), sway = Math.sin(t * 0.9 + q); b[`arm${s}`].rotation.set(-1.32 * w + 0.35 * k * (1 - w) + 0.5 * h, 0, q * (0.10 + 0.10 * w + 0.95 * h) + 0.02 * sway); b[`fore${s}`].rotation.set(-0.22 - 0.32 * w - 0.7 * h, 0, -q * 0.10 * (1 - h)); b[`hand${s}`].rotation.set(0.10 + 0.55 * w, q * lerp(-1.35, -2.9, w), q * 0.05);
      for (let i = 0; i < 5; i++) for (const [n, j] of [['a', 0], ['b', 1], ['c', 2]] as const) b[`f${i}${n}${s}`].rotation.set(-(0.10 + 0.10 * j) * (1 - 0.5 * w) - 0.09 * Math.max(0, Math.sin(t * 2.3 + i * 1.1 + q)) * (1 + 2 * w) + 0.10 * h, 0, (i - 2) * 0.05 * w * (j ? 0 : -q));
    }
    // Cloth is late: it trails behind what it hangs on, and it breathes when nothing moves.
    const air = (a: number) => 0.035 * Math.sin(t * 1.3 + a) + 0.02 * Math.sin(t * 2.9 + a * 2); for (const [n, x, z] of [['F', 1, 0], ['B', 1, 0], ['L', 0, 1], ['R', 0, 1]] as const) { const a = n.charCodeAt(0); b[`hem${n}`].rotation.set(0.42 * k * (n === 'F' ? 0.6 : 1) + air(a) * x - 0.35 * h, 0, air(a + 2) * z + 0.25 * this.turn * k); b[`low${n}`].rotation.set(0.36 * k + 1.4 * air(a + 1) * x + 0.03 * Math.sin(t * 9 + a) * k - 0.3 * h, 0, 1.4 * air(a + 3) * z + 0.2 * this.turn * k); }
    b.veil.rotation.set(0.10 * k - 0.6 * h - 0.12 * this.open + air(1) * 0.7, 0, 0.5 * air(4)); b.veil2.rotation.set(0.30 * k - 0.8 * h + 1.3 * air(2), 0, air(5)); b.tail.rotation.set(0.55 * k + 0.5 * h + air(6), 0, air(7)); b.tail2.rotation.set(0.45 * k + air(8) + 0.05 * Math.sin(t * 8) * k, 0, 1.4 * air(9));
  }
  dispose() { for (const m of this.f.meshes) m.skeleton.dispose(); }
}

export async function load(): Promise<ArchetypeModel> {
  const kit = await Kit.load(model, albedo, normal, orm), cloth = gauze(), mats = { veil: veilOf(0x8f8d88, cloth, 0.5) };
  kit.face('close').parts('close').face('body', 3, HEAD).parts('body');
  // The gauze before its face: two layers, hung over the edge of the hood.
  for (const [off, w, len, tint] of [[0, 1, 0.46, 1], [0.020, 0.92, 0.36, 0.7]]) kit.sheet('body', 'veil', 9, 11, (u, v) => { const s = (u - 0.5) * 2 * w, a = s * 1.25; return { p: [Math.sin(a) * (0.112 + 0.02 * v), HEAD.y + 0.118 - len * v - 0.035 * s * s, HEAD.z + 0.018 + Math.cos(a) * (0.098 + 0.030 * smooth(0, 0.3, v)) + off + 0.010 * Math.sin(u * 19 + off * 90) * v], uv: [u * 0.9 + off * 9, 0.25 + 0.75 * v], on: [['veil', 1 - smooth(0.3, 0.8, v)], ['veil2', smooth(0.3, 0.8, v)]], tint }; });
  let n = 0; const first = kit.figure('body', mats), near = kit.figure('close', mats); kit.done(); let spare: Figure | null = first; near.root.userData.figure = near; near.root.userData.gauze = cloth;
  return { body: () => { const f = spare ?? kit.figure('body', mats); spare = null; return new Body(f, ++n); }, close: () => near.root };
}
