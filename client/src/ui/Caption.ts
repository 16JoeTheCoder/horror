// What somebody beside you says, under the picture. Survivors.ts decides who is near enough to be read. A line that is broken off
// stays broken off: it stands at the word where the voice stopped.
import type { How } from '../audio/Survivors';
import { cls, h, show, text } from './dom';

/** Seconds a line stands after its last word, and after it was broken off. */
const LINGER = 0.9, STUMP = 1.3;

export class Caption {
  private who = h('b'); private line = h('span'); readonly root = h('div', { class: 'said', role: 'log', 'aria-live': 'polite', hidden: true }, this.who, this.line);
  private msg = ''; private sec = 0; private t = 0; private left = 0;
  /** SurvivorVoice.onLine. sec = how long the voice takes for it. */
  say(name: string, msg: string, sec: number, how: How = 'clean'): void { this.msg = msg; this.sec = sec; this.t = 0; this.left = sec + LINGER; text(this.who, name); show(this.who, name !== ''); text(this.line, msg); cls(this.root, 'after', how === 'after'); cls(this.root, 'wrong', how === 'wrong'); show(this.root, true); }
  /** SurvivorVoice.onCut: the voice has stopped in the middle of it. */
  cut(): void { if (this.left <= 0 || this.t >= this.sec) return; const n = Math.max(2, Math.floor(this.msg.length * this.t / this.sec)); text(this.line, `${this.msg.slice(0, n).replace(/[^a-z]+$/i, '')}-`); this.t = this.sec; this.left = STUMP; }
  /** Every frame. */
  update(dt: number): void { if (this.left <= 0) return; this.t += dt; if ((this.left -= dt) <= 0) show(this.root, false); }
  clear(): void { this.left = 0; show(this.root, false); }
}
