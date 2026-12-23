// B: the gun goes down and the hands build. Everything works from the mouse alone: the wheel picks, a click places, the
// right button takes the gun back. The ghost faces the way you do, so most walls need no turning.
import * as THREE from 'three';
import type { BuildKind, EnemySnap, MapId, Snapshot, StructureSnap, Vec3 } from '../../../shared/protocol';
import { BUILD_RANGE, MAX_STRUCTURES } from '../../../shared/protocol';
import type { FpsController } from '../fps/FpsController';
import type { Grab, Input } from '../fps/Input';
import type { Net } from '../net/Net';
import type { Physics } from '../physics/World';
import { BuildBar } from '../ui/BuildBar';
import type { WorldShape } from '../world/terrain';
import { DEFS, KINDS } from './defs';
import type { Ghost } from './Ghost';
import { plan, type Plan, type RuleCtx } from './Rules';

const TURN = Math.PI / 12;
/** The grid may push a wish this much further out. */
const REACH = BUILD_RANGE - 0.4;
/** A wish without an answer for this long was refused. Seconds. */
const PATIENCE = 1.0;
/** How far back `RuleCtx.was` looks: the inputs a server may still have in its queue. */
const TRAIL = 0.1, NOTCH = 0.045;

interface Wish { s: StructureSnap; cost: number; until: number }

export class BuildMode implements Grab {
  readonly bar = new BuildBar(); readonly root = this.bar.root;
  private pick = 0; private turn = 0; private facing = 0; private hp = 0; private allowed = false; private notch = 0; private sorry = 0; private placed = -9; private t = 0;
  private plan: Plan | null = null; private target: StructureSnap | null = null; private wishes: Wish[] = []; private nextWish = -1;
  private enemies: readonly EnemySnap[] = []; private built: readonly StructureSnap[] = []; private all: StructureSnap[] = []; private stale = true;
  private trail = Array.from({ length: 16 }, () => ({ x: 0, y: 0, z: 0, t: -1 })); private step = 0;
  private ctx: RuleCtx | null = null; private wish: Vec3 = [0, 0, 0]; private eye = new THREE.Vector3();

  constructor(private input: Input, private net: Net, private ghost: Ghost) { input.grab = this; }

  get active() { return this.input.building; }
  get kind(): BuildKind { return KINDS[this.pick]; }

  // ---------- keys, before the weapons see them ----------
  key(c: string): boolean {
    if (c === 'KeyB' && (this.active || this.allowed)) { if (this.active) this.close(); else this.open(); return true; }
    if (!this.active) return false;
    const n = /^Digit([1-6])$/.exec(c); if (n) { this.pick = Number(n[1]) - 1; return true; }
    if (c === 'KeyR') { this.turn = (this.turn + 1) % 24; return true; }
    if (c === 'KeyX') { if (this.target) this.net.send({ type: 'Demolish', id: this.target.id }); return true; }
    if (c === 'KeyV') this.close(); // looking at the magazine takes the gun
    return false;
  }
  button(b: number): boolean {
    if (!this.active) return false;
    if (b === 0) { this.place(); return true; }
    if (b === 1) { this.turn = (this.turn + 1) % 24; return true; }
    this.close(); return false; // right button: the gun is up, and already aiming
  }
  wheel(dir: 1 | -1): boolean {
    if (!this.active) return false;
    const now = performance.now() / 1000; if (now - this.notch > NOTCH) { this.notch = now; this.pick = (this.pick + dir + KINDS.length) % KINDS.length; } // a trackpad sends dozens
    return true;
  }

  private open() { this.input.lower(true); this.turn = 0; this.facing = Math.round(this.input.yaw / TURN); this.plan = null; this.target = null; }
  /** Also from outside, whenever play stops. Harmless when it is closed already. */
  close(): void { this.input.lower(false); this.plan = this.target = null; this.ghost.hide(); this.bar.hide(); }

  private place() {
    const p = this.plan; if (!p) return; if (p.no) { this.bar.refuse(); return; }
    const kind = this.kind, at: Vec3 = [p.at[0], p.at[1], p.at[2]]; this.net.send({ type: 'Build', kind, p: at, yaw: p.yaw });
    // Counted as standing and paid from now on, so the next click cannot ask for the same place while the answer travels.
    this.wishes.push({ s: { id: this.nextWish--, kind, owner: 0, p: at, yaw: p.yaw, hp: 1, tier: 0 }, cost: DEFS[kind].cost, until: this.t + PATIENCE }); this.stale = true; this.plan = null; this.placed = this.t;
  }

  /** Every frame after `FpsController.update`. built = the last full `structures` list. */
  update(dt: number, fps: FpsController, world: WorldShape & { map_id: MapId }, phys: Physics, s: Snapshot, built: readonly StructureSnap[]): void {
    const me = fps.me, cur = fps.pred?.cur; this.t += dt; if (!me || !cur) { this.close(); return; }
    this.allowed = s.mode === 'survival' && fps.alive && !me.carrying && !me.carried_by && !me.locker; /* in a locker B holds the breath */ if (s.enemies) this.enemies = s.enemies;
    const hurt = me.hp < this.hp - 0.5; this.hp = me.hp; if (this.active && (hurt || !this.allowed)) this.close();
    const past = this.remember(cur); this.settle(built);
    if (!this.active) { this.ghost.hide(); this.bar.hide(); return; }

    let scrap = me.scrap; for (const w of this.wishes) scrap -= w.cost;
    const c = this.ctx ??= { world, phys, me, feet: cur, was: past, scrap, structures: this.all, players: s.players, enemies: this.enemies };
    c.world = world; c.phys = phys; c.me = me; c.feet = cur; c.was = past; c.scrap = scrap; c.structures = this.all; c.players = s.players; c.enemies = this.enemies;
    const kind = this.kind, look = fps.aimDir, eye = this.eye.copy(fps.camera.position);
    // The facing holds on until you have clearly turned: it must not flicker between two steps.
    const f = this.input.yaw / TURN; if (Math.abs(f - this.facing) > 0.65) this.facing = Math.round(f);
    this.aim(kind, eye, look, cur, phys); this.plan = plan(kind, this.wish, (this.facing + this.turn) * TURN, c);
    this.ghost.show(kind, this.plan);
    this.target = this.looked(eye, look, phys.ray(eye, look, 9), cur); const t = this.target;
    this.bar.update(this.pick, scrap, this.sorry > this.t ? 'That did not hold. Try again' : this.plan.no === 'blocked' && this.t - this.placed < 0.8 ? '' /* by what you have just put there */ : this.say(this.plan, kind, scrap), t ? t.kind : null, t ? Math.floor(DEFS[t.kind].cost * 0.5 * t.hp) : 0);
  }

  /** Where you look on the ground, pulled into reach and out of your own feet. */
  private aim(kind: BuildKind, eye: THREE.Vector3, look: THREE.Vector3, feet: { x: number; z: number }, phys: Physics) {
    const flat = Math.hypot(look.x, look.z), k = flat > 1e-4 ? 1 / flat : 0, d = phys.ray(eye, look, 12) * flat, half = DEFS[kind].half, off = this.turn * TURN;
    const room = kind === 'boards' ? 0 : Math.abs(Math.sin(off)) * half[0] + Math.abs(Math.cos(off)) * half[2] + 0.75, r = Math.min(REACH, Math.max(room, d));
    this.wish[0] = feet.x + look.x * k * r; this.wish[1] = 0; this.wish[2] = feet.z + look.z * k * r;
  }
  /** The structure under the crosshair that X may take down. wall = metres to the first solid thing. */
  private looked(o: THREE.Vector3, d: THREE.Vector3, wall: number, feet: { x: number; z: number }): StructureSnap | null {
    let best = wall + 0.15, hit: StructureSnap | null = null;
    for (const s of this.built) {
      if (Math.hypot(s.p[0] - feet.x, s.p[2] - feet.z) > BUILD_RANGE) continue;
      const h = DEFS[s.kind].half, sin = Math.sin(s.yaw), cos = Math.cos(s.yaw), x = o.x - s.p[0], y = o.y - s.p[1] - h[1], z = o.z - s.p[2];
      const ox = x * cos - z * sin, oz = x * sin + z * cos, dx = d.x * cos - d.z * sin, dz = d.x * sin + d.z * cos; let a = 0, b = best;
      for (let i = 0; i < 3 && a <= b; i++) { const p = i === 0 ? ox : i === 1 ? y : oz, v = i === 0 ? dx : i === 1 ? d.y : dz; if (Math.abs(v) < 1e-6) { if (Math.abs(p) > h[i]) b = -1; continue; } const t0 = (-h[i] - p) / v, t1 = (h[i] - p) / v; a = Math.max(a, Math.min(t0, t1)); b = Math.min(b, Math.max(t0, t1)); }
      if (a <= b && a < best) { best = a; hit = s; }
    }
    return hit;
  }
  private say(p: Plan, kind: BuildKind, scrap: number): string {
    switch (p.no) {
      case null: return '';
      case 'hands': return 'Your hands are full';
      case 'limit': return `${MAX_STRUCTURES} structures is the limit. Take one down`;
      case 'scrap': return `Need ${DEFS[kind].cost - scrap} more scrap`;
      case 'range': return 'Too far away';
      case 'slope': return 'Too steep';
      case 'opening': return 'Boards go on a doorway';
      case 'blocked': return 'Something is in the way';
    }
  }

  /** Notes the feet of this frame and returns those of TRAIL seconds ago. */
  private remember(cur: { x: number; y: number; z: number }) {
    const n = this.trail.length, now = this.trail[this.step = (this.step + 1) % n]; now.x = cur.x; now.y = cur.y; now.z = cur.z; now.t = this.t;
    let old = now; for (let i = 1; i < n; i++) { const p = this.trail[(this.step - i + n) % n]; if (p.t < 0 || p.t > old.t || Math.hypot(p.x - old.x, p.z - old.z) > 2) break; old = p; if (this.t - p.t >= TRAIL) break; }
    return old;
  }
  /** Wishes that were granted or have waited in vain leave the list of what counts as standing. */
  private settle(built: readonly StructureSnap[]) {
    if (built !== this.built) { this.built = built; this.stale = true; }
    for (let i = this.wishes.length - 1; i >= 0; i--) {
      const w = this.wishes[i], done = built.some(s => s.kind === w.s.kind && Math.abs(s.p[0] - w.s.p[0]) + Math.abs(s.p[2] - w.s.p[2]) < 0.05); if (!done && this.t < w.until) continue;
      if (!done) this.sorry = this.t + 1.6; this.wishes.splice(i, 1); this.stale = true;
    }
    if (this.stale) { this.stale = false; this.all.length = 0; for (const s of built) this.all.push(s); for (const w of this.wishes) this.all.push(w.s); }
  }
}
