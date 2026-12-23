// The code for the dam, as your fingers type it: four digits in the window of the terminal, one beep each, and it opens. Nothing
// to solve and nothing that takes the keys away. The server has already said yes; this is how it looks.
import type { GameEvent } from '../../../shared/protocol';
import { cls, h, show, text } from './dom';

/** Nine people on the night shift. */
const CODE = '0009', EVERY = 0.13, REST = 0.22, STANDS = 0.95;

export class Keypad {
  private cells = [...CODE].map(() => h('b', {}, '_')); readonly root = h('div', { class: 'keypad', role: 'status', 'data-qa': 'keypad', hidden: true }, ...this.cells);
  private t = -1; private n = 0;
  /** Each digit, and `last` once it is taken: a beep, then two higher ones. */
  onKey: ((last: boolean) => void) | null = null;
  /** The `interact` events. mine = this player typed it; whoever stands beside only hears it. */
  event(e: GameEvent, mine: boolean): void {
    if (e.kind !== 'interact' || e.what !== 'terminal' || e.key !== 'crest') return; this.t = 0; this.n = 0; for (const c of this.cells) text(c, '_'); cls(this.root, 'open', false); show(this.root, mine);
  }
  /** Every frame. */
  update(dt: number): void {
    if (this.t < 0) return; this.t += dt; const end = CODE.length * EVERY + REST;
    while (this.n < CODE.length && this.t >= this.n * EVERY + 0.04) { text(this.cells[this.n], CODE[this.n]); this.n++; this.onKey?.(false); }
    if (this.n === CODE.length && this.t >= end) { this.n++; cls(this.root, 'open', true); this.onKey?.(true); }
    if (this.t > end + STANDS) this.clear();
  }
  clear(): void { this.t = -1; show(this.root, false); }
}
