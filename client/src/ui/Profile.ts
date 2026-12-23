// Your own file: what you have done in all your matches, and what it got you. The server sends it to nobody else.
import type { ServerMsg } from '../../../shared/protocol';
import { h, show, text } from './dom';

export type File = Extract<ServerMsg, { type: 'Profile' }>;
/** In the order of BADGES in store.rs. */
export const BADGES: Record<string, readonly [name: string, how: string]> = {
  fooled: ['Fooled', 'Walked up to a voice that was nobody'], chapter1: ['Chapter 1', 'Got off the mountain'], chapter2: ['Chapter 2', 'Got out of the dam'], night3: ['Night 3', 'Held the fire for three nights'], night6: ['Night 6', 'Held the fire for six nights'],
  matriarch: ['Matriarch', 'Was there when she fell'], abomination: ['Abomination', 'Was there when it fell'], medic: ['Medic', '25 friends put back on their feet'], butterfingers: ['Butterfingers', '25 jammed triggers'], regular: ['Regular', 'Died ten times and came back for more'],
};
const span = (s: number) => s >= 3600 ? `${(s / 3600).toFixed(1)} h` : `${Math.floor(s / 60)} min`;

export class Profile {
  private line = h('p'); private list = h('ul', { 'aria-label': 'Badges' });
  readonly root = h('section', { class: 'file', 'aria-label': 'Your record', 'data-qa': 'profile', hidden: true }, h('h2', {}, 'Your record'), this.line, this.list);
  /** The ServerMsg `Profile`, after joining and after every match. */
  set(p: File): void {
    const s = p.stats, n = (v: number, one: string, many = `${one}s`) => `${v} ${v === 1 ? one : many}`;
    text(this.line, s.matches ? `${n(s.matches, 'match', 'matches')}, ${s.wins} won, ${span(s.playtime)}. ${n(s.kills, 'kill')}, ${n(s.deaths, 'death')}, ${n(s.revives, 'revive')}, ${n(s.jams, 'jam')}.${s.best_night ? ` Best night ${s.best_night}.` : ''}${s.clips ? ` ${n(s.clips, 'tape')} kept.` : ''}` : 'Nothing on file yet. That will change.');
    this.list.replaceChildren(...p.badges.filter(b => b in BADGES).map(b => h('li', { title: BADGES[b][1], 'data-qa': `badge-${b}` }, BADGES[b][0]))); show(this.list, this.list.childElementCount > 0); show(this.root, true);
  }
}
