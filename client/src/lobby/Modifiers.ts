// Four ways to make the next match worse. The host flips them, everybody sees which are on. What is still locked says how it is earned;
// the server checks that as well, so a lock here is only a courtesy.
import design from '../../../shared/game_design.json';
import type { Snapshot } from '../../../shared/protocol';
import { cls, h, show, text } from '../ui/dom';

export class Modifiers {
  private none = h('p', {}, 'No modifiers. It is bad enough.');
  private rows = design.modifiers.map(m => { const say = h('span'), el = h('button', { type: 'button', 'aria-pressed': 'false', 'data-qa': `mod-${m.key}`, onclick: () => this.flip(m.bit) }, h('b', {}, m.name), say); return { m, el, say }; });
  readonly root = h('section', { class: 'mods', 'aria-label': 'Modifiers', 'data-qa': 'mods' }, h('h2', {}, 'Modifiers'), h('div', { class: 'four' }, ...this.rows.map(r => r.el)), this.none);
  private mask = 0; private open = 0; private host = false; private drawn = '';

  /** `LobbySetModifiers`. */
  constructor(private set: (mask: number) => void) {}
  /** `Profile.unlocked`: bits this player may switch on while they are the host. */
  unlocked(bits: number): void { this.open = bits; this.draw(); }
  /** Every snapshot in the lobby. */
  update(s: Pick<Snapshot, 'modifiers' | 'host_id'>, me: number): void { this.mask = s.modifiers; this.host = s.host_id === me; this.draw(); }
  private flip(bit: number) { if (this.host && (this.open & bit || this.mask & bit)) this.set(this.mask ^ bit); }
  private draw() {
    const key = `${this.mask}|${this.open}|${this.host}`; if (key === this.drawn) return; this.drawn = key;
    for (const { m, el, say } of this.rows) {
      const on = (this.mask & m.bit) !== 0, free = on || (this.open & m.bit) !== 0; show(el, this.host || on); text(say, this.host && !free ? `Locked. ${m.unlock}.` : m.text);
      // aria-disabled, not disabled: a lock that cannot be reached with the keyboard cannot say how it opens.
      el.setAttribute('aria-pressed', String(on)); el.setAttribute('aria-disabled', String(!this.host || !free)); cls(el, 'mine', on); cls(el, 'locked', this.host && !free); cls(el, 'fixed', !this.host);
    }
    show(this.none, !this.host && this.mask === 0);
  }
}
