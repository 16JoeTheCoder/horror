// The Camp Mule as everybody sees it, the driver included: 100 ms in the past, on the same clock as Interp. Only the steering
// wheel and the front wheels of the local driver follow the keys at once (`steer`).
import * as THREE from 'three';
import design from '../../../shared/game_design.json';
import type { PlayerSnap, Snapshot, VehicleSnap, WorldInit } from '../../../shared/protocol';
import { CART_MAX_SPEED, TICK_HZ } from '../../../shared/protocol';
import { heightAt } from '../world/terrain';
import type { PartBatch } from './PartBatch';
import { FEET, newMount, type Mount } from './Poses';
import { WHEELS, type Toys } from './Toys';

const D = design.vehicle, DELAY = 0.1, KEEP = 24, HUB = -0.15, FORWARD = [1.15, 1.15, -0.42, -0.42, -1.15, -1.15];
/** The rim faces the driver: its axle leans back by 32 degrees. How far the rim turns for one radian of the wheels. */
const AXLE = new THREE.Vector3(0, 0.530, -0.848), RATIO = 3;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion(), _c = new THREE.Color();
const lerp = THREE.MathUtils.lerp, clamp = THREE.MathUtils.clamp;

export interface Cart {
  readonly id: number; readonly root: THREE.Object3D;
  /** m/s along the nose, and the angle of the front wheels as drawn (+ = left). */
  speed: number; steer: number; hp: number; light: boolean; horn: boolean;
  /** Driver's rim, radians. */
  rim: number;
}
interface Unit extends Cart { wheels: THREE.Object3D[]; drop: number[]; spin: number; node: Record<'steering' | 'lamps' | 'bonnet' | 'bumper' | 'fender_l' | 'whip', THREE.Mesh>; body: THREE.Mesh; was: number; sway: number; swing: number; t: number; seen: number; dirt: number }

export class Mules {
  private units = new Map<number, Unit>(); private buf: { tick: number; list: readonly VehicleSnap[] }[] = []; private offset = NaN; private frame = 0;
  private w: WorldInit | null = null; private mount_ = newMount();
  private mine = 0; private wish = 0; private lock = 0;

  constructor(private scene: THREE.Object3D, private toys: Toys, private parts: PartBatch) { toys.upload(parts); }

  /** On every WorldInit. */
  build(w: WorldInit) { this.clear(); this.w = w; }
  /** Every snapshot, with the same clock value that Interp gets. */
  push(s: Snapshot, now: number) {
    const last = this.buf[this.buf.length - 1]; if (last && s.tick < last.tick) return;
    if (this.buf.length >= KEEP) this.buf.shift(); this.buf.push({ tick: s.tick, list: s.vehicles });
    const o = now - s.tick / TICK_HZ; if (Number.isNaN(this.offset) || Math.abs(o - this.offset) > 1) this.offset = o; else this.offset += (o - this.offset) * (o < this.offset ? 0.25 : 0.02);
  }
  /** The local driver's keys, every frame: +1 = right, as in InputFrame.move_x. `id` 0 = not driving. */
  steer(v: number, id: number) { if (id !== this.mine) this.lock = this.units.get(id)?.steer ?? 0; this.mine = id; this.wish = v; }

  update(now: number, dt: number) {
    this.frame++; const L = this.buf; if (!L.length) return;
    const t = (now - this.offset - DELAY) * TICK_HZ; let b = 0; while (b < L.length - 1 && L[b].tick < t) b++;
    const B = L[b], A = L[b > 0 ? b - 1 : 0], span = B.tick - A.tick, k = span > 0 ? clamp((t - A.tick) / span, 0, 1) : 1;
    for (let i = 0; i < B.list.length; i++) {
      const v = B.list[i]; let u = this.units.get(v.id), from = v; if (!u) this.units.set(v.id, u = this.spawn(v.id));
      for (let n = 0; n < A.list.length; n++) if (A.list[n].id === v.id) from = A.list[n];
      _a.fromArray(from.p); _b.fromArray(v.p); if (_a.distanceToSquared(_b) > 6) from = v; // put back on its wheels: no smear
      u.seen = this.frame; u.root.position.fromArray(from.p).lerp(_b, k); u.root.quaternion.fromArray(from.q).slerp(_q.fromArray(v.q), k);
      u.speed = lerp(from.speed, v.speed, k); u.hp = v.hp; u.horn = v.horn; u.light = v.light;
      this.dress(u, lerp(from.steer, v.steer, k), dt);
    }
    for (const u of this.units.values()) if (u.seen !== this.frame) this.remove(u);
  }

  cart(id: number): Cart | null { return this.units.get(id) ?? null; }
  /** Where somebody sits, for Avatar.mount. Null while they are on foot. The object is reused by the next call. */
  mount(p: PlayerSnap): Mount | null {
    const u = p.vehicle ? this.units.get(p.vehicle) : undefined; if (!u) return null; const m = this.mount_, s = D.seats[p.seat] ?? D.seats[0];
    m.how = p.seat === 0 ? 'drive' : 'sit'; m.quat.copy(u.root.quaternion); m.pos.set(s[0], s[1] - FEET, s[2]).applyQuaternion(m.quat).add(u.root.position); m.turn = u.rim; m.t = u.t; m.by = p.vehicle; return m;
  }
  /** The headlamps' middle and direction, for the spotlight that a driver's torch uses. False = dark or no cart. */
  headlight(id: number, pos: THREE.Vector3, dir: THREE.Vector3): boolean {
    const u = this.units.get(id); if (!u || !u.light) return false; pos.set(0, 0.12, 1.80).applyQuaternion(u.root.quaternion).add(u.root.position); dir.set(Math.sin(u.steer) * 0.35, -0.15, 1).normalize().applyQuaternion(u.root.quaternion); return true;
  }

  private spawn(id: number): Unit {
    const root = this.toys.cart(), get = (n: string) => root.getObjectByName(n) as THREE.Mesh; root.name = `mule_${id}`; root.rotation.order = 'YXZ';
    const wheels = WHEELS.map(get); for (const w of wheels) w.rotation.order = 'YXZ'; get('whip').rotation.order = 'ZXY';
    const node = { steering: get('steering'), lamps: get('lamps'), bonnet: get('bonnet'), bumper: get('bumper'), fender_l: get('fender_l'), whip: get('whip') }; this.toys.lamps(node.lamps, false);
    this.scene.add(root); this.parts.adopt(root);
    return { id, root, speed: 0, steer: 0, hp: 1, light: false, horn: false, rim: 0, wheels, drop: wheels.map(() => 0.243), spin: 0, node, body: get('body'), was: 0, sway: 0, swing: 0, t: id * 1.7, seen: 0, dirt: -1 };
  }

  private dress(u: Unit, steer: number, dt: number) {
    u.t += dt; const n = u.node, v = u.speed;
    if (this.mine === u.id) {
      // The same law as `drive` in vehicle.rs, a tenth of a second earlier.
      const max = THREE.MathUtils.degToRad(D.steer_deg) * (1 - 0.62 * Math.min(1, Math.abs(v) / CART_MAX_SPEED)); this.lock += clamp(-this.wish * max - this.lock, -2.4 * dt, 2.4 * dt); steer = this.lock;
    }
    u.steer = steer; u.rim = steer * RATIO; n.steering.quaternion.setFromAxisAngle(AXLE, u.rim); u.spin = (u.spin + v * dt / D.wheel_radius) % (Math.PI * 2);
    // Springs are not on the wire. The ground under each hub is, so every wheel stands on it as far as its spring reaches.
    const up = Math.max(0.4, _b.set(0, 1, 0).applyQuaternion(u.root.quaternion).y), ease = 1 - Math.exp(-22 * dt);
    for (let i = 0; i < 6; i++) {
      const w = u.wheels[i]; _a.set(w.position.x, HUB, FORWARD[i]).applyQuaternion(u.root.quaternion).add(u.root.position);
      const len = this.w ? clamp((_a.y - heightAt(this.w, _a.x, _a.z)) / up - D.wheel_radius, D.suspension * 0.2, D.suspension) : 0.243; u.drop[i] += (len - u.drop[i]) * ease;
      w.position.y = HUB - u.drop[i]; w.rotation.set(u.spin, i < 2 ? steer : 0, 0);
    }
    const lit = u.light && u.hp > 0; if (n.lamps.userData.on !== lit) { n.lamps.userData.on = lit; this.toys.lamps(n.lamps, lit); }
    // The whip lags behind every push, a spring with little damping.
    const push = clamp((v - u.was) / Math.max(dt, 1e-3), -25, 25); u.was = v; u.swing += ((-0.010 * push - 0.012 * v - u.sway) * 90 - u.swing * 3.5) * Math.min(dt, 0.033); u.sway = clamp(u.sway + u.swing * Math.min(dt, 0.033), -0.6, 0.6);
    n.whip.rotation.set(u.sway, 0, 0.02 * Math.sin(u.t * 9) * Math.min(1, Math.abs(v) / 4) - steer * v * 0.02);
    // Damage: the bonnet springs open and flaps, the bumper hangs from one end, a wing is gone, and the paint goes with it.
    const flap = Math.min(1, Math.abs(v) / 6) * 0.05 * Math.sin(u.t * 27); n.bonnet.rotation.x = u.hp < 0.7 ? -0.20 - flap - (u.hp < 0.35 ? 0.28 : 0) : 0; n.bonnet.rotation.z = u.hp < 0.35 ? 0.10 : 0;
    n.bumper.rotation.z = u.hp < 0.5 ? -0.13 + flap * 0.4 : 0; n.fender_l.visible = u.hp >= 0.3;
    const dirt = Math.round((1 - u.hp) * 8); if (dirt !== u.dirt) { u.dirt = dirt; const k = 1 - dirt * 0.075; _c.setRGB(k, k * (1 - dirt * 0.012), k * (1 - dirt * 0.015)); for (const m of [u.body, n.bonnet, n.bumper, n.fender_l]) this.parts.tint(m, _c); }
  }
  private remove(u: Unit) { this.parts.release(u.root); u.root.removeFromParent(); this.units.delete(u.id); }
  clear() { for (const u of [...this.units.values()]) this.remove(u); this.buf.length = 0; this.offset = NaN; this.mine = 0; }
  dispose() { this.clear(); }
}
