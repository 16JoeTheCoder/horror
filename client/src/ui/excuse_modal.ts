// You have shot a friend. Ten seconds to say why, with 1, 2 or 3, while everything goes on; then everybody reads it.
import { EXCUSES, EXCUSE_SEC } from '../../../shared/pacing';
import { strips } from '../cctv/strips';
import type { Make } from '../horror/events/types';
import { h, show, text } from './dom';
import { settings } from './Settings';

/** Seconds the statement stands. */
const STANDS = 6;
/** The card is open: the keys 1 to 3 are its own, and the vote (overtime.ts) waits. */
export const card = { open: false };
export const make: Make = stage => {
  const title = h('span'), left = h('b', { 'aria-hidden': 'true' }), keys = [1, 2, 3].map(n => h('kbd', {}, String(n))), says = keys.map(() => h('span'));
  // Not in the order of Tab: a focused button would take Space and Enter away from the game.
  const picks = keys.map((k, i) => h('button', { type: 'button', tabindex: -1, 'data-qa': `excuse-${i}`, onclick: () => pick(i) }, k, says[i]));
  const el = h('div', { class: 'excuse overdesk', role: 'group', 'aria-label': 'Your excuse', hidden: true, 'data-qa': 'excuse' }, h('div', { class: 'why', role: 'alert' }, title, left), h('div', { class: 'three' }, ...picks)); stage.ui.append(el);
  const who = h('b'), what = h('span'), banner = h('div', { class: 'strip statement', role: 'status', hidden: true, 'data-qa': 'excuse-banner' }, who, what); strips(stage.ui).append(banner);
  let t = 0, stands = 0;
  const shut = () => { t = 0; card.open = false; show(el, false); };
  function pick(i: number) { if (!card.open) return; stage.send({ type: 'Excuse', pick: i }); shut(); }
  const key = (c: string) => { const i = ['Digit1', 'Digit2', 'Digit3'].indexOf(c); if (i < 0 || !card.open) return false; pick(i); return true; };
  // Asked before the weapons are, or every excuse would also change the gun. `key` below is for the full-screen desk, which passes the three on.
  const was = stage.input.desk; stage.input.desk = c => key(c) || (was?.(c) ?? false);
  return {
    key,
    clear() { shut(); stands = 0; show(banner, false); },
    event(e) {
      if (stage.mode !== 'playing') return;
      if (e.kind === 'excuse_prompt' && e.killer === stage.id) { t = EXCUSE_SEC; card.open = true; text(title, `You killed ${stage.name(e.victim)}. Why?`); e.choices.forEach((n, i) => { text(says[i], EXCUSES[n] ?? ''); text(keys[i], settings.keyName(`Digit${i + 1}`)); }); show(el, true); }
      if (e.kind === 'excuse') { if (e.killer === stage.id) shut(); const s = EXCUSES[e.excuse]; if (!s) return; text(who, `${stage.name(e.killer)} reports:`); text(what, `"${s}"`); show(banner, true); stands = STANDS; }
    },
    update(dt) { if (t > 0) { t -= dt; if (t <= 0) shut(); else text(left, String(Math.ceil(t))); } if (stands > 0 && (stands -= dt) <= 0) show(banner, false); },
  };
};
