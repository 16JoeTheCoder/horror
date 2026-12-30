// The living. Lists come at 15 Hz and are played about 130 ms late; how they move comes from how far they really got, so feet stay put.
import * as THREE from 'three';
import { SQUAD_COLORS } from '../../../shared/characters';
import { TICK_HZ, type Snapshot, type ZombieSnap } from '../../../shared/protocol';
import { lerpAngle } from '../net/Interp';
import { ANIM, animRow, CLIP_SPEED, FRAMES } from './anim';
import { Bodies, FLAG } from './bodies';
import { type Kit, VARIANTS } from './context';
import { ROW } from './skeleton';

const SLOTS = 44, DELAY = 0.13, LISTS = 10;
export interface Zed {
  id: number; slot: number; look: number; snap: ZombieSnap; p: THREE.Vector3; yaw: number; size: number; flags: number; speed: number; phase: number;
  anim: number; rowA: number; rowB: number; k: number; from: number; fade: number; shot: number; shotT: number; hits: number; absent: number; bank: number; smear: THREE.Vector3; fresh: boolean;
  /** Posed by hand: its phase stands still. */
  still: boolean;
}
const SHOT_SEC: Record<number, number> = { [ANIM.lunge]: 0.75, [ANIM.flinch]: 0.32, [ANIM.tumble]: 0.6 };
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _s = new THREE.Vector3(), _c = new THREE.Color(), _p = new THREE.Vector3();

export class Horde {
  readonly bodies: Bodies; readonly all = new Map<number, Zed>(); private free = Array.from({ length: SLOTS }, (_, i) => SLOTS - 1 - i);
  private lists: { tick: number; list: ZombieSnap[] }[] = []; private offset = NaN; private dead = new Set<number>(); private prev = new Map<number, ZombieSnap>(); private live = new Set<number>(); private beams: THREE.InstancedMesh;
  /** A crawler has dragged itself this far again. */
  onDrag: (z: Zed) => void = () => {};
  constructor(private kit: Kit) {
    this.bodies = new Bodies(kit.fine, { name: 'redline_horde', capacity: SLOTS, pose: kit.animTex, skin: kit.skin, time: kit.time }); kit.root.add(this.bodies.mesh);
    // The torch of whoever has turned: a wide soft cone, no real light.
    const g = new THREE.ConeGeometry(1.5, 5.5, 20, 1, true); g.translate(0, -2.75, 0); g.rotateX(-Math.PI / 2);
    const col = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < g.attributes.position.count; i++) { const k = Math.max(0, 1 - g.attributes.position.getZ(i) / 5.5) ** 2; col.set([k, k * 0.95, k * 0.84], i * 3); } g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.beams = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }), 6);
    this.beams.name = 'redline_turned_beams'; this.beams.frustumCulled = false; this.beams.count = 0; this.beams.visible = false; kit.root.add(this.beams);
  }
  push(s: Snapshot, now: number) {
    if (!s.zombies) return; const last = this.lists[this.lists.length - 1]; if (last && s.tick < last.tick) this.lists.length = 0;
    if (this.lists.length >= LISTS) this.lists.shift(); this.lists.push({ tick: s.tick, list: s.zombies });
    const o = now - s.tick / TICK_HZ; if (Number.isNaN(this.offset) || Math.abs(o - this.offset) > 1) this.offset = o; else this.offset += (o - this.offset) * (o < this.offset ? 0.25 : 0.02);
  }
  /** Puts one in by hand or from a list. null = no room. */
  add(snap: ZombieSnap): Zed | null {
    const slot = this.free.pop(); if (slot === undefined) return null;
    const look = this.lookOf(snap), z: Zed = { id: snap.id, slot, look, snap, p: new THREE.Vector3().fromArray(snap.p), yaw: snap.yaw, size: 0.96 + (snap.id * 37 % 11) / 120, flags: 0, speed: 0, phase: (snap.id * 0.37) % 1, anim: ANIM.idle, rowA: 0, rowB: 0, k: 0, from: -1, fade: 0, shot: -1, shotT: 0, hits: 0, absent: 0, bank: 0, smear: new THREE.Vector3().fromArray(snap.p), fresh: true, still: snap.id < 0 };
    this.all.set(snap.id, z); this.bodies.look(slot, look); this.bodies.show(slot, true);
    const who = this.kit.stage.snap?.players.find(p => p.id === snap.of); this.bodies.tint(slot, _c.set(SQUAD_COLORS[(who?.slot ?? 0) % SQUAD_COLORS.length]), 0);
    return z;
  }
  private lookOf(s: ZombieSnap) { if (s.variant !== 'turned_teammate') return Math.max(0, VARIANTS.indexOf(s.variant)); const who = this.kit.stage.snap?.players.find(p => p.id === s.of); return 4 + Math.min(5, who?.char_id ?? 0); }
  drop(z: Zed) { this.bodies.show(z.slot, false); this.free.push(z.slot); this.all.delete(z.id); }
  /** It is over for this one: nothing later in the buffer brings it back. */
  kill(z: Zed) { this.dead.add(z.id); this.drop(z); }
  clear() { for (const z of [...this.all.values()]) this.drop(z); this.lists.length = 0; this.dead.clear(); this.offset = NaN; }
  oneShot(z: Zed, anim: number) { z.shot = anim; z.shotT = 0; z.from = z.rowA; z.fade = 0; }
  /** The bones as drawn right now, one row. */
  poseOf(z: Zed, out: Float32Array, row = 0) { const a = this.kit.anim, i = z.rowA * ROW, j = z.rowB * ROW; for (let n = 0; n < ROW; n++) out[row * ROW + n] = a[i + n] + (a[j + n] - a[i + n]) * z.k; }
  matrixOf(z: Zed, out: THREE.Matrix4): THREE.Matrix4 { return out.compose(z.p, _q.setFromEuler(_e.set(0, z.yaw, z.bank)), _s.setScalar(z.size)); }

  update(dt: number, now: number, enraged: boolean) {
    const L = this.lists;
    if (L.length) {
      const t = (now - this.offset - DELAY) * TICK_HZ; let b = 0; while (b < L.length - 1 && L[b].tick < t) b++;
      const B = L[b], A = L[Math.max(0, b - 1)], span = B.tick - A.tick, k = span > 0 ? Math.min(1, Math.max(0, (t - A.tick) / span)) : 1, newest = L[L.length - 1].list;
      // Looked up by id: the lists are searched for every one of them, every frame.
      const prev = this.prev, live = this.live; prev.clear(); live.clear(); for (const o of A.list) prev.set(o.id, o); for (const s of newest) live.add(s.id); for (const s of B.list) live.add(s.id);
      for (const s of B.list) {
        if (this.dead.has(s.id)) continue; const z = this.all.get(s.id) ?? this.add(s); if (!z) continue;
        const a = prev.get(s.id) ?? s;
        z.snap = s; z.absent = 0; _p.set(a.p[0] + (s.p[0] - a.p[0]) * k, a.p[1] + (s.p[1] - a.p[1]) * k, a.p[2] + (s.p[2] - a.p[2]) * k);
        const moved = Math.hypot(_p.x - z.p.x, _p.z - z.p.z), v = z.fresh || moved > 2 ? 0 : moved / Math.max(dt, 1e-3); z.speed += (v - z.speed) * Math.min(1, dt * 10); z.p.copy(_p); z.fresh = false;
        const yaw = lerpAngle(a.yaw, s.yaw, k), turn = Math.atan2(Math.sin(yaw - z.yaw), Math.cos(yaw - z.yaw)); z.yaw = yaw;
        z.bank += (THREE.MathUtils.clamp(-turn / Math.max(dt, 1e-3) * z.speed * 0.012, -0.22, 0.22) - z.bank) * Math.min(1, dt * 6);
      }
      for (const z of this.all.values()) if (z.id >= 0 && !live.has(z.id) && (z.absent += dt) > 0.4) this.drop(z);
    }
    let beams = 0;
    for (const z of this.all.values()) {
      this.animate(z, dt, enraged);
      if (z.look >= 4 && beams < 6) { _m.compose(_p.set(z.p.x, z.p.y + 1.35, z.p.z), _q.setFromEuler(_e.set(0.16, z.yaw + 0.1 * Math.sin(this.kit.time.value * 9 + z.id), 0)), _s.setScalar(1)); this.beams.setMatrixAt(beams++, _m); }
    }
    this.beams.count = beams; this.beams.visible = beams > 0; if (beams) this.beams.instanceMatrix.needsUpdate = true;
  }
  private animate(z: Zed, dt: number, enraged: boolean) {
    const s = z.snap, was = z.anim;
    if (!s.legs && !(z.flags & (FLAG.legL | FLAG.legR))) z.flags |= z.id & 1 ? FLAG.legL : FLAG.legR;
    const crawl = s.state === 'legless_crawl' || !!(z.flags & (FLAG.legL | FLAG.legR));
    let base: number = crawl ? ANIM.crawl : s.state === 'enraged_sprint' || z.speed > 4.8 ? ANIM.sprint : z.speed > 2.3 ? ANIM.run : z.speed > 0.2 ? ANIM.walk : ANIM.idle;
    if (s.state === 'lunge_bite' && z.shot !== ANIM.lunge && was !== ANIM.lunge && !crawl) this.oneShot(z, ANIM.lunge);
    if (z.shot >= 0 && !z.still && (z.shotT += dt) >= SHOT_SEC[z.shot] && !(z.shot === ANIM.lunge && s.state === 'lunge_bite')) z.shot = -1;
    const anim = z.shot >= 0 && !(crawl && z.shot !== ANIM.flinch) ? z.shot : base;
    if (anim !== was) { z.from = z.rowA || animRow(Math.min(4, z.look), anim, 0); z.fade = 0; z.anim = anim; }
    const look = Math.min(4, z.look), once = anim >= ANIM.lunge;
    // One cycle covers what the clip covers: the phase moves with the ground, not with the clock.
    if (!once && !z.still) z.phase = (z.phase + dt * (anim === ANIM.idle ? 0.34 : z.speed / CLIP_SPEED[anim] / (anim === ANIM.walk ? 1 : 0.72) * (anim === ANIM.crawl ? 0.75 : 1))) % 1;
    const f = once ? Math.min(0.999, z.shotT / SHOT_SEC[anim]) * (FRAMES - 1) : z.phase * FRAMES, i = Math.floor(f);
    z.rowA = animRow(look, anim, i); z.rowB = animRow(look, anim, once ? Math.min(FRAMES - 1, i + 1) : (i + 1) % FRAMES); z.k = f - i;
    let a = z.rowA, b = z.rowB, k = z.k;
    if (z.from >= 0 && (z.fade += dt / 0.16) < 1) { a = z.from; b = z.rowA; k = z.fade; } else z.from = -1;
    this.bodies.set(z.slot, a, b, k, z.flags);
    const d = this.bodies.data, rage = enraged || s.state === 'enraged_sprint' ? 1 : 0; d[z.slot * 8 + 7] = rage;
    this.bodies.place(z.slot, this.matrixOf(z, _m));
    if (crawl && z.p.distanceToSquared(z.smear) > 0.3) { z.smear.copy(z.p); this.onDrag(z); }
  }
  dispose() { this.bodies.dispose(); this.beams.removeFromParent(); this.beams.geometry.dispose(); (this.beams.material as THREE.Material).dispose(); this.beams.dispose(); this.all.clear(); }
}
