// What is left of a broken door, window or lamp: splinters that fly, fall, lie about and shrink away.
// Cosmetic, client only. They collide with the world and props and with nothing else, so nobody can stumble over one.
import * as THREE from 'three';
import type { BreakableInit, Vec3 } from '../../../shared/protocol';
import { SHARDS, shardMesh, type Shard } from '../world/Breakables';
import { heightAt } from '../world/terrain';
import { G_DEBRIS, RAPIER, type Physics } from './World';

const MAX = 60, LIFE = 8, SHRINK = 1.1, MAX_LIN = 11, MAX_ANG = 14;
const MATS: readonly Shard['mat'][] = ['timber', 'glass', 'metal'], BOUNCE = { timber: 0.18, glass: 0.08, metal: 0.3 }, HEFT = { timber: 500, glass: 1200, metal: 2400 };
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), NOWHERE = new THREE.Matrix4().makeScale(0, 0, 0);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

interface Bit { body: RAPIER.RigidBody | null; mat: number; half: THREE.Vector3; age: number }

export class Debris {
  private bits: Bit[] = Array.from({ length: MAX }, () => ({ body: null, mat: 0, half: new THREE.Vector3(), age: 0 }));
  private meshes: THREE.InstancedMesh[]; private counts = [0, 0, 0]; private next = 0; private alive = 0;
  /** Pieces lying or flying about, for tests. */
  get count() { return this.alive; }

  constructor(private phys: Physics, private scene: THREE.Object3D) {
    this.meshes = MATS.map(mat => {
      const m = shardMesh(mat, MAX); m.name = `debris_${mat}`; m.frustumCulled = false; m.castShadow = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      // One point-sized piece is drawn once, so the shader is ready before the first door breaks. From then on no debris, no draw call.
      m.setMatrixAt(0, NOWHERE); m.count = 1; m.onAfterRender = () => { m.onAfterRender = () => {}; if (!this.alive) m.count = 0; };
      scene.add(m); return m;
    });
  }

  /** Call it after `Physics.setBreakable(id, false)`: a piece that starts inside the closed leaf would be squeezed out of it. */
  burst(b: BreakableInit, impulse: Vec3): void {
    const all = SHARDS(b), n = Math.min(MAX, all.length), sin = Math.sin(b.yaw), cos = Math.cos(b.yaw), hit = Math.hypot(...impulse), push = Math.min(7, Math.max(1.3, hit * 0.5)), k = hit > 1e-3 ? push / hit : 0;
    for (let i = 0; i < n; i++) {
      const s = all[Math.floor(i * all.length / n)], bit = this.bits[this.next]; this.next = (this.next + 1) % MAX; // the ring starts at the oldest
      this.drop(bit); bit.mat = MATS.indexOf(s.mat); bit.half.fromArray(s.half); bit.age = rnd(0, 0.5); this.alive++;
      const [x, y, z] = s.at, g = rnd(0.45, 1.25), loose = s.mat === 'glass' ? 1.5 : 0.8;
      const body = bit.body = this.phys.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(b.p[0] + x * cos + z * sin, b.p[1] + y, b.p[2] - x * sin + z * cos).setRotation(_q.setFromAxisAngle(UP, b.yaw))
        .setLinvel(impulse[0] * k * g + rnd(-loose, loose), impulse[1] * k * g + rnd(0.2, 1.9), impulse[2] * k * g + rnd(-loose, loose)).setAngvel({ x: rnd(-7, 7), y: rnd(-5, 5), z: rnd(-7, 7) }).setLinearDamping(0.12).setAngularDamping(0.5));
      // A little smaller than it looks: pieces cut to fit an opening must not jam in it.
      this.phys.world.createCollider(RAPIER.ColliderDesc.cuboid(Math.max(0.012, s.half[0] * 0.9), Math.max(0.012, s.half[1] * 0.9), Math.max(0.012, s.half[2] * 0.9)).setCollisionGroups(G_DEBRIS).setDensity(HEFT[s.mat]).setFriction(0.8).setRestitution(BOUNCE[s.mat]), body);
    }
  }

  /** Every frame, after `Physics.update`. */
  update(dt: number): void {
    if (!this.alive) return;
    const n = this.counts; n[0] = n[1] = n[2] = 0;
    for (const b of this.bits) {
      const body = b.body; if (!body) continue;
      b.age += dt; if (b.age >= LIFE || !this.tame(body)) { this.drop(b); continue; }
      const left = Math.min(1, (LIFE - b.age) / SHRINK), k = left * left * (3 - 2 * left); body.rotation(_q);
      _p.y -= (1 - k) * Math.min(b.half.x, b.half.y, b.half.z); // it lies on the ground while it goes, instead of floating there
      this.meshes[b.mat].setMatrixAt(n[b.mat]++, _m.compose(_p, _q, _s.copy(b.half).multiplyScalar(2 * k)));
    }
    for (let i = 0; i < 3; i++) { const m = this.meshes[i]; m.count = n[i]; if (n[i]) m.instanceMatrix.needsUpdate = true; }
  }

  /** Reads the place into _p. Holds a piece to a speed the world can stop and above the terrain. False = the solver lost it. */
  private tame(body: RAPIER.RigidBody): boolean {
    body.translation(_p); if (body.isSleeping()) return true;
    const v = body.linvel(_s), l = Math.hypot(v.x, v.y, v.z); if (!Number.isFinite(l + _p.x + _p.y + _p.z)) return false;
    const ground = heightAt(this.phys.shape, _p.x, _p.z) + 0.01, under = _p.y < ground;
    if (under) { _p.y = ground; body.setTranslation(_p, true); if (_s.y < 0) _s.y = 0; }
    if (l > MAX_LIN) _s.multiplyScalar(MAX_LIN / l); if (under || l > MAX_LIN) body.setLinvel(_s, true);
    const w = body.angvel(_s), a = Math.hypot(w.x, w.y, w.z); if (a > MAX_ANG) body.setAngvel(_s.multiplyScalar(MAX_ANG / a), true);
    return true;
  }
  private drop(b: Bit) { if (!b.body) return; this.phys.world.removeRigidBody(b.body); b.body = null; this.alive--; }

  /** Before `Physics.dispose` and before a new match on the same map. Frees geometry and instance buffers, never the shared materials. */
  dispose(): void {
    for (const b of this.bits) this.drop(b);
    for (const m of this.meshes) { this.scene.remove(m); m.geometry.dispose(); m.dispose(); }
    this.meshes.length = 0;
  }
}
