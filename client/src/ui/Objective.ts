// What the squad is supposed to be doing, and which way it is from here. It comes up large when it changes, then rests as
// one quiet line at the top with an arrow, the metres to the nearest amber marker, and the map key. Survival has lines of
// its own (Survival.ts), and a match without stages has none.
import type { BeaconSnap, MatchSnap } from '../../../shared/protocol';
import { cls, h, show, text } from './dom';
import { settings } from './Settings';

/** Seconds it stands large, and the seconds of a timed stage that are worth looking at. */
const LARGE = 4, SOON = 15;
const clock = (t: number) => { const s = Math.max(0, Math.ceil(t)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
/** Where the player is looking, and the places the server says matter now. */
export interface Where { x: number; z: number; yaw: number; beacons: readonly BeaconSnap[] }

export class Objective {
  private arrow = h('span', { class: 'arrow', 'aria-hidden': 'true' }, '▲');
  private say = h('span', { class: 'what' });
  private dist = h('span', { class: 'away' });
  private count = h('b');
  private map = h('span', { class: 'mapkey' });
  readonly root = h('div', { class: 'goal', role: 'status', hidden: true }, this.arrow, this.say, this.dist, this.count, this.map);
  private key = ''; private left = 0; private done = -1;
  /** What the clock said when the stage began: the cage's stands still until somebody sends it up, and a clock that stands still is no clock. */
  private set = -1; private runs = false;
  /** Every frame of a match. loud = false keeps it small, for example while the player is down. */
  update(m: MatchSnap, dt: number, loud = true, at?: Where): void {
    const on = !!m.objective && m.stage !== 'day' && m.stage !== 'night'; show(this.root, on); if (!on) { this.key = ''; return; }
    if (m.stage !== this.key || m.progress > this.done) { this.left = m.stage !== this.key ? LARGE : LARGE * 0.5; if (this.key !== m.stage) { this.set = m.timer; this.runs = m.stage !== 'lift'; } this.key = m.stage; } if (!this.runs && m.timer !== this.set) { this.runs = true; this.left = LARGE * 0.5; } this.done = m.progress; this.left = (m.opening ?? 0) > 0 ? LARGE : Math.max(0, this.left - dt);
    text(this.say, m.objective); text(this.count, m.timer >= 0 ? this.runs ? clock(m.timer) : '' : m.goal > 1 ? `${m.progress} / ${m.goal}` : '');
    // The nearest amber marker, relative to where the camera faces. Screen right at yaw 0 is -X.
    let near: BeaconSnap | null = null, best = Infinity;
    if (at) for (const b of at.beacons) { const d = Math.hypot(b.p[0] - at.x, b.p[2] - at.z); if (d < best) { best = d; near = b; } }
    if (at && near) {
      const dx = near.p[0] - at.x, dz = near.p[2] - at.z, fwd = dx * Math.sin(at.yaw) + dz * Math.cos(at.yaw), right = -dx * Math.cos(at.yaw) + dz * Math.sin(at.yaw);
      this.arrow.style.transform = `rotate(${(Math.atan2(right, fwd) * 180 / Math.PI).toFixed(1)}deg)`; text(this.dist, `${Math.round(best)} m`); show(this.arrow, true); show(this.dist, true);
    } else { show(this.arrow, false); show(this.dist, false); }
    const rest = this.left <= 0 && this.count.textContent === '';
    cls(this.root, 'large', this.left > 0 && loud); cls(this.root, 'rest', rest); cls(this.root, 'soon', this.runs && m.timer >= 0 && m.timer <= SOON);
    text(this.map, `${settings.keyName('KeyM')} map`); show(this.map, this.left <= 0 && !!near);
  }
  /** A new match: whatever comes first is news again. */
  clear() { this.key = ''; this.set = -1; this.done = -1; this.left = 0; show(this.root, false); }
}
