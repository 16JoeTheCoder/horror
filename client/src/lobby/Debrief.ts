// What the insurance will want to know. Stands beside the lobby after a match, never in front of the buttons that start the next one.
import type { Award, PlayerTotals, ServerMsg } from '../../../shared/protocol';
import { h, show, text } from '../ui/dom';

export type Ending = Extract<ServerMsg, { type: 'MatchEnd' }>;
/** One line under each award. Dry: the form was filled in by somebody who was not there. */
const LINES: Record<string, readonly string[]> = {
  jams: ['The rifle has asked to be reassigned.', 'Maintenance is a mindset. This was not it.', 'Pulled the trigger with confidence. The gun had none.'],
  ff_dmg: ['Teamwork is a contact sport.', 'Everyone was somebody\'s target. Mostly theirs.', 'Remains convinced it was a monster.'],
  loudest: ['Heard clearly on the mainland.', 'The woods now know this one by name.', 'Volume was never going to be the plan that worked.'],
  revives: ['Has touched more wounds than soap.', 'Medical training: a poster in the canteen.', 'Kept them alive. Has not been thanked.'],
  kills: ['The retreat does not have a hunting licence.', 'Wildlife numbers have been revised.', 'Found something to be good at, at last.'],
  limbs_lost: ['Please check the lost property box.', 'Leaves lighter than on arrival.', 'The waiver covers this, joint by joint.'],
};
const SAYS: Record<string, (v: number) => string> = { jams: v => `${v} jam${v === 1 ? '' : 's'}`, ff_dmg: v => `${Math.round(v)} damage to friends`, loudest: v => `${Math.round(v * 100)}% of full scale`, revives: v => `${v} revive${v === 1 ? '' : 's'}`, kills: v => `${v} put down`, limbs_lost: v => `${v} limb${v === 1 ? '' : 's'} short` };
const COLUMNS: readonly [head: string, title: string, of: (t: PlayerTotals) => number][] = [['Kills', 'Monsters put down', t => t.kills], ['Down', 'Times on the ground', t => t.downs], ['Dead', 'Times dead', t => t.deaths], ['Rev.', 'Friends revived', t => t.revives], ['Jams', 'Jammed triggers', t => t.jams], ['FF', 'Damage to friends', t => Math.round(t.ff_dmg)], ['Limbs', 'Limbs lost', t => t.limbs_lost], ['Built', 'Things built', t => t.built]];
const clock = (s: number) => { const t = Math.max(0, Math.round(s)), two = (n: number) => String(n).padStart(2, '0'); return t >= 3600 ? `${Math.floor(t / 3600)}:${two(Math.floor(t / 60) % 60)}:${two(t % 60)}` : `${Math.floor(t / 60)}:${two(t % 60)}`; };

export class Debrief {
  private title = h('h2', { id: 'debrief-title' }); private sub = h('p'); private prizes = h('ul'); private table = h('table');
  private shut = h('button', { type: 'button', 'data-qa': 'debrief-close', onclick: () => this.close() }, 'Close');
  /** Sector-9 (CS17): the same again at once. Only whoever may start a match sees it. */
  onRetry: (() => void) | null = null; private retry = h('button', { type: 'button', class: 'main', 'data-qa': 'debrief-retry', hidden: true, onclick: () => this.onRetry?.() }, 'Retry');
  private nine = h('dl', { class: 'nine', hidden: true });
  readonly root = h('section', { class: 'debrief', 'aria-labelledby': 'debrief-title', 'data-qa': 'debrief', hidden: true }, this.title, this.sub, this.nine, h('div', { class: 'row' }, this.retry, this.shut), this.prizes, h('div', { class: 'wide' }, this.table));
  /** Brings it back. For the lobby's own row of buttons; hidden until there was a match. */
  readonly again = h('button', { type: 'button', 'data-qa': 'debrief-again', hidden: true, onclick: () => { show(this.root, true); show(this.again, false); this.shut.focus(); } }, 'Last match');

  /** It opened for a match that ended like this, and somebody put it away by hand. For LastCall.ts. */
  onShow: ((m: Ending) => void) | null = null; onClose: (() => void) | null = null;

  constructor() { addEventListener('keydown', e => { if (e.code === 'Escape' && !this.root.hidden && !document.querySelector('dialog[open]')) this.close(); }); }

  /** On MatchEnd, with the squad as it was in the last snapshot: the lobby world follows at once. */
  show(m: Ending, squad: readonly { id: number; name: string }[], me: number, host = false): void {
    const names = new Map(squad.map(p => [p.id, p.name])), who = (id: number) => names.get(id) ?? 'Somebody who left', survival = m.mode === 'survival', watch = m.mode === 'watch';
    text(this.title, m.won ? survival || watch ? 'The sun came up' : 'You got out' : survival ? 'The fire went out' : m.redline ? 'Sector-9 is theirs' : 'Nobody signed out'); this.title.className = m.won ? 'won' : 'lost';
    show(this.retry, !!m.redline && host); show(this.nine, !!m.redline); text(this.shut, m.redline ? 'Lobby' : 'Close'); if (m.redline) this.sector(m.redline);
    text(this.sub, m.redline ? `Redline Sector-9, ${clock(m.redline.survived)} on tape. Longest so far: ${clock(this.best(m.redline.survived))}.` : `${m.won ? 'Won' : 'Lost'}. ${survival ? `Camp Endless, night ${m.night}` : m.mode === 'story2' ? 'Story, chapter 2' : watch ? 'St. Jude, Night Watch' : m.mode === 'lockdown' ? 'St. Jude, Lockdown' : 'Story'}, ${clock(m.elapsed)} on tape.`);
    this.prizes.replaceChildren(...(m.awards.length ? m.awards.map((a, i) => this.prize(a, who(a.player_id), Math.round(m.elapsed) + i)) : [h('li', {}, h('span', {}, 'No awards. Nobody did anything worth writing down.'))]));
    this.table.replaceChildren(h('caption', {}, 'Totals'), h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Name'), ...COLUMNS.map(c => h('th', { scope: 'col', title: c[1], 'aria-label': c[1] }, c[0])))), h('tbody', {}, ...m.totals.map(t => h('tr', { class: t.player_id === me ? 'me' : null }, h('th', { scope: 'row' }, who(t.player_id)), ...COLUMNS.map(c => h('td', {}, String(c[2](t))))))));
    show(this.root, true); show(this.again, false); this.root.scrollTop = 0; this.onShow?.(m);
  }
  private sector(r: NonNullable<Ending['redline']>) {
    this.nine.replaceChildren(...([['Time survived', clock(r.survived)], ['Zombies killed', r.kills], ['Outposts rotated', r.rotated], ['Infections cured', r.cured], ['Squadmates turned', r.turned]] as const).flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, String(v))]));
  }
  private best(now: number): number { let was = 0; try { was = Number(localStorage.getItem('horror.sector9')) || 0; localStorage.setItem('horror.sector9', String(Math.max(was, now))); } catch { /* no storage, no record */ } return Math.max(was, now); }
  private prize(a: Award, name: string, seed: number) { const l = LINES[a.key]; return h('li', { 'data-qa': `award-${a.key}` }, h('b', {}, a.title), h('span', {}, `${name}, ${SAYS[a.key]?.(a.value) ?? String(Math.round(a.value))}`), l ? h('i', {}, l[(seed + a.player_id) % l.length]) : null); }
  close(): void { if (this.root.hidden) return; const had = this.root.contains(document.activeElement); show(this.root, false); show(this.again, true); if (had) this.again.focus(); this.onClose?.(); }
  /** The next match begins, or the room is left. */
  clear(): void { show(this.root, false); show(this.again, false); }
}
