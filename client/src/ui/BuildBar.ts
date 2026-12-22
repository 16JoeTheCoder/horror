// Shown only while building: what the keys 1 to 6 pick, what it costs, and why not. The reason stands by the crosshair,
// because that is where the eyes are.
import type { BuildKind } from '../../../shared/protocol';
import { DEFS, KINDS } from '../build/defs';
import { cls, h, show, text } from './dom';

const SHORT: Record<BuildKind, string> = { barricade: 'Wall', spikes: 'Spikes', platform: 'Platform', floodlight: 'Light', bench: 'Bench', boards: 'Boards' };

export class BuildBar {
  private why = h('div', { class: 'why', role: 'status' });
  private picks = KINDS.map((k, i) => h('span', {}, h('kbd', {}, String(i + 1)), SHORT[k], h('i', {}, String(DEFS[k].cost))));
  private keys = h('div', { class: 'keys' }, h('span', {}, h('kbd', {}, 'Click'), 'place'), h('span', {}, h('kbd', {}, 'R'), 'turn'), h('span', {}, h('kbd', {}, 'B'), 'done'));
  private down = h('span', { class: 'down', hidden: true }); private downText = h('span');
  readonly root = h('div', { class: 'build', hidden: true }, this.why, h('div', { class: 'tray' }, h('div', { class: 'picks' }, ...this.picks), this.keys));
  private kind = -1; private scrap = -1;
  constructor() { this.down.append(h('kbd', {}, 'X'), this.downText); this.keys.append(this.down); }

  /** why = '' when it can be built. target = what X would take down now, with the scrap that comes back. */
  update(kind: number, scrap: number, why: string, target: BuildKind | null, back: number): void {
    show(this.root, true); text(this.why, why);
    if (kind !== this.kind) { this.kind = kind; this.picks.forEach((e, i) => cls(e, 'on', i === kind)); }
    if (scrap !== this.scrap) { this.scrap = scrap; this.picks.forEach((e, i) => cls(e, 'poor', DEFS[KINDS[i]].cost > scrap)); }
    show(this.down, !!target); if (target) text(this.downText, `take the ${SHORT[target].toLowerCase()} down, ${back} scrap back`);
  }
  /** A click that could not be granted. */
  refuse(): void { this.why.classList.remove('nope'); void this.why.offsetWidth; this.why.classList.add('nope'); }
  hide(): void { show(this.root, false); }
}
