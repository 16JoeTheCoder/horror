// Alone: the order of the switches goes along in a pocket for as long as the server lets it, and one needle does what a friend would do.
import { strips } from '../cctv/strips';
import type { Make } from '../horror/events/types';
import { h, show, text } from './dom';
import { LEVERS } from './Prompt';

export const make: Make = stage => {
  const code = h('b'), el = h('div', { class: 'strip pager', role: 'status', hidden: true, 'data-qa': 'pager' }, h('span', {}, 'PAGER'), code); strips(stage.ui).append(el);
  const left = h('b'), pip = h('div', { class: 'needle', hidden: true, 'data-qa': 'injector' }, h('span', {}, 'AUTO-INJECTOR'), left); stage.ui.append(pip);
  return {
    clear() { show(el, false); show(pip, false); },
    update() {
      const me = stage.me, p = stage.shift?.pager ?? null, alone = stage.scaling?.players === 1; show(el, !!p && !!me && !me.dead); if (p) text(code, p.map(n => LEVERS[n] ?? '?').join(', ').toUpperCase());
      show(pip, alone && !!me && !me.dead && me.injector > 0); if (me) text(left, String(me.injector)); // what to press while down is said by Hud.ts, in the middle
      if (!pip.hidden) { // every squad name has its own line above the auto-injector, never through it
        const sq = stage.ui.querySelector<HTMLElement>('.hud .squad'); if (sq) { const top = `${Math.max(48, Math.round(sq.getBoundingClientRect().bottom + 8))}px`; if (pip.style.top !== top) pip.style.top = top; }
      }
    },
  };
};
