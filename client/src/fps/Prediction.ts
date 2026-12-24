// Client-side prediction. `step` mirrors server/src/sim.rs step_motion line for line, on the same
// Rapier character controller and colliders, so replaying unacknowledged inputs lands on the same spot.
import * as THREE from 'three';
import type { InputFrame, PlayerSnap, Vec3 } from '../../../shared/protocol';
import {
  ADS_SPEED_MULT, AIR_ACCEL, CAPSULE_RADIUS, CROUCH_HEIGHT, CROUCH_SPEED, DOWNED_SPEED, GRAVITY, GROUND_ACCEL, JUMP_SPEED, KCC_OFFSET,
  MAX_SLOPE_DEG, CLIMB_SPEED, ROLL_COOLDOWN, ROLL_DURATION, ROLL_SPEED, SNAG_LIFT, SNAG_RATIO, SNAP_DISTANCE, SPRINT_SPEED, STAMINA_DELAY, STAMINA_DRAIN, STAMINA_MAX, STAMINA_REGEN, STAMINA_START, STAND_HEIGHT, STEP_HEIGHT,
  STEP_MIN_WIDTH, TICK_HZ, WADE_DEEP, WADE_FROM, WADE_SLOW, WALK_SPEED,
} from '../../../shared/protocol';
import { G_MOVE, G_MOVE_LEVEL, RAPIER, type Physics } from '../physics/World';

export const DT = 1 / TICK_HZ;
/** Metres. A correction up to GLIDE is smoothed, so a door giving way under a sprint is a lunge and not a cut. The checks
 *  still count everything beyond SNAP as a failure of prediction. */
const GLIDE = 1.4, SNAP = 0.8;
export interface Motion {
  x: number; y: number; z: number; vx: number; vy: number; vz: number; height: number; grounded: boolean;
  rollDir: number; rollT: number; rollCd: number; rvx: number; rvz: number; stagger: number; tired: number; rest: number;
}
export interface MoveCtx {
  downed: boolean; dead: boolean; reviving: boolean;
  /** On a teammate's back: they do the moving. */
  held: boolean;
  /** Somebody on their own back: no roll, no jump. */
  loaded: boolean; speedMult: number;
  rollDistance: number; rollCooldown: number; /** How fast running tires, 1 = as designed. */ spend: number;
}
/** `pacing::run`: one tick of running, or of not running. rest stands at STAMINA_DELAY while somebody runs. */
function run(m: Motion, wants: boolean, spend: number, dt: number): boolean {
  const may = wants && m.tired < (m.rest >= STAMINA_DELAY ? STAMINA_MAX : STAMINA_MAX - STAMINA_START);
  if (may) { m.tired = Math.min(STAMINA_MAX, m.tired + STAMINA_DRAIN * spend * dt); m.rest = STAMINA_DELAY; }
  else if (m.rest > 0) m.rest = Math.max(0, m.rest - dt); else m.tired = Math.max(0, m.tired - STAMINA_REGEN * dt);
  return may;
}

/** `wade` in sim.rs: the share of their speed somebody keeps in water this deep. */
export function wade(depth: number): number { const t = Math.min(1, Math.max(0, (depth - WADE_FROM) / (WADE_DEEP - WADE_FROM))); return 1 - WADE_SLOW * t * t * (3 - 2 * t); }
/** `WorldData::depth`: how far these feet are under the water of a pool, 0 on dry land. */
export function depthAt(pools: readonly Vec3[], water: number, x: number, y: number, z: number): number {
  for (const c of pools) if (Math.hypot(x - c[0], z - c[1]) < c[2]) return Math.max(0, water - y); return 0;
}

const fromSnap = (s: PlayerSnap): Motion => ({
  x: s.p[0], y: s.p[1], z: s.p[2], vx: s.v[0], vy: s.v[1], vz: s.v[2], height: s.height, grounded: s.grounded,
  rollDir: s.roll_dir, rollT: s.roll_t, rollCd: s.roll_cd, rvx: s.roll_v[0], rvz: s.roll_v[1], stagger: s.stagger, tired: s.tired, rest: s.rest_t,
});

export class Predictor {
  cur: Motion; prev: Motion;
  /** Visual error left to blend out after a correction. */
  readonly offset = new THREE.Vector3();
  readonly stats = { corrections: 0, snaps: 0, worst: 0, snapshots: 0 };
  /** Pools of the map, and the height of the water in them. FpsController keeps both up to date. */
  pools: readonly Vec3[] = []; water = 0; private readonly wet = {} as MoveCtx;
  private wasHeld = false;
  private pending: { f: InputFrame; after: Motion }[] = [];
  private col: RAPIER.Collider;
  private kcc: RAPIER.KinematicCharacterController;
  private probe = new RAPIER.Capsule(CROUCH_HEIGHT / 2 - CAPSULE_RADIUS, CAPSULE_RADIUS - 0.03);

  constructor(private phys: Physics, s: PlayerSnap) {
    this.cur = fromSnap(s); this.prev = { ...this.cur };
    this.col = phys.playerCollider(STAND_HEIGHT / 2 - CAPSULE_RADIUS, CAPSULE_RADIUS);
    const k = this.kcc = phys.world.createCharacterController(KCC_OFFSET);
    k.enableAutostep(STEP_HEIGHT, STEP_MIN_WIDTH, false); k.enableSnapToGround(SNAP_DISTANCE);
    k.setMaxSlopeClimbAngle(MAX_SLOPE_DEG * Math.PI / 180); k.setMinSlopeSlideAngle(MAX_SLOPE_DEG * Math.PI / 180);
  }

  /** What `apply_input` in sim.rs does before it moves somebody: water slows them by how deep they stand right now. Each
   *  replayed input therefore asks again, from where it starts. */
  private apply(m: Motion, f: InputFrame, ctx: MoveCtx): Motion {
    if (!this.pools.length) return this.step(m, f, ctx); Object.assign(this.wet, ctx).speedMult *= wade(depthAt(this.pools, this.water, m.x, m.y, m.z)); return this.step(m, f, this.wet);
  }

  /** Applies one input immediately. */
  push(f: InputFrame, ctx: MoveCtx) {
    this.prev = this.cur; this.cur = this.apply(this.cur, f, ctx);
    this.pending.push({ f, after: this.cur });
    if (this.pending.length > 90) this.pending.shift();
  }

  reconcile(s: PlayerSnap, ctx: MoveCtx) {
    this.stats.snapshots++;
    let acked: Motion | null = null;
    while (this.pending.length && this.pending[0].f.seq <= s.ack) acked = this.pending.shift()!.after;
    // The carrier moves this body. There is nothing to predict, so nothing can be wrong. Inputs still on their way stay
    // queued: the server walks with them as soon as the feet are back on the ground.
    if (ctx.held) { this.cur = this.prev = fromSnap(s); this.offset.set(0, 0, 0); this.wasHeld = true; return; }
    if (this.wasHeld) { // set down: a new place by order of the server, not a mistake. FpsController carries the eye over.
      this.wasHeld = false; let m = fromSnap(s), p = m; for (const e of this.pending) { p = m; m = e.after = this.apply(m, e.f, ctx); }
      this.cur = m; this.prev = p; return;
    }
    const srv = fromSnap(s), a = acked ?? (this.pending.length ? null : this.cur);
    if (a && Math.hypot(a.x - srv.x, a.y - srv.y, a.z - srv.z) < 0.006 && Math.hypot(a.vx - srv.vx, a.vy - srv.vy, a.vz - srv.vz) < 0.05
      && a.height === srv.height && Math.abs(a.rollT - srv.rollT) < 0.005) return;
    const old = this.cur;
    let m = srv, p = srv;
    for (const e of this.pending) { p = m; m = e.after = this.apply(m, e.f, ctx); }
    this.cur = m; if (this.pending.length) this.prev = p; else this.prev = m;
    const ex = old.x - m.x, ey = old.y - m.y, ez = old.z - m.z, err = Math.hypot(ex, ey, ez);
    if (err < 1e-4) return;
    this.stats.corrections++; this.stats.worst = Math.max(this.stats.worst, err);
    if (err > SNAP) this.stats.snaps++;
    if (err > GLIDE) { this.offset.set(0, 0, 0); this.prev = this.cur; }
    else this.offset.add(new THREE.Vector3(ex, ey, ez)).clampLength(0, GLIDE);
  }

  /** Feet position between the last two ticks, plus the decaying correction. */
  view(alpha: number, dt: number, out: THREE.Vector3) {
    this.offset.multiplyScalar(Math.exp(-14 * dt));
    const a = this.prev, b = this.cur;
    return out.set(a.x + (b.x - a.x) * alpha, a.y + (b.y - a.y) * alpha, a.z + (b.z - a.z) * alpha).add(this.offset);
  }

  private headroom(m: Motion): boolean {
    const rise = STAND_HEIGHT - CROUCH_HEIGHT + 0.03;
    return !this.phys.world.castShape({ x: m.x, y: m.y + CROUCH_HEIGHT / 2, z: m.z }, { x: 0, y: 0, z: 0, w: 1 }, { x: 0, y: rise, z: 0 },
      this.probe, 0, 1, false, undefined, G_MOVE);
  }

  /** Did the last move touch nothing but terrain? */
  private onlyGround(): boolean {
    for (let i = this.kcc.numComputedCollisions(); i-- > 0;) { const c = this.kcc.computedCollision(i)?.collider; if (c && !this.phys.ground.has(c.handle)) return false; }
    return true;
  }
  /** Did the last move run into something climbable whose top is still above these feet? */
  private climbs(y: number): boolean {
    if (this.phys.tops.size) for (let i = this.kcc.numComputedCollisions(); i-- > 0;) { const c = this.kcc.computedCollision(i)?.collider, top = c ? this.phys.tops.get(c.handle) : undefined; if (top !== undefined && y < top - 0.05) return true; }
    return false;
  }
  private move(m: Motion, lift: number, want: { x: number; y: number; z: number }) {
    this.col.setTranslation({ x: m.x, y: m.y + lift + m.height / 2, z: m.z });
    this.kcc.computeColliderMovement(this.col, want, undefined, this.phys.level(m.x, m.z) ? G_MOVE_LEVEL : G_MOVE);
    const t = this.kcc.computedMovement();
    return { x: t.x, y: t.y + lift, z: t.z, grounded: this.kcc.computedGrounded() };
  }

  step(from: Motion, i: InputFrame, ctx: MoveCtx): Motion {
    const m = { ...from }, dt = DT;
    if (ctx.dead) return m;
    m.rollCd = Math.max(0, m.rollCd - dt); m.stagger = Math.max(0, m.stagger - dt);
    if (ctx.held) { run(m, false, ctx.spend, dt); return m; }
    const sin = Math.sin(i.yaw), cos = Math.cos(i.yaw);
    if (i.roll_dir !== 0 && m.rollT <= 0 && m.rollCd <= 0 && m.grounded && !ctx.downed && !ctx.reviving && !ctx.loaded) {
      const s = i.roll_dir * ROLL_SPEED * ctx.rollDistance;
      m.rollDir = i.roll_dir; m.rollT = ROLL_DURATION; m.rollCd = ROLL_COOLDOWN * ctx.rollCooldown; m.rvx = -cos * s; m.rvz = sin * s;
    }
    if (ctx.downed) m.rollT = 0;
    const rolling = m.rollT > 0, low = () => m.height < STAND_HEIGHT - 0.01;
    if (ctx.downed || rolling || i.crouch) m.height = CROUCH_HEIGHT;
    else if (low() && this.headroom(m)) m.height = STAND_HEIGHT;

    const runs = run(m, i.sprint && i.move_z > 0 && !i.ads && !ctx.downed && !ctx.reviving && !rolling && !low(), ctx.spend, dt);

    if (rolling) {
      const frac = Math.min(1, m.rollT / dt);
      m.vx = m.rvx * frac; m.vz = m.rvz * frac; m.rollT = Math.max(0, m.rollT - dt);
    } else {
      let wx = -cos * i.move_x + sin * i.move_z, wz = sin * i.move_x + cos * i.move_z;
      const len = Math.hypot(wx, wz); if (len > 1) { wx /= len; wz /= len; }
      let speed = ctx.downed ? DOWNED_SPEED : low() ? CROUCH_SPEED : runs ? SPRINT_SPEED : WALK_SPEED;
      if (i.ads && !ctx.downed) speed *= ADS_SPEED_MULT;
      speed *= ctx.speedMult;
      if (ctx.reviving) speed = 0;
      const accel = m.grounded && m.stagger <= 0 ? GROUND_ACCEL : AIR_ACCEL;
      const dx = wx * speed - m.vx, dz = wz * speed - m.vz, dl = Math.hypot(dx, dz), k = dl > accel * dt ? accel * dt / dl : 1;
      m.vx += dx * k; m.vz += dz * k;
    }
    if (i.jump && m.grounded && !ctx.downed && !ctx.reviving && !ctx.loaded && !rolling && !low()) m.vy = JUMP_SPEED;
    m.vy -= GRAVITY * dt;

    this.col.setHalfHeight(m.height / 2 - CAPSULE_RADIUS);
    const want = { x: m.vx * dt, y: m.vy * dt, z: m.vz * dt };
    let t = this.move(m, 0, want);
    const go = Math.hypot(want.x, want.z);
    if (go > 1e-3 && Math.hypot(t.x, t.z) < go * SNAG_RATIO && this.onlyGround()) {
      const r = this.move(m, SNAG_LIFT, want);
      if (Math.hypot(r.x, r.z) >= go * SNAG_RATIO) t = r;
    }
    const climb = i.move_z > 0.5 && !ctx.downed && !ctx.reviving && !ctx.loaded && !rolling && this.climbs(m.y);
    m.x += t.x; m.y += t.y; m.z += t.z;
    m.grounded = t.grounded && m.vy <= 0;
    if (m.grounded || (m.vy > 0 && t.y < want.y * 0.5)) m.vy = 0;
    if (climb) m.vy = CLIMB_SPEED;
    return m;
  }
}
