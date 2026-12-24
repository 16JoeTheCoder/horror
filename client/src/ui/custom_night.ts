// The night in St. Jude to order: how long it lasts, and how much each of the six wants you. The host turns it, everybody reads it.
import { ARCHETYPE_IDS } from '../../../shared/monsters';
import { SHIFT_QUICK, SHIFT_STANDARD } from '../../../shared/pacing';
import type { ArchetypeId, NightSetup, Snapshot } from '../../../shared/protocol';
import { mmss } from '../cctv/strips';
import type { Make } from '../horror/events/types';
import { cls, h, show, text } from './dom';

const MOST = 20, NAMES: Record<ArchetypeId, string> = { confessor: 'Confessor', spindle: 'Spindle', seamstress: 'Seamstress', frame_skip: 'Frame-Skip', hollow: 'Hollow', warden: 'Warden' };
/** The three that creep. The other three come straight at you. */
const CREEP: readonly ArchetypeId[] = ['spindle', 'frame_skip', 'hollow'];
const PRESETS: readonly [string, string, (id: ArchetypeId) => number][] = [['classic', 'Classic 5', () => 5], ['all', 'All 20', () => MOST], ['stealth', 'Stealth only', id => CREEP.includes(id) ? 12 : 0]];
/** Seconds the host's own choice stands against an older answer of the server. */
const TRUST = 1.5;

export const make: Make = stage => {
  let now: NightSetup = { custom: false, levels: ARCHETYPE_IDS.map(() => 5), quick: false }, host = false, sent = -Infinity, drawn = '';
  const send = (n: Partial<NightSetup>) => { if (!host) return; now = { ...now, ...n }; sent = performance.now(); stage.send({ type: 'NightSetup', custom: now.custom, levels: [...now.levels], quick: now.quick }); draw(); };
  const set = (i: number, v: number) => { const l = [...now.levels]; l[i] = Math.min(MOST, Math.max(0, Math.round(v) || 0)); send({ levels: l }); };
  const toggle = (qa: string, say: string, go: () => void) => h('button', { type: 'button', 'aria-pressed': 'false', 'data-qa': qa, onclick: go }, say);
  const long = [toggle('night-standard', mmss(SHIFT_STANDARD), () => send({ quick: false })), toggle('night-quick', mmss(SHIFT_QUICK), () => send({ quick: true }))], kind = [toggle('night-usual', 'Usual', () => send({ custom: false })), toggle('night-custom', 'Custom', () => send({ custom: true }))];
  const presets = PRESETS.map(([k, say, f]) => ({ el: toggle(`preset-${k}`, say, () => send({ custom: true, levels: ARCHETYPE_IDS.map(f) })), levels: ARCHETYPE_IDS.map(f).join() }));
  const cards = ARCHETYPE_IDS.map((id, i) => {
    const field = h('input', { type: 'text', inputmode: 'numeric', maxlength: 2, 'aria-label': `${NAMES[id]}, 0 to ${MOST}`, 'data-qa': `level-${id}` }), step = (d: number) => h('button', { type: 'button', 'aria-label': `${NAMES[id]} ${d > 0 ? 'up' : 'down'}`, onclick: () => set(i, now.levels[i] + d) }, d > 0 ? '+' : '-'), less = step(-1), more = step(1), read = h('output');
    field.addEventListener('change', () => { set(i, Number(field.value)); field.value = String(now.levels[i]); }); field.addEventListener('keydown', e => { const d = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0; if (d) { e.preventDefault(); set(i, now.levels[i] + d); field.value = String(now.levels[i]); } });
    return { el: h('div', { class: 'who' }, h('b', {}, NAMES[id]), h('div', {}, less, field, read, more)), field, less, more, read };
  });
  const say = h('p'), rowLong = h('div', { class: 'seg', role: 'group', 'aria-label': 'How long the night is' }, ...long), rowKind = h('div', { class: 'seg', role: 'group', 'aria-label': 'Who comes' }, ...kind), rowPre = h('div', { class: 'presets', role: 'group', 'aria-label': 'Presets' }, ...presets.map(p => p.el)), six = h('div', { class: 'six' }, ...cards.map(c => c.el));
  const el = h('section', { class: 'night', 'aria-label': 'The night', hidden: true, 'data-qa': 'custom-night' }, h('h2', {}, 'The night'), say, h('div', { class: 'two' }, rowLong, rowKind), rowPre, six); stage.lobby.append(el);
  function draw() {
    const key = `${host}|${now.custom}|${now.quick}|${now.levels.join()}`; if (key === drawn) return; drawn = key; const levels = now.levels.join(), press = (b: HTMLElement, on: boolean) => { b.setAttribute('aria-pressed', String(on)); cls(b, 'mine', on); };
    press(long[0], !now.quick); press(long[1], now.quick); press(kind[0], !now.custom); press(kind[1], now.custom); for (const p of presets) press(p.el, now.custom && p.levels === levels);
    text(say, `${mmss(now.quick ? SHIFT_QUICK : SHIFT_STANDARD)} from midnight to six. ${now.custom ? '0 stays away, 20 never lets go.' : 'They come as they like.'}`); show(rowLong.parentElement!, host); show(rowPre, host && now.custom); show(six, now.custom); cls(el, 'fixed', !host);
    cards.forEach((c, i) => { const v = now.levels[i] ?? 0; if (document.activeElement !== c.field) c.field.value = String(v); text(c.read, String(v)); for (const e of [c.field, c.less, c.more]) show(e, host); show(c.read, !host); c.less.disabled = v <= 0; c.more.disabled = v >= MOST; cls(c.el, 'none', v === 0); });
  }
  return {
    snapshot(s: Snapshot) {
      if (stage.mode !== 'lobby') return; show(el, s.mode === 'watch' || s.mode === 'lockdown'); host = s.host_id === stage.id; const got = stage.setup;
      if (got && (!host || performance.now() - sent > TRUST * 1000)) now = { custom: got.custom, quick: got.quick, levels: ARCHETYPE_IDS.map((_, i) => got.levels[i] ?? 5) }; draw();
    },
  };
};
