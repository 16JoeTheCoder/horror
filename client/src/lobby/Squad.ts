// Everybody else in the room, one row each: how loud they are for you, and for the host the way out. In the lobby and in the settings panel.
import type { PlayerSnap } from '../../../shared/protocol';
import { SQUAD_COLORS } from '../../../shared/characters';
import { cls, h, show, text } from '../ui/dom';

export interface SquadActions { /** 0..2 */ volume(id: number): number; setVolume(id: number, k: number): void; /** What arrives from them and what the leveller makes of it, dB. */ level?(id: number): { in: number; trim: number } | null; /** Host only. block = they cannot come back to this room. */ mod(id: number, block: boolean): void }
/** Seconds in which the second click counts. */
const SURE_MS = 3000;
interface Row { el: HTMLElement; dot: HTMLElement; name: HTMLElement; st: HTMLElement; vol: HTMLInputElement; num: HTMLElement; kick: HTMLButtonElement; block: HTMLButtonElement }

export class Squad {
  act: SquadActions | null = null; private rows = new Map<number, Row>(); private none = h('p', {}, 'Nobody else is here yet.');
  readonly root = h('div', { class: 'crew', role: 'group', 'aria-label': 'Players', 'data-qa': 'crew' }, this.none);
  /** Every frame it can be seen. */
  update(players: readonly PlayerSnap[], me: number, host: boolean): void {
    let n = 0; for (const p of players) {
      if (p.id === me || !p.connected) continue; n++; let r = this.rows.get(p.id); if (!r) { r = this.row(p.id); this.rows.set(p.id, r); this.root.append(r.el); }
      if (r.name.textContent !== p.name) { text(r.name, p.name); r.vol.setAttribute('aria-label', `Volume of ${p.name}`); r.kick.setAttribute('aria-label', `Kick ${p.name}`); r.block.setAttribute('aria-label', `Block ${p.name}`); }
      r.dot.style.background = `#${SQUAD_COLORS[p.slot % SQUAD_COLORS.length].toString(16).padStart(6, '0')}`; cls(r.dot, 'talks', p.voice > 12); cls(r.el, 'bot', p.bot); text(r.st, p.bot ? 'bot' : p.no_mic ? 'no mic' : p.dead ? 'dead' : ''); show(r.kick, host && !p.bot); show(r.block, host && !p.bot); show(r.vol, !p.bot); show(r.num, !p.bot);
      const v = Math.round((this.act?.volume(p.id) ?? 1) * 100); if (document.activeElement !== r.vol && r.vol.value !== String(v)) r.vol.value = String(v); text(r.num, `${v}%`);
      const l = this.act?.level?.(p.id); r.el.title = l && l.in > -99 ? `Microphone ${Math.round(l.in)} dB, levelled by ${l.trim < 0 ? '' : '+'}${Math.round(l.trim)} dB` : '';
    }
    show(this.none, n === 0); for (const [id, r] of this.rows) if (!players.some(p => p.id === id && p.connected)) { r.el.remove(); this.rows.delete(id); }
  }
  private row(id: number): Row {
    const dot = h('i', { class: 'dot' }), name = h('b'), st = h('span'), num = h('output'), vol = h('input', { type: 'range', min: 0, max: 200, step: 5, value: 100, 'data-qa': `vol-${id}` }), sure = (word: string, block: boolean) => {
      let timer = 0; const b: HTMLButtonElement = h('button', { type: 'button', 'data-qa': `${word.toLowerCase()}-${id}`, onclick: () => {
        clearTimeout(timer); const again = b.classList.contains('sure'), who = this.rows.get(id)?.name.textContent ?? ''; cls(b, 'sure', !again); text(b, again ? word : 'Sure?'); b.setAttribute('aria-label', again ? `${word} ${who}` : `Really ${word.toLowerCase()} ${who}? Press again.`); if (again) this.act?.mod(id, block);
        else timer = window.setTimeout(() => { cls(b, 'sure', false); text(b, word); b.setAttribute('aria-label', `${word} ${who}`); }, SURE_MS); } }, word); return b;
    }, kick = sure('Kick', false), block = sure('Block', true);
    vol.oninput = () => { this.act?.setVolume(id, Number(vol.value) / 100); text(num, `${vol.value}%`); };
    return { el: h('div', {}, dot, name, st, vol, num, kick, block), dot, name, st, vol, num, kick, block };
  }
}
