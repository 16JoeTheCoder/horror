// What the dead see at the edge of the picture: whose camera this is and how they are, everybody else in a short list, and the one thing
// a dead player can still do to the world: make a lamp flicker beside the one they watch.
import { SQUAD_COLORS } from '../../../shared/characters';
import { LAMP_PING_CD, type PlayerSnap } from '../../../shared/protocol';
import { cls, h, show, text } from './dom';
import { settings } from './Settings';
import './lane2.css';

const PIPS = 5, TALKS = 12;
export const tint = (p: PlayerSnap) => `#${SQUAD_COLORS[(p.slot ?? p.char_id) % SQUAD_COLORS.length].toString(16).padStart(6, '0')}`;
const torch = (p: PlayerSnap) => p.locker ? 'hiding' : !p.light ? 'torch off' : p.fault !== 'none' || p.beam < 0.15 ? 'torch failing' : p.charge < 0.25 ? 'torch low' : 'torch on';
const how = (p: PlayerSnap) => !p.connected ? 'gone' : p.dead ? p.haunts ? 'in a monster' : 'dead' : p.downed ? 'down' : p.grabbed_by ? 'taken' : '';
const pips = () => h('span', { class: 'pips', 'aria-hidden': 'true' }, ...Array.from({ length: PIPS }, () => h('i')));
const fill = (e: HTMLElement, hp: number) => { const n = Math.ceil(Math.max(0, Math.min(100, hp)) / 100 * PIPS); for (let i = 0; i < PIPS; i++) cls(e.children[i] as HTMLElement, 'full', i < n); cls(e, 'low', n <= 2); };
interface Row { el: HTMLElement; name: HTMLElement; hp: HTMLElement; st: HTMLElement }

export class SpectatorBar {
  private who = h('b'); private hp = pips(); private torch = h('span', { class: 'torch' }); private mic = h('i', { class: 'mic', role: 'img', 'aria-label': 'Talking' });
  private cap = h('kbd'); private word = h('span'); private bar = h('i'); private ping = h('div', { class: 'ping' }, h('span', {}, this.cap, this.word), h('div', { class: 'track' }, this.bar));
  private strip = h('div', { class: 'strip' }, h('div', { class: 'whose' }, this.mic, this.who, this.hp, this.torch), this.ping, h('span', { class: 'hint' }, h('kbd', {}, 'LMB'), ' next  ', h('kbd', {}, 'RMB'), ' back'));
  private list = h('div', { class: 'others', 'aria-label': 'Team' }); private rows = new Map<number, Row>(); private target = 0; private ready = false;
  readonly root = h('div', { class: 'spectator', hidden: true, 'data-qa': 'spectator' }, this.strip, this.list);
  /** F: a lamp near the one you watch flickers. */
  onPing: (target: number) => void = () => {};
  /** True = the key was ours. The server has the last word on the 20 seconds. */
  key(code: string): boolean { if (code !== 'KeyF') return false; if (this.ready && this.target) { this.onPing(this.target); this.ready = false; cls(this.ping, 'sent', true); setTimeout(() => cls(this.ping, 'sent', false), 350); } return true; }
  /** watching = id of the player whose picture it is, 0 = your own body. */
  update(on: boolean, me: PlayerSnap, watching: number, players: readonly PlayerSnap[]): void {
    show(this.root, on); if (!on) { this.target = 0; return; }
    const w = players.find(p => p.id === watching && p.id !== me.id); this.target = w && !w.dead ? w.id : 0; this.ready = me.ping_cd <= 0;
    text(this.who, w ? w.name : 'Your own camera'); this.who.style.color = w ? tint(w) : ''; show(this.hp, !!w); show(this.torch, !!w); cls(this.mic, 'on', !!w && w.voice > TALKS); if (w) { fill(this.hp, w.hp); text(this.torch, how(w) || torch(w)); }
    const left = Math.min(1, Math.max(0, me.ping_cd / LAMP_PING_CD)); show(this.ping, !!w); cls(this.ping, 'wait', left > 0); text(this.cap, settings.keyName('KeyF')); text(this.word, left > 0 ? `Lamp, ${Math.ceil(me.ping_cd)} s` : 'Flicker lamp'); this.bar.style.setProperty('--p', String(1 - left));
    for (const p of players) {
      if (p.id === me.id || !p.connected) continue; let r = this.rows.get(p.id);
      if (!r) { const name = h('b'), hp = pips(), st = h('span'); r = { el: h('div', {}, name, hp, st), name, hp, st }; this.rows.set(p.id, r); this.list.append(r.el); }
      text(r.name, p.name); r.name.style.color = tint(p); fill(r.hp, p.dead ? 0 : p.hp); text(r.st, how(p)); cls(r.el, 'seen', p.id === watching); cls(r.el, 'dead', p.dead); cls(r.el, 'talks', p.voice > TALKS);
    }
    for (const [id, r] of this.rows) if (!players.some(p => p.id === id && p.connected)) { r.el.remove(); this.rows.delete(id); }
  }
}
