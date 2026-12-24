// What the squad is supposed to be doing. It comes up large when it changes, then shrinks to one quiet line in the corner; a count
// or a clock stays readable there. Survival has lines of its own (Survival.ts), and a match without stages has none.
import type { MatchSnap } from '../../../shared/protocol';
import { cls, h, show, text } from './dom';

/** Seconds it stands large, and the seconds of a timed stage that are worth looking at. */
const LARGE = 4, SOON = 15;
const clock = (t: number) => { const s = Math.max(0, Math.ceil(t)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export class Objective {
  private say = h('span', { class: 'what' }); private count = h('b'); readonly root = h('div', { class: 'goal', role: 'status', hidden: true }, this.say, this.count);
  private key = ''; private left = 0; private done = -1;
  /** What the clock said when the stage began: the cage's stands still until somebody sends it up, and a clock that stands still is no clock. */
  private set = -1; private runs = false;
  /** Every frame of a match. loud = false keeps it small, for example while the player is down. */
  update(m: MatchSnap, dt: number, loud = true): void {
    const on = !!m.objective && m.stage !== 'day' && m.stage !== 'night'; show(this.root, on); if (!on) { this.key = ''; return; }
    if (m.stage !== this.key || m.progress > this.done) { this.left = m.stage !== this.key ? LARGE : LARGE * 0.5; if (this.key !== m.stage) { this.set = m.timer; this.runs = m.stage !== 'lift'; } this.key = m.stage; } if (!this.runs && m.timer !== this.set) { this.runs = true; this.left = LARGE * 0.5; } this.done = m.progress; this.left = Math.max(0, this.left - dt);
    text(this.say, m.objective); text(this.count, m.timer >= 0 ? this.runs ? clock(m.timer) : '' : m.goal > 1 ? `${m.progress} / ${m.goal}` : ''); cls(this.root, 'large', this.left > 0 && loud); cls(this.root, 'rest', this.left <= 0 && this.count.textContent === ''); cls(this.root, 'soon', this.runs && m.timer >= 0 && m.timer <= SOON);
  }
  /** A new match: whatever comes first is news again. */
  clear() { this.key = ''; this.set = -1; this.done = -1; this.left = 0; show(this.root, false); }
}
