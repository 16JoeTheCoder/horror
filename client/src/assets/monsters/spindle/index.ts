// The Spindle: stands still while it is looked at, and walks on whatever is there: floor, wall, ceiling.
import * as THREE from 'three';
import type { ArchetypeBody, ArchetypeModel } from '../../../horror/types';
import { aim, hair, hairOf, Kit, luck, reach, smooth, twitch, type Bones, type Figure } from '../confessor/kit';
import albedo from './albedo.webp?url';
import normal from './normal.webp?url';
import orm from './orm.webp?url';
import model from './spindle.glb?url';

const HEAD = new THREE.Vector3(0, 2.560, 0.150), { lerp } = THREE.MathUtils, V = () => new THREE.Vector3(), _a = V();

class Body implements ArchetypeBody {
  readonly root: THREE.Object3D; readonly mouth = new THREE.Object3D(); private b: Bones; private seed: number; private step = 0; private low = 0; private hit = 0; private open = 0; private grab = 0; private wall = 0; private live = 1; private clock = 0;
  private to = V(); private out = V(); private m = new THREE.Matrix4();
  constructor(private f: Figure, n: number) { this.b = f.bones; this.seed = n * 2.3; this.root = f.root; f.bones.jaw.add(this.mouth); this.mouth.position.set(0, -0.05, 0.08); for (const m of f.meshes) m.castShadow = m.receiveShadow = true; }
  update(p: Parameters<ArchetypeBody['update']>[0], c: Parameters<ArchetypeBody['update']>[1]) {
    const { b, f } = this, r = f.rest, hurt = p.state === 'recoil' || p.state === 'stagger', up = p.phase === 4, on = p.state === 'chase' || p.state === 'windup' || p.state === 'attack', ease = (k: number) => 1 - Math.exp(-c.dt * k);
    // Lit and looked at it does not move at all, not even to breathe. Its time stands still with it.
    this.live += ((up || hurt || p.speed > 0.15 || p.state === 'windup' || p.state === 'attack' ? 1 : 0) - this.live) * ease(18); this.clock += c.dt * this.live; const t = this.clock + this.seed;
    this.low += ((p.speed > 3 && !up ? 1 : 0) - this.low) * ease(6); this.hit += ((hurt ? 1 : 0) - this.hit) * ease(hurt ? 20 : 4); this.grab += ((p.state === 'windup' ? 0.75 : p.state === 'attack' ? 1 : 0) - this.grab) * ease(12); this.wall += ((up ? 1 : 0) - this.wall) * ease(up ? 60 : 9); this.step += p.speed * c.dt / lerp(1.5, 2.3, this.low) * 6.283;
    const mouth = Math.max(p.voice, hurt ? 1 : p.state === 'attack' ? 0.9 : on ? 0.45 + 0.20 * Math.max(0, Math.sin(t * 26)) : up ? 0.12 : 0.04); this.open += (mouth - this.open) * ease(18);
    const L = this.low * (1 - this.wall), W = this.wall, h = this.hit, G = this.grab * (1 - h), shake = Math.sin(t * 57) * h * (c.gentle ? 0.3 : 1), bob = Math.abs(Math.sin(this.step)) * 0.05, q = this.step;
    // Standing it stoops; running it is a table with four legs that are far too long; on a wall it hangs by its feet, its back to the stone.
    b.hips.position.set(0, lerp(lerp(r.hips.y - 0.16, 0.86, L) + bob * (0.4 + L) - 0.10 * h, 0.05, W), lerp(-0.12 - 0.25 * L, 0.12, W)); b.hips.rotation.set(lerp(lerp(0.12, 1.18, L) - 0.45 * h, 0, W), 0, lerp(0.05 * Math.sin(q) * (1 - L) + 0.10 * Math.sin(q) * L, Math.PI, W)); b.spine.rotation.set(0.22 * (1 - L) * (1 - W) - 0.45 * h + 0.14 * G, 0.10 * Math.sin(q) * L, 0.05 * shake); b.chest.rotation.set(0.28 * (1 - L) * (1 - W) - 0.30 * h - 0.10 * W + 0.010 * Math.sin(t * 1.4), 0, 0.04 * Math.sin(q + 1) * (1 - W));
    // The neck: broken to one side. Now and then it puts the head on the other shoulder, all in one go.
    const flip = Math.sin(t * 0.37 + this.seed) > 0.55 ? -1 : 1, roll = lerp(1.0, flip, smooth(0.5, 0.6, Math.abs(Math.sin(t * 0.185 + this.seed)))), look = 1 - 0.55 * L, tick = twitch(t, 2.6, this.seed) * 0.10 * this.live;
    b.neck.rotation.set(lerp(0.10 - 0.62 * L, -0.12, W) - 0.4 * h - 0.10 * G, 0, (0.46 * roll + tick) * look * (1 - W) + 0.10 * W * Math.sin(t * 0.8) + 0.25 * shake); b.neck2.rotation.set(lerp(-0.05 - 0.55 * L, -0.10, W) - 0.4 * h, 0, (0.60 * roll - tick) * look * (1 - W) + 0.22 * W * roll); b.head.rotation.set(lerp(-0.36 - 0.12 * L, 0.10, W) - 0.25 * h + 0.10 * twitch(t, 1.9, this.seed + 5) * this.live, 0.10 * twitch(t, 1.3, this.seed + 9) * this.live, (0.52 * roll + tick) * look * (1 - W) + 0.35 * W * twitch(t, 0.5, this.seed) + 0.3 * shake);
    b.jaw.rotation.x = 0.72 * this.open; b.jaw.position.y = r.jaw.y - 0.034 * this.open; b.hair.rotation.set(0.5 * L + 0.05 * Math.sin(t * 2.1), 0, lerp(-1.4 * roll * look, Math.PI, W) + 0.06 * Math.sin(t * 1.7)); b.rag.rotation.set(lerp(-0.12 - 1.05 * L + 0.18 * Math.sin(q), 0, W), 0, 0.05 * Math.sin(t * 1.9)); b.ragB.rotation.set(lerp(-0.10 - 0.8 * L + 0.14 * Math.sin(q + 1), 0, W), 0, 0.05 * Math.sin(t * 1.6 + 1)); if (W > 0.5) { b.rag.rotation.x = 2.5; b.ragB.rotation.x = -2.6; }
    this.root.updateWorldMatrix(true, false); this.m.copy(this.root.matrixWorld); b.hips.updateWorldMatrix(false, true); const at = (x: number, y: number, z: number) => this.to.set(x, y, z).applyMatrix4(this.m), side = (x: number, y: number, z: number) => this.out.set(x, y, z).transformDirection(this.m);
    for (const s of ['L', 'R'] as const) {
      const o = s === 'L' ? 1 : -1, ph = q + (o > 0 ? 0 : Math.PI), swing = Math.max(0, Math.sin(ph)), z = Math.cos(ph), k = Math.min(1, p.speed / 1.2);
      // Feet. Swing forward in the air, stand and slide back on the floor.
      at(lerp(o * lerp(0.17, 0.46, L), o * 0.34, W), lerp(0.085 + swing * lerp(0.13, 0.26, L) * k + 0.25 * h * (o > 0 ? 1 : 0), 0.32 + 0.05 * o, W), lerp(lerp(0.02, -0.30, L) + z * lerp(0.36, 0.62, L) * k, -0.12, W)); reach(b[`leg${s}`], b[`shin${s}`], b[`foot${s}`], this.to, side(o * lerp(0.35, 1.0, Math.max(L, W)), 0.9 * L - 0.4 * W, lerp(1, 0.25, L) + 0.4 * W)); b[`foot${s}`].rotation.set(lerp(lerp(0.05, -0.5, L) - 0.5 * swing * k, 2.4, W), 0, 0);
      // Hands. Walking they hang and drag; running they are the front legs; and then they are at your throat.
      const pa = ph + Math.PI, sa = Math.max(0, Math.sin(pa)), za = Math.cos(pa), hx = o * lerp(lerp(0.30, 0.52, L), 0.70, W), hang = 0.26 + 0.05 * Math.sin(t * 1.1 + o); let x = hx, y = lerp(lerp(hang, 0.20, L) + sa * 0.34 * L, o > 0 ? -1.55 : -0.95, W), zz = lerp(lerp(0.26 + za * 0.20 * k, 0.98 + za * 0.70, L), -0.10, W);
      x = lerp(x, o * (0.20 + 0.03 * Math.sin(t * 19)), G); y = lerp(y, 1.52 + 0.10 * o, G); zz = lerp(zz, p.state === 'attack' ? 1.45 : 0.85, G); x += o * 0.55 * h; y += 1.6 * h; zz -= 0.35 * h;
      // The second elbow stands above the hand on the floor, and beside it on a wall.
      const lift = lerp(lerp(0.40, 0.36, L), 0.20, W) * (1 - G) + 0.10 * G; at(x + o * lerp(0.06, 0.22, Math.max(L, W)), y + lift, zz - 0.10 * (1 - W) - 0.32 * G + 0.16 * W); reach(b[`arm${s}`], b[`fore${s}`], b[`wrist${s}`], this.to, side(o * 1.0, lerp(0.15, 1.3, L) * (1 - h), lerp(-0.7, -0.15, L) + 0.5 * W)); at(x, y, zz); b[`wrist${s}`].getWorldPosition(_a); aim(b[`wrist${s}`], b[`hand${s}`], this.to.sub(_a));
      b[`hand${s}`].rotation.set(lerp(lerp(0.15, 1.15, L), 0.4, W) * (1 - G) + 1.0 * G, o * lerp(-1.2, -2.9, Math.max(L, G, W)), 0); const drum = this.live * 0.16; for (let i = 0; i < 5; i++) for (const [j, n] of (['a', 'b', 'c'] as const).entries()) b[`f${i}${n}${s}`].rotation.set(-(lerp(0.16, 0.05, L) + 0.12 * j) * (1 - 0.4 * G) - drum * Math.max(0, Math.sin(t * 5.2 + i * 0.9 + o)) * (1 - L) + 0.2 * h, 0, j || !i ? 0 : (2.5 - i) * -o * 0.10 * Math.max(L, G, W));
    }
  }
  dispose() { for (const m of this.f.meshes) m.skeleton.dispose(); }
}

export async function load(): Promise<ArchetypeModel> {
  const kit = await Kit.load(model, albedo, normal, orm), mats = { hair: hairOf(0x1a1613, hair()) }; kit.face('close').parts('close').face('body', 3, HEAD).parts('body');
  // Hair in wet strands, rooted all over the back of the skull. In the close-up it is written upside down, because so is the head.
  const lock = (rig: 'close' | 'body', i: number, n: number) => { const a = (luck(i + 3) * 2 - 1) * 2.7, y = 0.055 + 0.080 * luck(i + 31), near = Math.abs(a) < 0.75 ? 0.75 : 1, w = (0.012 + 0.020 * luck(i + 57)) * (n > 30 ? 1 : 1.7), len = (rig === 'close' ? 0.30 : 0.36) * (0.45 + 0.75 * luck(i + 77)) * near, k = Math.sqrt(Math.max(0.05, 1 - (y / 0.152) ** 2)) * 1.06, x0 = Math.sin(a) * 0.076 * k, z0 = -0.028 + Math.cos(a) * (Math.cos(a) > 0 ? 0.112 : 0.100) * k, up = rig === 'close' ? 1 : -1, O = rig === 'body' ? HEAD : new THREE.Vector3(), rows = n > 30 ? 9 : 6, wave = luck(i + 91) * 6;
    kit.sheet(rig, 'hair', rows, 3, (u, v) => { const s = (u - 0.5) * 2 * w * (1 - 0.45 * v), over = up > 0 ? Math.min(1, v * 2.4) : 0, bulge = 0.020 * Math.sin(Math.min(1, v * 3) * 1.57), x = x0 * (1 + 0.10 * v - 0.35 * over) + Math.cos(a) * s + 0.016 * Math.sin(v * 6 + wave) * v + Math.sin(a) * bulge, z = z0 * (1 - 0.35 * over) - Math.sin(a) * s + Math.cos(a) * bulge + 0.012 * Math.sin(v * 5 + wave * 2) * v, yy = up > 0 ? y + len * v + 0.03 * over : y + 0.012 * Math.sin(v * 3) - len * v * v - 0.25 * len * v; return { p: [O.x + x, O.y + yy, O.z + z], uv: [(i * 0.137) % 1 + (u - 0.5) * 0.30, v * 0.98], on: rig === 'body' ? [['head', 1 - smooth(0.1, 0.5, v)], ['hair', smooth(0.1, 0.5, v)]] : [['head', 1]], tint: 0.6 + 0.8 * luck(i + 5) }; }); };
  for (let i = 0; i < 64; i++) lock('close', i, 64); for (let i = 0; i < 26; i++) lock('body', i, 26);
  let n = 0, spare: Figure | null = kit.figure('body', mats); const near = kit.figure('close', mats); kit.done(); near.root.userData.figure = near;
  return { body: () => { const f = spare ?? kit.figure('body', mats); spare = null; return new Body(f, ++n); }, close: () => near.root };
}
