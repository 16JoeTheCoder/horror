// Title card and campfire lobby UI, over the live 3D scene.
import * as THREE from 'three';
import { CHARACTERS, SQUAD_ORDER } from '../../../shared/characters';
import type { Mode, Snapshot } from '../../../shared/protocol';
import type { MicState } from '../audio/VoiceChat';
import { cls, h, show, text } from '../ui/dom';
import { settings } from '../ui/Settings';
import { Squad, type SquadActions } from './Squad';

export interface LobbyActions { create(name: string): void; join(name: string, code: string): void; mic(): void; mute(): void; pick(id: number): void; start(): void; gesture(): void; /** What the next match will be. Anybody may say so. */ setMode?(m: Mode): void; /** CS19: companions for the next match, 0 to 2, for anybody to set. */ bots(n: number): void; /** Volumes of the others, and the host's Kick and Block. */ squad?: SquadActions }

/** What a mode is, for whoever rests the mouse on it. */
const ABOUT: Record<Mode, string> = { story1: 'Escape Oakhaven. Follow the amber arrow', story2: 'Cross the dam and escape through the blast door', survival: 'Build by day, survive the night', watch: 'One watches the cameras, the others walk', lockdown: 'Three repairs, then run', zombies_redline: 'Zombies, no end' };

export class LobbyView {
  readonly root = h('div');
  /** Free corner of the lobby for what others put there: modifiers, the own record. Only there while the lobby is. */
  readonly extra: HTMLElement = h('div', { class: 'extra' });
  private name = h('input', { type: 'text', maxlength: 16, autocomplete: 'nickname', placeholder: 'Name', 'aria-label': 'Name', 'data-qa': 'name' });
  private code = h('input', { type: 'text', class: 'code', maxlength: 5, autocomplete: 'off', placeholder: 'CODE', 'aria-label': 'Room code', spellcheck: 'false', 'data-qa': 'code' });
  private err = h('div', { class: 'err', role: 'alert' });
  private createBtn = h('button', { class: 'main', type: 'button', 'data-qa': 'create' }, 'Play');
  private joinBtn = h('button', { type: 'submit', 'data-qa': 'join' }, 'Join');
  private card: HTMLElement; private bar: HTMLElement; private codeText = h('b', { 'data-qa': 'roomcode' }); private copied = h('span'); /** The code. A click copies it. */ private codeBox = h('button', { type: 'button', class: 'roomcode', 'aria-label': 'Copy room code' }, this.codeText, this.copied);
  private squad = new Squad(); private inLobby = false;
  private picks: { el: HTMLButtonElement; who: HTMLElement }[] = [];
  private muteBtn = h('button', { type: 'button', 'data-qa': 'mic', 'aria-pressed': 'false' }, 'Mic off');
  private startBtn = h('button', { class: 'main', type: 'button', 'data-qa': 'start' }, 'Start');
  private modes: { mode: Mode; el: HTMLButtonElement }[] = [{ mode: 'story1', el: h('button', { type: 'button', 'data-qa': 'mode-story' }, 'Pinefall') }, { mode: 'story2', el: h('button', { type: 'button', 'data-qa': 'mode-story2' }, 'Blackwater') }, { mode: 'survival', el: h('button', { type: 'button', 'data-qa': 'mode-endless' }, 'Camp Endless') }, { mode: 'watch', el: h('button', { type: 'button', 'data-qa': 'mode-watch' }, 'Night Watch') }, { mode: 'lockdown', el: h('button', { type: 'button', 'data-qa': 'mode-lockdown' }, 'Lockdown') }, { mode: 'zombies_redline', el: h('button', { type: 'button', 'data-qa': 'mode-redline' }, 'Zombies') }];
  private modeRow = h('div', { class: 'seg', role: 'group', 'aria-label': 'What to play' }, ...this.modes.map(m => m.el));
  /** Company 0 1 2: how many companions come along. Greyed in Sector-9. */
  private company = [0, 1, 2].map(n => ({ n, el: h('button', { type: 'button', 'data-qa': `company-${n}`, 'aria-pressed': 'false', onclick: () => this.setBots(n) }, String(n)) }));
  private companyBox = h('div', { class: 'company', role: 'group', 'aria-label': 'Company' }, h('span', { class: 'tag' }, 'Company'), h('div', { class: 'seg' }, ...this.company.map(c => c.el)));
  private bots: (n: number) => void; private botN = 0; private sector = false;
  private busy = false; private room = '';
  private t = 0; private look = new THREE.Vector3(0, 1, 0);

  private gear = () => h('button', { type: 'button', 'data-qa': 'settings-open', onclick: () => settings.open() }, 'Settings');

  constructor(act: LobbyActions) {
    this.bots = act.bots; this.squad.act = act.squad ?? null;
    this.name.value = localStorage.getItem('horror.name') ?? ''; this.code.value = /^#[A-Za-z]{5}$/.test(location.hash) ? location.hash.slice(1).toUpperCase() : '';
    const go = (code?: string) => {
      act.gesture(); const n = this.name.value.trim() || 'Somebody';
      if (code !== undefined && !/^[A-Za-z]{5}$/.test(code)) { this.error('Five letters'); this.code.focus(); return; }
      localStorage.setItem('horror.name', n); this.error(''); this.setBusy(true); if (code === undefined) act.create(n); else act.join(n, code.toUpperCase());
    };
    this.createBtn.onclick = () => go();
    const form = h('form', { class: 'row', onsubmit: (e: Event) => { e.preventDefault(); go(this.code.value.trim()); } }, this.code, this.joinBtn);
    this.card = h('div', { class: 'card' }, h('h1', {}, 'horror'), this.name, this.createBtn, form, this.gear(), this.err);
    const pick = h('div', { class: 'pick', role: 'group', 'aria-label': 'Character' });
    SQUAD_ORDER.forEach((s, i) => { const who = h('span'), el = h('button', { type: 'button', 'data-qa': `char${i}`, onclick: () => act.pick(i) }, CHARACTERS[s].displayName, who); el.title = CHARACTERS[s].perkText; this.picks.push({ el, who }); pick.append(el); });
    this.muteBtn.onclick = () => act.mute(); this.startBtn.onclick = () => { act.gesture(); act.start(); };
    this.codeBox.onclick = async () => { try { await navigator.clipboard.writeText(this.room); text(this.copied, 'Copied'); } catch { return; } setTimeout(() => text(this.copied, ''), 1200); };
    for (const m of this.modes) { m.el.onclick = () => act.setMode?.(m.mode); m.el.title = ABOUT[m.mode]; }
    this.bar = h('div', { class: 'bar' }, h('div', { class: 'tonight' }, this.modeRow, this.companyBox), pick, h('div', { class: 'actions' }, this.muteBtn, this.gear(), this.startBtn));
    this.root.append(this.card, this.codeBox, this.squad.root, this.extra, this.bar); this.mode('menu');
  }

  mode(m: 'menu' | 'lobby' | 'none') { show(this.card, m === 'menu'); show(this.bar, m === 'lobby'); show(this.codeBox, m === 'lobby'); this.inLobby = m === 'lobby'; show(this.squad.root, false); show(this.extra, m === 'lobby'); show(this.root, m !== 'none'); if (m !== 'menu') this.setBusy(false); }
  error(msg: string) { text(this.err, msg); this.setBusy(false); }
  private setBots(n: number) { if (this.sector) return; this.bots(n); }
  private setBusy(b: boolean) { this.busy = b; this.createBtn.disabled = this.joinBtn.disabled = b; }
  setRoom(code: string) { this.room = code; text(this.codeText, code); history.replaceState(null, '', `${location.pathname}${location.search}#${code}`); }
  setMic(s: MicState) { text(this.muteBtn, s === 'on' ? 'Mic on' : s === 'denied' ? 'Mic blocked' : s === 'missing' ? 'No mic' : 'Mic off'); cls(this.muteBtn, 'on', s === 'on'); this.muteBtn.setAttribute('aria-pressed', String(s === 'on')); }

  update(s: Snapshot, me: number) {
    const mine = s.players.find(p => p.id === me); if (!mine) return;
    this.picks.forEach((p, i) => {
      const owner = s.players.find(q => q.char_id === i); cls(p.el, 'mine', owner?.id === me); if (p.el.disabled !== (!!owner && owner.id !== me)) p.el.disabled = !!owner && owner.id !== me;
      p.el.setAttribute('aria-pressed', String(owner?.id === me)); text(p.who, owner && owner.id !== me ? owner.name : '');
    });
    show(this.squad.root, this.inLobby && s.players.some(p => p.connected && p.id !== me)); this.squad.update(s.players, me, s.host_id === me);
    for (const m of this.modes) { const on = m.mode === s.mode; cls(m.el, 'mine', on); m.el.setAttribute('aria-pressed', String(on)); }
    this.sector = s.mode === 'zombies_redline'; this.botN = s.players.filter(p => p.bot).length;
    for (const c of this.company) { const on = !this.sector && c.n === this.botN; cls(c.el, 'mine', on); c.el.setAttribute('aria-pressed', String(on)); c.el.disabled = this.sector; c.el.setAttribute('aria-disabled', String(this.sector)); }
    cls(this.companyBox, 'off', this.sector);
  }

  /** Slow drift on the title screen, a steady frame of all five slots in the lobby. */
  camera(cam: THREE.PerspectiveCamera, dt: number, level: number, lobby: boolean) {
    this.t += dt; this.muteBtn.style.setProperty('--p', String(level / 255));
    const wide = cam.aspect > 1.1, a = Math.sin(this.t * 0.12) * 0.16, fov = lobby ? 40 : 44;
    // Keep about 7.5 m of semicircle inside any aspect ratio.
    const dist = Math.max(7.2, 4.3 / (Math.tan(fov * Math.PI / 360) * cam.aspect)), shift = !lobby && wide ? -1.5 : 0;
    const want = new THREE.Vector3(Math.sin(a) * dist + shift, 2.35 + Math.sin(this.t * 0.2) * 0.08, Math.cos(a) * dist - 0.6), look = new THREE.Vector3(shift, lobby ? 0.72 : 0.95, -1.2);
    const k = this.t < 0.1 ? 1 : 1 - Math.exp(-2.6 * dt); cam.position.lerp(want, k); this.look.lerp(look, k);
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov += (fov - cam.fov) * k; cam.updateProjectionMatrix(); }
    cam.lookAt(this.look); cam.updateMatrixWorld(true);
  }
  get isBusy() { return this.busy; }
}
