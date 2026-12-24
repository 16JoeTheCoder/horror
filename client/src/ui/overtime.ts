// Six o'clock: out, or three minutes more for twice the money. Everybody sees who wants what.
import { SQUAD_COLORS } from '../../../shared/characters';
import { OVERTIME_SEC } from '../../../shared/pacing';
import { mmss, strips } from '../cctv/strips';
import type { Make } from '../horror/events/types';
import { cls, h, show, text } from './dom';
import { card } from './excuse_modal';
import { settings } from './Settings';

export const make: Make = stage => {
  const left = h('b', { 'aria-hidden': 'true' }), keys = [h('kbd', {}, '1'), h('kbd', {}, '2')], dots = [h('span', { class: 'dots' }), h('span', { class: 'dots' })], wait = h('span', { class: 'dots open' }), drawn = ['', '', ''];
  const button = (i: 0 | 1, say: string, pay: string) => h('button', { type: 'button', tabindex: -1, 'data-qa': i ? 'vote-stay' : 'vote-leave', onclick: () => vote(i === 1) }, keys[i], h('b', {}, say), h('span', {}, pay), dots[i]);
  const both = [button(0, 'Leave now', 'pay x1'), button(1, `Overtime ${mmss(OVERTIME_SEC)}`, 'pay x2')];
  const el = h('div', { class: 'strip vote', role: 'group', 'aria-label': 'Leave or stay', hidden: true, 'data-qa': 'overtime' }, h('div', { class: 'ask' }, h('span', { role: 'status' }, 'SIX O\'CLOCK. STAY?'), left, wait), ...both); strips(stage.ui).append(el);
  const open = () => stage.mode === 'playing' && !!stage.shift && stage.shift.vote > 0;
  function vote(stay: boolean) { if (open()) stage.send({ type: 'Overtime', stay }); }
  const key = (c: string) => { if ((c !== 'Digit1' && c !== 'Digit2') || card.open || !open()) return false; vote(c === 'Digit2'); return true; };
  const was = stage.input.desk; stage.input.desk = c => key(c) || (was?.(c) ?? false); // before the weapons, see excuse_modal.ts
  /** A dot for everybody, in the colour of their name. */
  const fill = (e: HTMLElement, i: number, ids: readonly number[]) => {
    const k = ids.join(); if (k === drawn[i]) return; drawn[i] = k; const all = stage.snap?.players ?? [];
    e.replaceChildren(...ids.map(id => { const p = all.find(p => p.id === id), d = h('i', { title: p?.name ?? '' }); d.style.background = `#${SQUAD_COLORS[(p?.slot ?? 0) % SQUAD_COLORS.length].toString(16).padStart(6, '0')}`; return d; })); e.setAttribute('aria-label', ids.map(id => all.find(p => p.id === id)?.name ?? '').join(', '));
  };
  return {
    key,
    clear() { show(el, false); },
    update() {
      const on = open(); if (on && el.hidden) keys.forEach((k, i) => text(k, settings.keyName(`Digit${i + 1}`))); show(el, on); if (!on) return; const s = stage.shift!; text(left, String(Math.ceil(s.vote)));
      fill(dots[0], 0, s.leave); fill(dots[1], 1, s.stay); fill(wait, 2, (stage.snap?.players ?? []).filter(p => p.connected && !s.leave.includes(p.id) && !s.stay.includes(p.id)).map(p => p.id));
      both.forEach((b, i) => { const mine = (i ? s.stay : s.leave).includes(stage.id); cls(b, 'mine', mine); if (b.getAttribute('aria-pressed') !== String(mine)) b.setAttribute('aria-pressed', String(mine)); });
    },
  };
};
