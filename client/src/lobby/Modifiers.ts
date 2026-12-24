// Four ways to make the next match worse. Anybody flips them, everybody sees which are on.
import design from '../../../shared/game_design.json';
import type { Snapshot } from '../../../shared/protocol';
import { cls, h } from '../ui/dom';

export class Modifiers {
  private rows = design.modifiers.map(m => ({ m, el: h('button', { type: 'button', 'aria-pressed': 'false', title: m.text, 'data-qa': `mod-${m.key}`, onclick: () => this.set(this.mask ^ m.bit) }, m.name) }));
  readonly root = h('section', { class: 'mods', 'aria-label': 'Modifiers', 'data-qa': 'mods' }, ...this.rows.map(r => r.el));
  private mask = 0;

  /** `LobbySetModifiers`. */
  constructor(private set: (mask: number) => void) {}
  /** Every snapshot in the lobby. */
  update(s: Pick<Snapshot, 'modifiers'>): void {
    if (s.modifiers === this.mask) return; this.mask = s.modifiers;
    for (const { m, el } of this.rows) { const on = (this.mask & m.bit) !== 0; el.setAttribute('aria-pressed', String(on)); cls(el, 'mine', on); }
  }
}
