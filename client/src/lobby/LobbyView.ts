// Title card and campfire lobby UI, over the live 3D scene.
import * as THREE from 'three';
import { CHARACTERS, SQUAD_ORDER } from '../../../shared/characters';
import type { Mode, Snapshot } from '../../../shared/protocol';
import design from '../../../shared/game_design.json';
import type { MicState } from '../audio/VoiceChat';
import { cls, h, show, text } from '../ui/dom';
import { settings } from '../ui/Settings';
import { bestNight } from '../ui/Survival';
import { Squad, type SquadActions } from './Squad';

export interface LobbyActions { create(name: string): void; join(name: string, code: string): void; mic(): void; mute(): void; pick(id: number): void; ready(): void; start(): void; gesture(): void; /** Host only: what the next match will be. */ setMode?(m: Mode): void; /** "No microphone": says so to everybody, and lets you get ready without one. */ noMic?(on: boolean): void; /** Volumes of the others, and the host's Kick and Block. */ squad?: SquadActions }
const MIC_TEXT: Record<MicState, string> = { off: 'Check your mic before you join.', on: 'Say something. The bar should move.', muted: 'Muted.', denied: 'Mic blocked. You can still hear everyone.', missing: 'No mic found. You can still hear everyone.' };

/** What stands beside the buttons. Camp Endless writes its own. */
const ABOUT: Record<Exclude<Mode, 'survival'>, readonly [name: string, say: string]> = { story1: ['Pinefall', 'Chapter one. Go where the notes send you.'], story2: ['Blackwater', 'Chapter two. Somebody left the turbines running.'],
  watch: ['Night Watch', 'St. Jude. One of you at the cameras, the others in the dark. Hold out from midnight to six.'], lockdown: ['Lockdown', 'St. Jude. Three repairs open the main gate. Then run.'], zombies_redline: ['Redline Zombies', 'Sector-9, 1 to 6 players. No morning comes. Hold an outpost, move on before they dig you out, and see to every bite within the minute.'] };

export class LobbyView {
  readonly root = h('div');
  /** Free corner of the lobby for what others put there: modifiers, the own record. Only there while the lobby is. */
  readonly extra: HTMLElement = h('div', { class: 'extra' });
  private name = h('input', { type: 'text', maxlength: 16, autocomplete: 'nickname', placeholder: 'Your name', required: true, 'data-qa': 'name' });
  private code = h('input', { type: 'text', class: 'code', maxlength: 5, autocomplete: 'off', placeholder: 'ABCDE', spellcheck: 'false', 'data-qa': 'code' });
  private err = h('div', { class: 'err', role: 'alert' });
  private micText = h('span', {}, MIC_TEXT.off); private micBar = h('i');
  private createBtn = h('button', { class: 'main', type: 'button', 'data-qa': 'create' }, 'Create room');
  private joinBtn = h('button', { type: 'submit', 'data-qa': 'join' }, 'Join room');
  private card: HTMLElement; private bar: HTMLElement; private codeBox = h('div', { class: 'roomcode' }); private codeText = h('b', { 'data-qa': 'roomcode' });
  private squad = new Squad(); private inLobby = false;
  private picks: { el: HTMLButtonElement; who: HTMLElement }[] = [];
  private readyBtn = h('button', { type: 'button', 'data-qa': 'ready' }, 'Ready');
  private copyBtn = h('button', { type: 'button' }, 'Copy room code');
  private muteBtn = h('button', { type: 'button' }, 'Turn on mic');
  private silentBtn = h('button', { type: 'button', 'data-qa': 'nomic', 'aria-pressed': 'false' }, 'No microphone'); private gate = h('div', { class: 'gate', role: 'status', 'data-qa': 'gate', hidden: true }); private open = true; private silent = false;
  private startBtn = h('button', { class: 'main', type: 'button', 'data-qa': 'start' }, 'Start match');
  private modes: { mode: Mode; el: HTMLButtonElement }[] = [{ mode: 'story1', el: h('button', { type: 'button', 'data-qa': 'mode-story' }, 'Pinefall') }, { mode: 'story2', el: h('button', { type: 'button', 'data-qa': 'mode-story2' }, 'Blackwater') }, { mode: 'survival', el: h('button', { type: 'button', 'data-qa': 'mode-endless' }, 'Camp Endless') }, { mode: 'watch', el: h('button', { type: 'button', 'data-qa': 'mode-watch' }, 'Night Watch') }, { mode: 'lockdown', el: h('button', { type: 'button', 'data-qa': 'mode-lockdown' }, 'Lockdown') }, { mode: 'zombies_redline', el: h('button', { type: 'button', 'data-qa': 'mode-redline' }, 'Redline Zombies') }];
  private modeRow = h('div', { class: 'seg', role: 'group', 'aria-label': 'What to play' }, ...this.modes.map(m => m.el)); private modeText = h('span');
  private wait = h('span', { class: 'perk' }); private busy = false; private room = '';
  private t = 0; private look = new THREE.Vector3(0, 1, 0);

  private gear = () => h('button', { type: 'button', 'data-qa': 'settings-open', onclick: () => settings.open() }, 'Settings');

  constructor(act: LobbyActions) {
    this.squad.act = act.squad ?? null;
    this.name.value = localStorage.getItem('horror.name') ?? ''; this.code.value = /^#[A-Za-z]{5}$/.test(location.hash) ? location.hash.slice(1).toUpperCase() : '';
    const go = (code?: string) => {
      act.gesture(); const n = this.name.value.trim(); if (!n) { this.error('Enter a display name.'); this.name.focus(); return; }
      if (code !== undefined && !/^[A-Za-z]{5}$/.test(code)) { this.error('Room codes are five letters.'); this.code.focus(); return; }
      localStorage.setItem('horror.name', n); this.error(''); this.setBusy(true); if (code === undefined) act.create(n); else act.join(n, code.toUpperCase());
    };
    this.createBtn.onclick = () => go();
    const form = h('form', { class: 'row', onsubmit: (e: Event) => { e.preventDefault(); go(this.code.value.trim()); } }, h('label', {}, 'Room code', this.code), this.joinBtn);
    this.card = h('div', { class: 'card' }, h('h1', {}, 'horror'), h('p', {}, 'Six idiots, one campfire. Something in the trees can hear you.'),
      h('label', {}, 'Display name', this.name), this.createBtn, form,
      h('div', { class: 'micline' }, h('button', { type: 'button', onclick: () => act.mic() }, 'Mic check'), h('div', { class: 'track' }, this.micBar), this.gear()), h('p', {}, this.micText), this.err);
    const pick = h('div', { class: 'pick', role: 'group', 'aria-label': 'Character' });
    SQUAD_ORDER.forEach((s, i) => { const who = h('span'), el = h('button', { type: 'button', 'data-qa': `char${i}`, onclick: () => act.pick(i) }, CHARACTERS[s].displayName, who); this.picks.push({ el, who }); pick.append(el); });
    this.readyBtn.onclick = () => { act.gesture(); this.nag(); act.ready(); }; this.silentBtn.onclick = () => { act.gesture(); act.noMic?.(!this.silent); }; this.muteBtn.onclick = () => act.mute(); this.startBtn.onclick = () => { act.gesture(); this.nag(); act.start(); };
    this.copyBtn.onclick = async () => { try { await navigator.clipboard.writeText(this.room); text(this.copyBtn, 'Copied'); } catch { text(this.copyBtn, this.room); } setTimeout(() => text(this.copyBtn, 'Copy room code'), 1500); };
    for (const m of this.modes) m.el.onclick = () => act.setMode?.(m.mode);
    this.codeBox.append('Room code', this.codeText);
    this.bar = h('div', { class: 'bar' }, h('div', { class: 'tonight' }, this.modeRow, this.modeText), this.wait, this.gate, pick, h('div', { class: 'actions' }, this.readyBtn, this.copyBtn, this.muteBtn, this.silentBtn, this.gear(), this.startBtn));
    this.root.append(this.card, this.codeBox, this.squad.root, this.extra, this.bar); this.mode('menu');
  }

  mode(m: 'menu' | 'lobby' | 'none') { show(this.card, m === 'menu'); show(this.bar, m === 'lobby'); show(this.codeBox, m === 'lobby'); this.inLobby = m === 'lobby'; show(this.squad.root, false); show(this.extra, m === 'lobby'); show(this.root, m !== 'none'); if (m !== 'menu') this.setBusy(false); }
  error(msg: string) { text(this.err, msg); this.setBusy(false); }
  private setBusy(b: boolean) { this.busy = b; this.createBtn.disabled = this.joinBtn.disabled = b; }
  setRoom(code: string) { this.room = code; text(this.codeText, code); history.replaceState(null, '', `${location.pathname}${location.search}#${code}`); }
  setMic(s: MicState) { text(this.micText, MIC_TEXT[s]); text(this.muteBtn, s === 'on' ? 'Mute mic' : s === 'muted' ? 'Unmute mic' : 'Turn on mic'); }

  /** The server refuses in silence. This does not. */
  private nag() { if (this.open) return; this.gate.classList.remove('nope'); void this.gate.offsetWidth; this.gate.classList.add('nope'); }

  update(s: Snapshot, me: number) {
    const mine = s.players.find(p => p.id === me); if (!mine) return;
    this.picks.forEach((p, i) => {
      const owner = s.players.find(q => q.char_id === i); cls(p.el, 'mine', owner?.id === me); if (p.el.disabled !== (!!owner && owner.id !== me)) p.el.disabled = !!owner && owner.id !== me;
      p.el.setAttribute('aria-pressed', String(owner?.id === me)); cls(p.el, 'silent', !!owner?.no_mic); text(p.who, owner ? `${owner.id === me ? 'You' : owner.name}${owner.no_mic ? ', no mic' : ''}` : CHARACTERS[SQUAD_ORDER[i]].role);
    });
    show(this.squad.root, this.inLobby && s.players.some(p => p.connected && p.id !== me)); this.squad.update(s.players, me, s.host_id === me);
    text(this.readyBtn, mine.ready ? 'Ready!' : 'Ready'); cls(this.readyBtn, 'on', mine.ready);
    this.silent = mine.no_mic; this.open = mine.mic || mine.no_mic || mine.ready; cls(this.silentBtn, 'on', mine.no_mic); this.silentBtn.setAttribute('aria-pressed', String(mine.no_mic)); show(this.gate, !this.open); if (!this.open) text(this.gate, 'To get ready, turn on your mic, or press No microphone.');
    const host = s.host_id === me, on = s.players.filter(p => p.connected), ready = on.filter(p => p.ready).length; show(this.startBtn, host);
    const night = bestNight(); show(this.modeRow, host); for (const m of this.modes) { const on = m.mode === s.mode; cls(m.el, 'mine', on); m.el.setAttribute('aria-pressed', String(on)); }
    text(this.modeText, s.mode === 'survival' ? `${host ? '' : 'Camp Endless. '}Build by day, hold the fire for ${design.survival.max_nights} nights.${night ? ` You have made it to night ${night}.` : ''}` : `${host ? '' : `${ABOUT[s.mode][0]}. `}${ABOUT[s.mode][1]}`);
    const perk = CHARACTERS[SQUAD_ORDER[mine.char_id]].perkText, hostName = s.players.find(p => p.id === s.host_id)?.name ?? 'the host';
    text(this.wait, `${perk}. ${ready} of ${on.length} ready.${host ? '' : ` ${hostName} starts the match.`}`);
  }

  /** Slow drift on the title screen, a steady frame of all five slots in the lobby. */
  camera(cam: THREE.PerspectiveCamera, dt: number, level: number, lobby: boolean) {
    this.t += dt; this.micBar.style.setProperty('--p', String(level / 255));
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
