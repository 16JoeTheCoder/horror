// The company speaks through the loudspeakers, always at the wrong moment. One cheerful blue line; the voice is audio's.
import { PA_LINES } from '../../../shared/pacing';
import { strips } from '../cctv/strips';
import type { Make } from '../horror/events/types';
import { h, show, text } from './dom';

/** Seconds a line stands. */
const STANDS = 6;
export const make: Make = stage => {
  const el = h('div', { class: 'strip pa', role: 'status', hidden: true, 'data-qa': 'corporate' }); strips(stage.ui).append(el); let t = 0;
  return {
    clear() { t = 0; show(el, false); },
    event(e) { if (e.kind !== 'corporate_pa' || stage.mode !== 'playing') return; const s = PA_LINES[e.line]; if (!s) return; text(el, s); show(el, true); t = STANDS; },
    update(dt) { if (t > 0 && (t -= dt) <= 0) show(el, false); },
  };
};
