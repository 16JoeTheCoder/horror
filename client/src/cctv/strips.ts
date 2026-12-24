// One column under the clock line for everything that wants to be read right now: the swap, the drill, the bed that calls, the vote, the company.
// They stand side by side and wrap, so two of them never lie on each other. Seen on the full-screen desk too.
import { h } from '../ui/dom';

let box: HTMLElement | null = null;
export function strips(ui: HTMLElement): HTMLElement { if (!box || box.parentElement !== ui) ui.append(box = h('div', { class: 'strips overdesk' })); return box; }
/** What everybody would call 0:59. */
export const mmss = (t: number): string => { const s = Math.max(0, Math.ceil(t)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
export const two = (n: number): string => String(n).padStart(2, '0');
