// Teammates breathe. You only notice when you stand close, it is dark and they are afraid; and you notice at once when it stops, because
// somebody who holds their breath has seen something. Two voices for the two nearest, built once.
import { Vector3 } from 'three';
import type { PlayerSnap } from '../../../shared/protocol';
import type { Sfx } from './Sfx';
import { Dial, Spot, bed, filter } from './Synth';

const NEAR = 7, HEAD = 1.45;
interface Mouth { spot: Spot; gain: Dial; hz: Dial; who: number; t: number; /** Length of this breath in or out, seconds. */ half: number; in: boolean }

export class Breaths {
  private mouths: Mouth[] = []; private spent = new Map<number, boolean>(); private best: (PlayerSnap | null)[] = [null, null];
  constructor(private sfx: Sfx) {}

  /** Every frame of a match. ears = the camera. */
  update(me: PlayerSnap, players: readonly PlayerSnap[], ears: { x: number; y: number; z: number }, dt: number): void {
    if (!this.sfx.running) return; if (!this.mouths.length) for (let i = 0; i < 2; i++) this.mouths.push(this.mouth(i));
    let a: PlayerSnap | null = null, b: PlayerSnap | null = null, da = NEAR, db = NEAR;
    for (const q of players) {
      if (q.id === me.id) continue; const out = !q.dead && q.breath >= 0.99 && !q.holding; if (out && !this.spent.get(q.id)) this.sfx.play('gasp', new Vector3(q.p[0], q.p[1] + HEAD, q.p[2])); if (out !== !!this.spent.get(q.id)) this.spent.set(q.id, out);
      if (q.dead || q.locker !== 0 && q.holding) continue; const d = Math.hypot(q.p[0] - ears.x, q.p[1] + HEAD - ears.y, q.p[2] - ears.z); if (d < da) { b = a; db = da; a = q; da = d; } else if (d < db) { b = q; db = d; }
    }
    // Whoever had a mouth keeps it, so nobody's breath jumps to somebody else.
    this.best[0] = a; this.best[1] = b; if ((a && this.mouths[1].who === a.id) || (b && this.mouths[0].who === b.id)) { this.best[0] = b; this.best[1] = a; }
    for (let i = 0; i < 2; i++) {
      const m = this.mouths[i], q = this.best[i]; m.t -= dt; if (!q || q.holding) { m.gain.to(0, 0.04); if (q) m.who = q.id; m.t = Math.min(m.t, 0.5); continue; }
      m.spot.move(q.p[0], q.p[1] + HEAD, q.p[2], q.id !== m.who); m.who = q.id; if (m.t > 0) { if (m.t < m.half * 0.45) m.gain.to(0, m.half * 0.14); continue; }
      const work = Math.max(q.fear, q.sprint ? 0.7 : 0, q.breath, q.downed ? 0.6 : 0, 1 - q.hp / 100); m.in = !m.in; m.half = (m.in ? 0.8 : 1.15) * (1.7 - 1.05 * Math.min(1, work)); m.t = m.half;
      m.gain.to(q.voice > 12 ? 0 : (0.02 + 0.13 * Math.min(1, work)) * (m.in ? 0.8 : 1), m.half * 0.18); m.hz.to(m.in ? 1700 + 400 * work : 680, m.half * 0.3);
    }
  }
  private mouth(i: number): Mouth {
    const c = this.sfx.ctx, spot = new Spot(c, this.sfx.listener.getInput(), 1.3, 1.6, 20), g = c.createGain(), f = filter(c, 'bandpass', 900, 1.1); g.gain.value = 0; bed(c, 0.9 + i * 0.21).connect(f).connect(g).connect(spot.panner);
    return { spot, gain: new Dial(c, g.gain, 0.1, 0.002), hz: new Dial(c, f.frequency, 0.1, 10), who: 0, t: i * 0.6, in: false, half: 1 };
  }
}
