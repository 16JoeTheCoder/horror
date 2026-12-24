// What the night has cost the company, off the till. It comes with the end of the match and lies there in the lobby until somebody throws it away.
import { BILL } from '../../../shared/pacing';
import type { VoiceBadge } from '../../../shared/protocol';
import type { Make } from '../horror/events/types';
import { h, show } from './dom';

const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const VOICE: Record<Exclude<VoiceBadge, 'none'>, string> = { helium: 'helium', tape_slow: 'slow tape' };

export const make: Make = stage => {
  const lines = h('table'), total = h('b'), note = h('p'), close = h('button', { type: 'button', 'data-qa': 'bill-close', onclick: () => show(el, false) }, 'Throw it away');
  const el = h('section', { class: 'bill', 'aria-labelledby': 'bill-title', hidden: true, 'data-qa': 'bill' }, h('h2', { id: 'bill-title' }, 'Company invoice'), h('p', {}, 'One night, damages'), lines, h('div', { class: 'sum' }, h('span', {}, 'Total'), total), h('p', {}, 'Will be taken from your pay'), note, close); stage.ui.append(el);
  addEventListener('keydown', e => { if (e.code === 'Escape' && !el.hidden && stage.mode === 'lobby' && !document.querySelector('dialog[open]')) show(el, false); });
  return {
    // The lobby follows the match within the same second and clears everything: only a new match, or the title screen, takes the paper away.
    clear() { if (stage.mode !== 'lobby') show(el, false); },
    end(m) {
      const items = m.bill.filter(b => b.count > 0); lines.replaceChildren(h('tbody', {}, ...(items.length ? items.map(b => h('tr', {}, h('th', { scope: 'row' }, BILL[b.key]), h('td', {}, `${b.count} x ${money(b.each)}`), h('td', {}, money(b.count * b.each)))) : [h('tr', {}, h('th', { scope: 'row' }, 'Nothing broken, nobody hurt'), h('td', {}, money(0)))])));
      total.textContent = money(items.reduce((s, b) => s + b.count * b.each, 0));
      const loud = m.badge !== 0 && m.voice !== 'none' ? m.voice : null; note.textContent = loud ? `${stage.name(m.badge)} died most. Voice next match: ${VOICE[loud]}.` : ''; show(note, !!loud); el.scrollTop = 0; show(el, true);
    },
  };
};
