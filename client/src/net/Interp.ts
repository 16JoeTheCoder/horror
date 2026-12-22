import type { PlayerSnap, Snapshot } from '../../../shared/protocol';
import { TICK_HZ } from '../../../shared/protocol';

const DELAY = 0.1;
export interface Pose { x: number; y: number; z: number; yaw: number; pitch: number; s: PlayerSnap }

export function lerpAngle(a: number, b: number, t: number) {
  const d = ((b - a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  return a + d * t;
}

/** Buffers snapshots and samples them 100 ms in the past on a smoothed server clock. */
export class Interp {
  private buf: Snapshot[] = [];
  private offset = NaN;

  push(s: Snapshot, now: number) {
    const last = this.buf[this.buf.length - 1];
    if (last && s.tick < last.tick) return;
    if (last && s.phase !== last.phase) this.buf.length = 0;
    this.buf.push(s);
    if (this.buf.length > 40) this.buf.shift();
    const o = now - s.tick / TICK_HZ;
    // Follow early packets quickly and late ones slowly: that tracks the least-delayed path.
    if (Number.isNaN(this.offset) || Math.abs(o - this.offset) > 1) this.offset = o;
    else this.offset += (o - this.offset) * (o < this.offset ? 0.25 : 0.02);
  }
  reset() { this.buf.length = 0; this.offset = NaN; }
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
}
