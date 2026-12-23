// The recorder is cheap, old, and not on your side. Once in a long while one small thing on it is wrong for a few seconds: a head too many
// in the squad, a clock that runs back, the level of a microphone whose owner is dead, a battery that says it is empty while the torch
// still burns. Nobody points at it. Never health, never ammunition, never while anybody is fighting for their life.
import type { PlayerSnap } from '../../../shared/protocol';

export type Lie = 'count' | 'clock' | 'pip' | 'batt';
/** The first minutes are honest; then one lie, and this long the truth again. Seconds. */
const HONEST = 180, REST = 90;
/** The Extra counts as one of you from here, and until it is this far away again. */
const AMONG = 20, GONE = 23;
/** Calm for this long, or it says nothing. Anything hostile this near is not calm. */
const CALM = 14, HOSTILE = 11;
/** Nobody else within this many metres is alone. */
const ALONE = 16;
/** Chance per second in company and in the light; alone and in the dark each multiply it. With The Extra near it is all but certain. */
const CHANCE = 1 / 150, LONELY = 2.4, DARK = 2.2, EXTRA = 0.45;
const LAST: Record<Lie, readonly [number, number]> = { count: [7, 12], clock: [3.5, 6], pip: [1.4, 2.4], batt: [2.2, 3.6] };
interface Beast { kind: string; phase: number; x: number; y: number; z: number }

export class Lies {
  /** What is wrong right now, null = nothing. */
  now: Lie | null = null;
  /** Seconds of match that are honest. Tests set it to 0. */
  honest = HONEST;
  private t = 0; private len = 0; private rest = 0; private calm = 0; private ask = 0; private at = 0; private back = false; private who = 0; private hp = 0; private ammo = 0; private weapon = 0; private last: Lie | null = null; private was = 0;

  /** One head more than there is. */
  get extra() { return this.now === 'count' ? 1 : 0; }
  /** The clock to show for the true one. */
  clock(seconds: number): number { return this.now !== 'clock' ? seconds : Math.max(0, this.back ? this.at - (seconds - this.at) : this.at); }
  /** Level of a dead teammate's microphone, 0..1. */
  pip(id: number): number { return this.now === 'pip' && id === this.who ? Math.max(0, Math.min(1, Math.min(this.t, this.len - this.t) * 6)) * (0.35 + 0.65 * Math.abs(Math.sin(this.t * 9.1) * Math.sin(this.t * 3.7 + 1))) : 0; }
  get battery() { return this.now === 'batt'; }

  /** Every frame. monsters = as drawn; light = what the own torch gives, 0..1. */
  update(dt: number, me: PlayerSnap, others: readonly PlayerSnap[], monsters: readonly Beast[], elapsed: number, light: number): void {
    if (elapsed < this.was - 1) { this.stop(); this.rest = this.calm = 0; } this.was = elapsed;
    const ammo = me.ammo[0] + me.ammo[1], fired = me.weapon === this.weapon && ammo < this.ammo, hurt = me.hp < this.hp - 0.5; this.hp = me.hp; this.ammo = ammo; this.weapon = me.weapon;
    let among = false, near = false; const reach = this.now === 'count' ? GONE : AMONG;
    for (const m of monsters) { const d = Math.hypot(m.x - me.p[0], m.z - me.p[2]); if (m.kind === 'mimic' && (m.phase === 1 || m.phase === 6)) among ||= d < reach; else near ||= d < HOSTILE; }
    const fight = fired || hurt || near || me.grabbed_by !== 0 || me.downed || me.dead; this.calm = fight ? 0 : this.calm + dt; this.rest = Math.max(0, this.rest - dt);
    if (this.now) {
      this.t += dt; const over = fight || (this.now === 'count' && !among) || (this.now === 'batt' && !me.light) || (this.now === 'pip' && !others.some(o => o.id === this.who && o.dead));
      if (over || this.t >= this.len) this.stop(); return;
    }
    if ((this.ask += dt) < 1) return; this.ask = 0; if (elapsed < this.honest || this.rest > 0 || this.calm < Math.min(CALM, elapsed)) return;
    if (among) { if (Math.random() < EXTRA) this.tell('count', elapsed, others); return; }
    let alone = true, dead = false; for (const o of others) { if (o.dead) dead = true; else if (Math.hypot(o.p[0] - me.p[0], o.p[2] - me.p[2]) < ALONE) alone = false; }
    if (Math.random() > CHANCE * (alone ? LONELY : 1) * (light < 0.15 ? DARK : 1)) return;
    const can: Lie[] = ['clock']; if (dead) can.push('pip'); if (me.light && light > 0.4 && me.fault === 'none') can.push('batt'); const pick = can.filter(l => l !== this.last); this.tell((pick.length ? pick : can)[Math.floor(Math.random() * (pick.length || can.length))], elapsed, others);
  }
  /** Starts one now. For the director above and for tests. */
  tell(l: Lie, elapsed: number, others: readonly PlayerSnap[]): void {
    const [a, b] = LAST[l]; this.now = this.last = l; this.t = 0; this.len = a + Math.random() * (b - a); this.at = elapsed; this.back = Math.random() < 0.6; this.rest = REST; const dead = others.filter(o => o.dead); this.who = dead.length ? dead[Math.floor(Math.random() * dead.length)].id : 0;
  }
  private stop() { this.now = null; }
}
