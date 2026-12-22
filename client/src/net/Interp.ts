import type { EnemySnap, PlayerSnap, Snapshot } from '../../../shared/protocol';
import { TICK_HZ } from '../../../shared/protocol';
import type { MonsterPose } from './MonsterPose';

const DELAY = 0.1;
export interface Pose { x: number; y: number; z: number; yaw: number; pitch: number; s: PlayerSnap }

export function lerpAngle(a: number, b: number, t: number) {
  const d = ((b - a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  return a + d * t;
}

/** Lists kept for monsters: 0.8 s at 15 Hz. Faster than JUMP between two lists is a teleport, not a run. */
const LISTS = 12, JUMP = 2.5, NONE: readonly EnemySnap[] = [];
interface EnemyList { tick: number; list: readonly EnemySnap[] }
interface Track { pose: MonsterPose; used: number }

/** Finds a monster by id. Lists keep their order from tick to tick, so the hint nearly always hits. */
function byId(list: readonly EnemySnap[], id: number, hint: number): EnemySnap | null {
  if (hint < list.length && list[hint].id === id) return list[hint];
  for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
  return null;
}

/** Buffers snapshots and samples them 100 ms in the past on a smoothed server clock. */
export class Interp {
  private buf: Snapshot[] = [];
  private offset = NaN;

  push(s: Snapshot, now: number) {
    const last = this.buf[this.buf.length - 1];
    if (last && s.tick < last.tick) return;
    if (last && s.phase !== last.phase) { this.buf.length = 0; this.dropMonsters(); }
    this.buf.push(s);
    if (this.buf.length > 40) this.buf.shift();
    if (s.enemies) { if (this.lists.length >= LISTS) this.lists.shift(); this.lists.push({ tick: s.tick, list: s.enemies }); }
    const o = now - s.tick / TICK_HZ;
    // Follow early packets quickly and late ones slowly: that tracks the least-delayed path.
    if (Number.isNaN(this.offset) || Math.abs(o - this.offset) > 1) this.offset = o;
    else this.offset += (o - this.offset) * (o < this.offset ? 0.25 : 0.02);
  }
  reset() { this.buf.length = 0; this.offset = NaN; this.dropMonsters(); }
  get latest(): Snapshot | undefined { return this.buf[this.buf.length - 1]; }

  sample(id: number, now: number): Pose | null {
    const t = (now - this.offset - DELAY) * TICK_HZ;
    let b = this.buf.findIndex(s => s.tick >= t);
    if (b < 0) b = this.buf.length - 1;
    const B = this.buf[b], A = this.buf[Math.max(0, b - 1)];
    if (!B) return null;
    const pb = B.players.find(p => p.id === id); if (!pb) return null;
    const pa = A.players.find(p => p.id === id) ?? pb;
    const span = B.tick - A.tick, k = span > 0 ? Math.min(1, Math.max(0, (t - A.tick) / span)) : 1;
    // Teleports (match start, respawn) must not be smeared across the map.
    const jump = Math.hypot(pb.p[0] - pa.p[0], pb.p[1] - pa.p[1], pb.p[2] - pa.p[2]) > 2.5;
    const l = (i: number) => jump ? pb.p[i] : pa.p[i] + (pb.p[i] - pa.p[i]) * k;
    return { x: l(0), y: l(1), z: l(2), yaw: lerpAngle(pa.yaw, pb.yaw, k), pitch: pa.pitch + (pb.pitch - pa.pitch) * k, s: pb };
  }

  private lists: EnemyList[] = [];
  private tracks = new Map<number, Track>(); private spare: Track[] = []; private out: MonsterPose[] = [];
  private run = 0; private sampled = NaN;
  /** The newest list the server sent. `latest.enemies` is null on every odd tick, this never is. */
  get enemies(): readonly EnemySnap[] { return this.lists.length ? this.lists[this.lists.length - 1].list : NONE; }
  private dropMonsters() { this.lists.length = 0; this.out.length = 0; this.sampled = NaN; this.tracks.forEach(this.retire); this.tracks.clear(); }
  private retire = (t: Track) => { this.spare.push(t); };
  private sweep = (t: Track, id: number) => { if (t.used !== this.run) { this.spare.push(t); this.tracks.delete(id); } };

  /**
   * Every monster as it stood 100 ms ago, on the same clock as the players. The array and its objects are reused by
   * the next call. A monster missing from the newest list is gone at once: from then on its ragdoll stands in for it.
   */
  monsters(now: number): readonly MonsterPose[] {
    const out = this.out, L = this.lists; let n = 0; this.run++;
    const dt = Number.isNaN(this.sampled) ? 1 : Math.min(0.25, Math.max(0, now - this.sampled)); this.sampled = now;
    if (L.length) {
      const t = (now - this.offset - DELAY) * TICK_HZ, last = L[L.length - 1];
      let b = 0; while (b < L.length - 1 && L[b].tick < t) b++;
      const B = L[b], A = L[b > 0 ? b - 1 : 0], span = B.tick - A.tick, k = span > 0 ? Math.min(1, Math.max(0, (t - A.tick) / span)) : 1;
      const ease = 1 - Math.exp(-10 * dt);
      for (let i = 0; i < B.list.length; i++) {
        const eb = B.list[i], newest = B === last ? eb : byId(last.list, eb.id, i); if (!newest) continue;
        const ea = span > 0 ? byId(A.list, eb.id, i) ?? eb : eb;
        const dx = eb.p[0] - ea.p[0], dy = eb.p[1] - ea.p[1], dz = eb.p[2] - ea.p[2], jump = dx * dx + dy * dy + dz * dz > JUMP * JUMP, f = jump ? 1 : k;
        let tr = this.tracks.get(eb.id); const fresh = !tr;
        if (!tr) { tr = this.spare.pop() ?? { pose: { id: 0, kind: 'crawler', x: 0, y: 0, z: 0, yaw: 0, speed: 0, state: 'idle', state_t: 0, hp: 1, limbs: 0, target: 0, phase: 0, voice: 0 }, used: 0 }; this.tracks.set(eb.id, tr); }
        tr.used = this.run; const p = tr.pose, v = jump || span <= 0 ? 0 : Math.hypot(dx, dz) * TICK_HZ / span;
        p.speed = fresh || jump ? v : p.speed + (v - p.speed) * ease;
        p.id = eb.id; p.kind = eb.kind; p.x = ea.p[0] + dx * f; p.y = ea.p[1] + dy * f; p.z = ea.p[2] + dz * f; p.yaw = jump ? eb.yaw : lerpAngle(ea.yaw, eb.yaw, k);
        // state_t runs on between lists. Until the moment the new state began, the old one is still playing.
        const into = eb.state_t + (Math.min(t, B.tick + 8) - B.tick) / TICK_HZ;
        if (into >= 0 || ea === eb) { p.state = eb.state; p.state_t = Math.max(0, into); } else { p.state = ea.state; p.state_t = ea.state_t + Math.max(0, t - A.tick) / TICK_HZ; }
        p.hp = newest.hp; p.limbs = newest.limbs; p.target = newest.target; p.phase = newest.phase; p.voice = 0; out[n++] = p;
      }
    }
    out.length = n; if (this.tracks.size > n) this.tracks.forEach(this.sweep);
    return out;
  }
}
