// Breath for running: a hair of a line at the foot of the picture, and nothing at all while there is plenty.
import { PANT_BELOW, STAMINA_MAX } from '../../../shared/protocol';
import type { Make } from '../horror/events/types';
import { cls, h, show } from './dom';

export const make: Make = stage => {
  const bar = h('i'), el = h('div', { class: 'breath', hidden: true, 'aria-hidden': 'true', 'data-qa': 'stamina' }, bar); stage.ui.append(el);
  return {
    clear() { show(el, false); },
    update() {
      const me = stage.me, on = !!me && !me.dead && !me.downed && me.tired > 0.5; show(el, on); if (!on) return;
      bar.style.setProperty('--p', (1 - me!.tired / STAMINA_MAX).toFixed(3)); cls(el, 'low', STAMINA_MAX - me!.tired < PANT_BELOW); cls(el, 'calm', stage.gentle);
    },
  };
};
