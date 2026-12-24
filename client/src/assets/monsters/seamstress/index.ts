// The Seamstress: she cannot see you, so she holds her head still and turns an ear. Everything else on her keeps sewing.
import * as THREE from 'three';
import type { ArchetypeBody, ArchetypeModel } from '../../../horror/types';
import { aim, hair, hairOf, Kit, luck, reach, smooth, twitch, type Bones, type Figure } from '../confessor/kit';
import albedo from './albedo.webp?url';
import normal from './normal.webp?url';
import orm from './orm.webp?url';
import model from './seamstress.glb?url';

const HEAD = new THREE.Vector3(0, 1.695, 0.040), { lerp } = THREE.MathUtils, V = () => new THREE.Vector3(), _a = V();

class Body implements ArchetypeBody {
  readonly root: THREE.Object3D; readonly mouth = new THREE.Object3D(); private b: Bones; private seed: number; private step = 0; private run = 0; private hit = 0; private open = 0; private grab = 0; private sit = 0; private to = V(); private out = V(); private m = new THREE.Matrix4();
  constructor(private f: Figure, n: number) { this.b = f.bones; this.seed = n * 3.1; this.root = f.root; f.bones.jaw.add(this.mouth); this.mouth.position.set(0, -0.05, 0.08); for (const m of f.meshes) m.castShadow = m.receiveShadow = true; }
  update(p: Parameters<ArchetypeBody['update']>[0], c: Parameters<ArchetypeBody['update']>[1]) {
    const { b, f } = this, r = f.rest, t = c.time + this.seed, hurt = p.state === 'recoil' || p.state === 'stagger', on = p.state === 'chase' || p.state === 'windup' || p.state === 'attack', up = p.phase === 4, ease = (k: number) => 1 - Math.exp(-c.dt * k);
    this.run += (Math.min(1, p.speed / 5) - this.run) * ease(7); this.hit += ((hurt ? 1 : 0) - this.hit) * ease(hurt ? 20 : 4); this.grab += ((p.state === 'windup' ? 0.7 : p.state === 'attack' ? 1 : 0) - this.grab) * ease(13); this.sit += ((up ? 1 : 0) - this.sit) * ease(12); this.step += p.speed * c.dt / lerp(1.05, 1.9, this.run) * 6.283;
    // Her teeth: two knocks and a pause, and the pause gets shorter when she has heard something.
    const beat = (t * lerp(1.1, 2.4, on ? 1 : 0)) % 1, knock = Math.max(0, Math.sin(beat * 25.13)) * (beat < 0.25 ? 1 : 0), mouth = Math.max(p.voice, hurt ? 1 : p.state === 'attack' ? 1 : p.state === 'windup' ? 0.75 : 0.10 + 0.24 * knock + (on ? 0.10 : 0)); this.open += (mouth - this.open) * ease(34);
    const k = this.run, h = this.hit, G = this.grab * (1 - h), S = this.sit, q = this.step, walk = Math.min(1, p.speed / 0.9), shake = Math.sin(t * 59) * h * (c.gentle ? 0.3 : 1), wander = 1 - Math.max(k, G, h);
    b.hips.position.set(0, lerp(r.hips.y - 0.10 - 0.07 * k + 0.035 * Math.abs(Math.sin(q)) * walk - 0.10 * h, 0.34, S), -0.08 - 0.10 * k); b.hips.rotation.set(0.20 + 0.28 * k - 0.35 * h + 0.25 * S, 0.12 * Math.sin(q) * walk, 0.05 * Math.sin(q) * walk + 0.04); b.spine.rotation.set(0.38 + 0.10 * k - 0.55 * h + 0.35 * S, -0.10 * Math.sin(q) * walk, 0.05); b.chest.rotation.set(0.36 - 0.16 * k + 0.012 * Math.sin(t * 2.2) - 0.45 * h + 0.10 * G + 0.25 * S, -0.10 * Math.sin(q) * walk, -0.06 + 0.05 * shake);
    // An ear to one side, held; then to the other side, at once.
    const ear = twitch(t, 0.55, this.seed), tick = twitch(t, 3.1, this.seed + 4) * 0.06; b.neck.rotation.set(-0.30 - 0.12 * k - 0.45 * h - 0.10 * G - 0.4 * S, 0.40 * ear * wander, 0.22 * ear * wander + 0.12 * shake); b.head.rotation.set(-0.36 - 0.12 * k - 0.45 * h - 0.3 * S + tick, 0.30 * ear * wander + tick, 0.36 * ear * wander + 0.10 * Math.sin(t * 27) * G * (c.gentle ? 0.2 : 1) + 0.2 * shake);
    b.jaw.rotation.x = 0.98 * this.open; b.jaw.position.y = r.jaw.y - 0.030 * smooth(0.4, 1, this.open); b.thread.rotation.set(0.75 + 0.35 * k + 0.05 * Math.sin(t * 2.3) - 0.5 * h, 0, -0.30 * ear * wander + 0.07 * Math.sin(t * 1.7)); b.skirtF.rotation.set(-0.42 - 0.25 * k + 0.20 * Math.sin(q) * walk - 0.9 * S, 0, 0); b.skirtB.rotation.set(-0.10 + 0.35 * k + 0.14 * Math.sin(q + 2) * walk, 0, 0);
    this.root.updateWorldMatrix(true, false); this.m.copy(this.root.matrixWorld); b.hips.updateWorldMatrix(false, true); const at = (x: number, y: number, z: number) => this.to.set(x, y, z).applyMatrix4(this.m), side = (x: number, y: number, z: number) => this.out.set(x, y, z).transformDirection(this.m);
    for (const s of ['L', 'R'] as const) {
      const o = s === 'L' ? 1 : -1, ph = q + (o > 0 ? 0 : Math.PI), swing = Math.max(0, Math.sin(ph)), z = Math.cos(ph), limp = o > 0 ? 1 : 0.72;
      at(o * lerp(0.11, 0.19, S), 0.085 + swing * lerp(0.09, 0.24, k) * walk * limp, lerp(-0.02 + z * lerp(0.24, 0.50, k) * walk * limp, 0.10, S)); reach(b[`leg${s}`], b[`shin${s}`], b[`foot${s}`], this.to, side(o * lerp(0.25, 0.9, S), 0, 1)); b[`foot${s}`].rotation.set(0.45 * swing * walk - 0.1, 0, 0);
      // Before her breast, always at work: one hand holds, the other pulls the thread through.
      const work = t * 2.1 + (o > 0 ? 0 : 1.9), pull = Math.max(0, Math.sin(work)), stab = p.state === 'attack' ? Math.max(0, Math.sin(t * 21 + o)) * (c.gentle ? 0.4 : 1) : 0;
      let x = o * (0.09 + 0.12 * pull * (o < 0 ? 1 : 0.3)), y = 1.05 + 0.20 * pull * (o < 0 ? 1 : 0.2), zz = 0.40 + 0.06 * Math.cos(work); x = lerp(x, o * 0.24, k); y = lerp(y, 1.12 + 0.16 * Math.sin(ph) * 0.6, k); zz = lerp(zz, 0.52 + 0.12 * Math.cos(ph), k); x = lerp(x, o * 0.17, G); y = lerp(y, 1.52 + 0.10 * o - 0.20 * stab, G); zz = lerp(zz, 0.48 + 0.34 * stab, G); x += o * 0.42 * h; y = lerp(y, 1.75, h) - 0.72 * S; zz -= 0.35 * h;
      at(x, y, zz); reach(b[`arm${s}`], b[`fore${s}`], b[`hand${s}`], this.to, side(o * 1.0, -0.35 + 0.5 * G, -0.45)); this.out.set(-o * 0.55 * wander, -0.55 + 0.35 * k + 0.25 * G, 0.75).transformDirection(this.m); b[`hand${s}`].getWorldPosition(_a); aim(b[`hand${s}`], b[`f2a${s}`], this.out); b[`hand${s}`].rotateY(o * lerp(-1.2, -3.0, Math.max(k, G)));
      for (let i = 0; i < 5; i++) for (const [j, n] of (['a', 'b', 'c'] as const).entries()) b[`f${i}${n}${s}`].rotation.set(-(0.22 + 0.12 * j) * (1 - 0.7 * G) - 0.22 * wander * Math.max(0, Math.sin(t * 6.1 + i * 1.3 + o)) + 0.3 * h, 0, j || !i ? 0 : (2.5 - i) * -o * 0.09 * Math.max(k, G));
    }
  }
  dispose() { for (const m of this.f.meshes) m.skeleton.dispose(); }
}

export async function load(): Promise<ArchetypeModel> {
  const kit = await Kit.load(model, albedo, normal, orm), mats = { thread: hairOf(0x8a7f70, hair(), 0.6) }; kit.face('close').parts('close').face('body', 3, HEAD).parts('body');
  // Ends of thread that nobody has cut: from under the bandage and round the crown, hair and yarn together.
  const lock = (rig: 'close' | 'body', i: number, n: number) => { const a = (luck(i + 5) * 2 - 1) * 2.8, front = Math.abs(a) < 0.95, y = front ? 0.105 + 0.02 * luck(i + 31) : 0.03 + 0.09 * luck(i + 31), len = (front ? 0.13 : 0.34) * (0.45 + 0.8 * luck(i + 77)), w = (0.009 + 0.015 * luck(i + 57)) * (n > 30 ? 1 : 1.9), k = Math.sqrt(Math.max(0.05, 1 - (Math.max(0, y) / 0.150) ** 2)) * 1.12, x0 = Math.sin(a) * 0.074 * k, z0 = -0.024 + Math.cos(a) * (Math.cos(a) > 0 ? 0.106 : 0.092) * k, O = rig === 'body' ? HEAD : new THREE.Vector3(), wave = luck(i + 91) * 6;
    kit.sheet(rig, 'thread', n > 30 ? 9 : 6, 3, (u, v) => { const s = (u - 0.5) * 2 * w * (1 - 0.4 * v), bulge = 0.016 * Math.sin(Math.min(1, v * 3.2) * 1.57); return { p: [O.x + x0 * (1 + 0.08 * v) + Math.cos(a) * s + Math.sin(a) * bulge + 0.012 * Math.sin(v * 7 + wave) * v, O.y + y + 0.010 * Math.sin(v * 3.1) - len * v, O.z + z0 - Math.sin(a) * s + Math.cos(a) * bulge + 0.010 * Math.sin(v * 5 + wave * 2) * v], uv: [(i * 0.137) % 1 + (u - 0.5) * 0.26, v * 0.98], on: [['head', 1 - smooth(0.1, 0.5, v)], ['thread', smooth(0.1, 0.5, v)]], tint: luck(i + 5) < 0.6 ? 0.10 + 0.12 * luck(i + 6) : 0.5 + 0.5 * luck(i + 7) }; }); };
  for (let i = 0; i < 46; i++) lock('close', i, 46); for (let i = 0; i < 22; i++) lock('body', i, 22);
  let n = 0, spare: Figure | null = kit.figure('body', mats); const near = kit.figure('close', mats); kit.done(); near.root.userData.figure = near;
  return { body: () => { const f = spare ?? kit.figure('body', mats); spare = null; return new Body(f, ++n); }, close: () => near.root };
}
