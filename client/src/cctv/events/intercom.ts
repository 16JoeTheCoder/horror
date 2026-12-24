// A bed on the ward calls. At the desk one reads which, and who is nearest; the ward itself blinks on the M map (ui/SquadMap.ts).
import type { Make } from '../../horror/events/types';
import { h, show, text } from '../../ui/dom';
import { atDesk } from '../../ui/Watch';
import { strips, two } from '../strips';

export const make: Make = stage => {
  const say = h('b', { role: 'status' }), who = h('span'), el = h('div', { class: 'strip call', hidden: true, 'data-qa': 'intercom' }, h('i', { 'aria-hidden': 'true' }), say, who); strips(stage.ui).append(el);
  /** Whoever can still walk and has the shortest way. Nobody is sent from the desk while there is somebody else. */
  const nearest = (bed: number): string => {
    const at = stage.world?.interacts.find(t => t.key === `bed_${bed}`)?.p, all = stage.snap?.players; if (!at || !all) return ''; let name = '', best = Infinity, id = 0;
    for (const p of all) { if (!p.connected || p.dead || p.downed) continue; const d = Math.hypot(p.p[0] - at[0], p.p[2] - at[2]) + (atDesk(p) ? 1000 : 0); if (d < best) { best = d; name = p.name; id = p.id; } }
    return !id ? '' : id === stage.id ? 'You are nearest' : `Send ${name}`;
  };
  return {
    clear() { show(el, false); },
    update() {
      // Alone there is nobody at the desk to read it, so it is read everywhere.
      const s = stage.shift, me = stage.me, on = !!s && s.bed > 0 && !!me && !me.dead && (atDesk(me) || stage.scaling?.players === 1); show(el, on); if (!on) return;
      text(say, `BED ${two(s!.bed)} CALLING`); text(who, `${s!.bed_t > 0 ? `${Math.ceil(s!.bed_t)} s. ` : ''}${nearest(s!.bed)}`);
    },
  };
};
