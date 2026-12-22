// Player settings, kept in this browser. One shared instance: the lobby and the pause overlay open the same panel.
import { h } from './dom';

const KEY = 'horror.settings';

export class Settings {
  /** The Wrong Camera. Off: a monster's picture never replaces yours. App copies it into FeedCut.enabled. */
  feedCut = true;
  /** For photosensitive players. App copies it into Storm.gentle, Lightning.gentle and Effects.gentle. Until they choose, the system decides. */
  softFlash = matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** Called after every change, with the new values already in place. */
  onChange: ((s: Settings) => void) | null = null;
  private cut = h('input', { type: 'checkbox', role: 'switch', 'data-qa': 'set-feedcut' });
  private soft = h('input', { type: 'checkbox', role: 'switch', 'data-qa': 'set-softflash' });
  readonly root = h('dialog', { class: 'settings', 'data-qa': 'settings', 'aria-labelledby': 'settings-title' }, h('h2', { id: 'settings-title' }, 'Settings'),
    h('label', {}, h('b', {}, 'Camera faults'), h('span', {}, 'Now and then your recorder shows another camera for two seconds, with flashes of static.'), this.cut),
    h('label', {}, h('b', {}, 'Reduced flashes'), h('span', {}, 'Lightning becomes one slow, dim swell. Your own shots light the woods less, and camera faults are off.'), this.soft));

  constructor() {
    try { const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown> | null; if (typeof v?.feedCut === 'boolean') this.feedCut = v.feedCut; if (typeof v?.softFlash === 'boolean') this.softFlash = v.softFlash; } catch { /* storage blocked or damaged: defaults */ }
    this.root.append(h('button', { class: 'main', type: 'button', onclick: () => this.close() }, 'Done'));
    this.root.addEventListener('click', e => { if (e.target === this.root) this.close(); }); // the backdrop belongs to the dialog element
    this.root.addEventListener('keydown', e => e.stopPropagation());
    this.cut.onchange = this.soft.onchange = () => { this.feedCut = this.cut.checked; this.softFlash = this.soft.checked; try { localStorage.setItem(KEY, JSON.stringify({ feedCut: this.feedCut, softFlash: this.softFlash })); } catch { /* it still holds until the page closes */ } this.onChange?.(this); };
  }
  open() { if (!this.root.isConnected) document.body.append(this.root); this.cut.checked = this.feedCut; this.soft.checked = this.softFlash; if (!this.root.open) this.root.showModal(); }
  close() { this.root.close(); }
}
export const settings = new Settings();
