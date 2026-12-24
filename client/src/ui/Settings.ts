// Player settings, kept in this browser. One shared instance: the lobby and the pause overlay open the same panel.
import type { AoQuality } from '../fps/ContactShadows';
import { Squad } from '../lobby/Squad';
import { cls, h, show, text } from './dom';
import './lane2.css';

const KEY = 'horror.settings';
export type Quality = 'very_low' | 'low' | 'medium' | 'high';
/** What App.ts hands on for each. `ratio`: the highest pixel ratio it may use. */
export interface QualitySpec {
  ratio: number; shadows: boolean; msaa: 0 | 4;
  /** Glow from a few plain taps, without the mip chain. */
  fastBloom: boolean;
  /** One projection in place of three. */
  fastTriplanar: boolean;
  /** Factor on every distance at which things stop being drawn. */
  farScale: number;
  /** The shadows of the campfire: 0 = none, n = every nth frame. */
  fireShadowInterval: number;
}
export const QUALITY: Record<Quality, QualitySpec> = {
  very_low: { ratio: 0.65, shadows: false, msaa: 0, fastBloom: true, fastTriplanar: true, farScale: 0.72, fireShadowInterval: 0 },
  low: { ratio: 0.75, shadows: false, msaa: 0, fastBloom: true, fastTriplanar: false, farScale: 0.85, fireShadowInterval: 0 },
  medium: { ratio: 1.1, shadows: true, msaa: 4, fastBloom: false, fastTriplanar: false, farScale: 1, fireShadowInterval: 3 },
  high: { ratio: 1.75, shadows: true, msaa: 4, fastBloom: false, fastTriplanar: false, farScale: 1, fireShadowInterval: 3 },
};
const SIZES = [1, 1.25, 1.5] as const;

/** Every key the game speaks of, by the position it has when nobody has changed anything. */
const KEYS: readonly (readonly [code: string, what: string])[] = [
  ['KeyW', 'Forward'], ['KeyS', 'Back'], ['KeyA', 'Left'], ['KeyD', 'Right'], ['ShiftLeft', 'Sprint'], ['Space', 'Jump'], ['KeyC', 'Crouch'], ['KeyQ', 'Roll left'], ['KeyE', 'Roll right'], ['KeyF', 'Use, revive'], ['KeyG', 'Carry, put down'], ['KeyR', 'Reload, clear a jam'], ['KeyV', 'Check the magazine'], ['KeyT', 'Torch, wind it'],
  ['KeyB', 'Hold your breath, build'], ['KeyZ', 'Throw a flare'], ['KeyX', 'Throw a grenade'], ['Digit1', 'Rifle'], ['Digit2', 'Pistol'], ['Digit3', 'Pipe'], ['Digit4', 'Shotgun'], ['KeyM', 'Map'], ['Backslash', 'Mute'], ['Backquote', 'Push to talk'], ['KeyN', 'Walkie on or off'], ['KeyH', 'Horn, key list'], ['KeyP', 'Bodycam picture'],
];
/** Ctrl, Alt and the system keys belong to the browser, Escape to the mouse. */
const ALLOWED = /^(Key[A-Z]|Digit\d|Arrow(Up|Down|Left|Right)|Space|Shift(Left|Right)|Tab|CapsLock|Enter|Backspace|Backquote|Minus|Equal|Bracket(Left|Right)|Backslash|IntlBackslash|Semicolon|Quote|Comma|Period|Slash|Numpad\w+|Insert|Home|End|Page(Up|Down)|Delete)$/;
const NAMES: Record<string, string> = { ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', CapsLock: 'Caps Lock', PageUp: 'Page Up', PageDown: 'Page Down' };
const nameOf = (code: string) => NAMES[code] ?? code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num ');
const share = (v: unknown, or: number) => typeof v === 'number' && v >= 0 && v <= 1 ? v : or;
const between = (v: unknown, lo: number, hi: number, or: number) => typeof v === 'number' && v >= lo && v <= hi ? v : or;
/** Degrees from top to bottom: as it comes, and how far it goes either way. */
const FOV = 68, NARROW = 60, WIDE = 88;
/** Until CS16 the number was the width of a 4:3 picture, 91 for 75 degrees. Whoever never touched it gets the new lens, everybody else what they had, within the new limits. */
const OLD = 91, fromOld = (v: unknown) => { const w = between(v, 65, 100, OLD); return w === OLD ? FOV : Math.round(Math.min(WIDE, Math.max(NARROW, 2 * Math.atan(Math.tan(w * Math.PI / 360) * Math.tan(75 * Math.PI / 360) / Math.tan(OLD * Math.PI / 360)) * 180 / Math.PI))); };
const toggle = (qa: string) => h('input', { type: 'checkbox', role: 'switch', 'data-qa': qa }), slider = (qa: string) => h('input', { type: 'range', min: 0, max: 100, step: 5, 'data-qa': qa });
/** One of a few, as a row of buttons. */
function choice<T>(label: string, qa: string, list: readonly (readonly [T, string])[], pick: (v: T) => void) {
  const all = list.map(([v, t]) => ({ v, el: h('button', { type: 'button', 'data-qa': `${qa}-${t.toLowerCase().replace(' ', '-')}`, onclick: () => pick(v) }, t) }));
  return { root: h('div', { class: 'seg', role: 'group', 'aria-label': label }, ...all.map(a => a.el)), set: (v: T) => { for (const a of all) { cls(a.el, 'mine', a.v === v); a.el.setAttribute('aria-pressed', String(a.v === v)); } } };
}

export class Settings {
  /** The Wrong Camera. Off: a monster's picture never replaces yours. App copies it into FeedCut.enabled. */
  feedCut = true;
  /** For photosensitive players. App copies it into Storm.gentle, Lightning.gentle and Effects.gentle. Until they choose, the system decides. */
  softFlash = matchMedia('(prefers-reduced-motion: reduce)').matches;
  quality: Quality = 'high';
  /** Contact shadows, at half resolution. App hands it to the bodycam pass. */
  ao: AoQuality = 'low';
  /** What people beside you say, written under the picture. The stylesheet does the rest: `html[data-subtitles=off]` and `--say`. */
  subtitles = true; subtitleSize = 0;
  /** 0..1. */
  master = 1; voice = 1;
  /** Chosen microphone and output, '' = what the system uses. VoiceChat.follow takes both, live. */
  micId = ''; outId = '';
  /** Only while the key is held does anybody hear you. */
  pushToTalk = false;
  /** Factor on every mouse movement, 0.2..3, and whether pushing the mouse away looks down. */
  sensitivity = 1; invertY = false;
  /** 60..88, vertical degrees. */
  fov = FOV;
  /** For THREE.PerspectiveCamera.fov. */
  get lens() { return this.fov; }
  /** Volume of each friend, and the host's way to show somebody out. App fills in `squad.act` and calls `players` every frame. */
  readonly squad = new Squad();
  players(all: Parameters<Squad['update']>[0], me: number, host: boolean) { if (this.root.open) { show(this.team, all.length > 0); this.squad.update(all, me, host); } }
  /** One line about a microphone or an output that did not work. */
  trouble(say: string) { text(this.woe, say); }
  /** Key pressed -> key meant, for Input.keys. A new object after every change; '' = this key does nothing any more. */
  keys: Record<string, string> = {};
  /** Called after every change, with the new values already in place. */
  onChange: ((s: Settings) => void) | null = null;
  /** Key meant -> key pressed, only where they differ. */
  private moved: Record<string, string> = {}; private waiting: string | null = null;
  private cut = toggle('set-feedcut'); private soft = toggle('set-softflash'); private subs = toggle('set-subtitles'); private loud = slider('set-master'); private talk = slider('set-voice');
  private mics = h('select', { 'data-qa': 'set-mic' }); private outs = h('select', { 'data-qa': 'set-output' }); private hold = toggle('set-ptt'); private flip = toggle('set-invert'); private woe = h('p', { role: 'status', 'data-qa': 'set-trouble' }); private pttKey = h('span');
  private speed = h('input', { type: 'range', min: 0.2, max: 3, step: 0.05, 'data-qa': 'set-sensitivity' }); private speedNum = h('output'); private wide = h('input', { type: 'range', min: NARROW, max: WIDE, step: 1, 'data-qa': 'set-fov' }); private wideNum = h('output');
  private outLabel = h('label', {}, h('b', {}, 'Output'), h('span', {}, 'Headphones or speakers.'), this.outs); private team = h('div', { hidden: true }, h('h3', {}, 'Players'), this.squad.root);
  private look = choice<Quality>('Picture quality', 'set-quality', [['very_low', 'Very low'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], v => { this.quality = v; if (v === 'very_low') this.ao = 'off'; this.changed(); }); private size = choice<number>('Subtitle size', 'set-size', [[0, 'Normal'], [1, 'Large'], [2, 'Larger']], v => { this.subtitleSize = v; this.changed(); });
  private touch = choice<AoQuality>('Contact shadows', 'set-ao', [['off', 'Off'], ['low', 'Low'], ['medium', 'Medium']], v => { this.ao = v; this.changed(); });
  private caps = KEYS.map(([code, what]) => { const cap = h('kbd'), el = h('button', { type: 'button', 'data-qa': `key-${code}`, onclick: () => this.wait(this.waiting === code ? null : code) }, h('span', {}, what), cap); return { code, what, cap, el }; });
  private say = h('p', { role: 'status' });
  readonly root = h('dialog', { class: 'settings', 'data-qa': 'settings', 'aria-labelledby': 'settings-title' }, h('h2', { id: 'settings-title' }, 'Settings'),
    h('div', { class: 'opt' }, h('b', {}, 'Picture quality'), h('span', {}, 'Low has no shadows and fewer pixels, Very low is for weak laptops. The game lowers the resolution by itself when frames are late.'), this.look.root),
    h('div', { class: 'opt' }, h('b', {}, 'Contact shadows'), h('span', {}, 'Dark where things touch.'), this.touch.root),
    h('label', {}, h('b', {}, 'Volume'), h('span', {}, 'Everything you hear.'), this.loud), h('label', {}, h('b', {}, 'Voices'), h('span', {}, 'Your friends, wherever they speak from.'), this.talk),
    this.team, h('h3', {}, 'Microphone'), h('label', {}, h('b', {}, 'Microphone'), h('span', {}, 'Changes at once, nobody loses you.'), this.mics), this.outLabel, this.woe, h('label', {}, h('b', {}, 'Push to talk'), this.pttKey, this.hold),
    h('h3', {}, 'Mouse and view'), h('label', {}, h('b', {}, 'Mouse speed'), h('span', {}, 'How far one movement turns you.'), h('div', { class: 'num' }, this.speed, this.speedNum)), h('label', {}, h('b', {}, 'Field of view'), h('span', {}, 'Wider shows more and makes it smaller.'), h('div', { class: 'num' }, this.wide, this.wideNum)), h('label', {}, h('b', {}, 'Invert up and down'), h('span', {}, 'Push the mouse away to look down.'), this.flip),
    h('h3', {}, 'Picture and text'),
    h('label', {}, h('b', {}, 'Subtitles'), h('span', {}, 'What people beside you say. Radio messages are always written.'), this.subs), h('div', { class: 'opt' }, h('b', {}, 'Text size'), h('span', {}, 'Subtitles and radio.'), this.size.root),
    h('label', {}, h('b', {}, 'Camera faults'), h('span', {}, 'Now and then your recorder shows another camera for two seconds, with flashes of static.'), this.cut),
    h('label', {}, h('b', {}, 'Reduced flashes'), h('span', {}, 'Lightning becomes one slow, dim swell. Your own shots light the woods less, and camera faults are off.'), this.soft),
    h('details', {}, h('summary', { 'data-qa': 'set-keys' }, 'Keys'), h('div', { class: 'caps' }, ...this.caps.map(c => c.el)), this.say, h('button', { type: 'button', 'data-qa': 'keys-reset', onclick: () => { this.wait(null); this.moved = {}; text(this.say, 'All keys are back where they were.'); this.changed(); } }, 'Reset keys')));

  constructor() {
    this.read(); this.root.append(h('button', { class: 'main', type: 'button', onclick: () => this.close() }, 'Done'));
    this.root.addEventListener('click', e => { if (e.target === this.root) this.close(); }); // the backdrop belongs to the dialog element
    this.root.addEventListener('keydown', e => { e.stopPropagation(); if (this.waiting) { e.preventDefault(); if (!e.repeat) this.take(e.code); } });
    this.root.addEventListener('keyup', e => { if (e.code === this.held) { this.held = ''; e.preventDefault(); } }); // or Space would press the button again
    this.root.addEventListener('close', () => this.wait(null));
    this.mics.onchange = this.outs.onchange = this.hold.onchange = this.flip.onchange = this.speed.oninput = this.wide.oninput = () => { text(this.woe, ''); this.micId = this.mics.value; this.outId = this.outs.value; this.pushToTalk = this.hold.checked; this.invertY = this.flip.checked; this.sensitivity = Number(this.speed.value); this.fov = Number(this.wide.value); this.changed(); };
    navigator.mediaDevices?.addEventListener?.('devicechange', () => { if (this.root.open) void this.devices(); });
    this.cut.onchange = this.soft.onchange = this.subs.onchange = this.loud.oninput = this.talk.oninput = () => { this.feedCut = this.cut.checked; this.softFlash = this.soft.checked; this.subtitles = this.subs.checked; this.master = Number(this.loud.value) / 100; this.voice = Number(this.talk.value) / 100; this.changed(); };
    this.apply();
  }
  /** What is printed on the key that does this now, e.g. for "Hold F". */
  keyName(meant: string): string { return nameOf(this.moved[meant] ?? meant); }

  /** Anything unknown, broken or from another version leaves the default standing. */
  private read() {
    let v: Record<string, unknown> | null = null; try { v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Record<string, unknown> | null; } catch { /* storage blocked or damaged: defaults */ } if (!v || typeof v !== 'object') return;
    if (typeof v.feedCut === 'boolean') this.feedCut = v.feedCut; if (typeof v.softFlash === 'boolean') this.softFlash = v.softFlash; if (typeof v.subtitles === 'boolean') this.subtitles = v.subtitles; if (typeof v.quality === 'string' && Object.hasOwn(QUALITY, v.quality)) this.quality = v.quality as Quality; if (v.ao === 'off' || v.ao === 'low' || v.ao === 'medium') this.ao = v.ao;
    if (typeof v.subtitleSize === 'number' && SIZES[v.subtitleSize]) this.subtitleSize = v.subtitleSize; this.master = share(v.master, 1); this.voice = share(v.voice, 1);
    if (typeof v.micId === 'string') this.micId = v.micId; if (typeof v.outId === 'string') this.outId = v.outId; this.pushToTalk = v.pushToTalk === true; this.invertY = v.invertY === true; this.sensitivity = between(v.sensitivity, 0.2, 3, 1); this.fov = typeof v.view === 'number' && Number.isFinite(v.view) ? Math.min(WIDE, Math.max(NARROW, v.view)) : fromOld(v.fov);
    const k = v.keys; if (!k || typeof k !== 'object') return; const m: Record<string, string> = {}; for (const [code] of KEYS) { const p = (k as Record<string, unknown>)[code]; if (typeof p === 'string' && ALLOWED.test(p)) m[code] = p; }
    if (new Set(KEYS.map(([c]) => m[c] ?? c)).size === KEYS.length) this.moved = m; // two things on one key: somebody edited it by hand
  }
  private changed() {
    this.apply(); try { localStorage.setItem(KEY, JSON.stringify({ feedCut: this.feedCut, softFlash: this.softFlash, quality: this.quality, ao: this.ao, subtitles: this.subtitles, subtitleSize: this.subtitleSize, master: this.master, voice: this.voice, micId: this.micId, outId: this.outId, pushToTalk: this.pushToTalk, sensitivity: this.sensitivity, invertY: this.invertY, view: this.fov, keys: this.moved })); } catch { /* it still holds until the page closes */ } this.onChange?.(this);
  }
  private apply() {
    const keys: Record<string, string> = {}; for (const code of Object.keys(this.moved)) keys[code] = ''; for (const [code, pressed] of Object.entries(this.moved)) keys[pressed] = code; this.keys = keys;
    const page = document.documentElement; page.dataset.subtitles = this.subtitles ? 'on' : 'off'; page.style.setProperty('--say', String(SIZES[this.subtitleSize])); this.draw();
  }
  private draw() {
    this.cut.checked = this.feedCut; this.soft.checked = this.softFlash; this.subs.checked = this.subtitles; this.loud.value = String(Math.round(this.master * 100)); this.talk.value = String(Math.round(this.voice * 100)); this.look.set(this.quality); this.touch.set(this.ao); this.hold.checked = this.pushToTalk; this.flip.checked = this.invertY; this.speed.value = String(this.sensitivity); text(this.speedNum, this.sensitivity.toFixed(2)); this.wide.value = String(this.fov); text(this.wideNum, String(this.fov)); text(this.pttKey, `Hold ${this.keyName('Backquote')}. The key can be changed under Keys.`); this.size.set(this.subtitleSize);
    for (const c of this.caps) { const on = this.waiting === c.code; text(c.cap, on ? 'Press a key' : this.keyName(c.code)); cls(c.el, 'on', on); }
  }

  /** What is plugged in. Without permission the browser gives no names, and then there is nothing to choose from yet. */
  private async devices() {
    const all = await navigator.mediaDevices?.enumerateDevices?.().catch(() => []) ?? [], can = 'setSinkId' in AudioContext.prototype;
    const put = (e: HTMLSelectElement, kind: MediaDeviceKind, usual: string, now: string) => { const l = all.filter(d => d.kind === kind && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications'); e.replaceChildren(h('option', { value: '' }, usual), ...l.map((d, i) => h('option', { value: d.deviceId }, d.label || `Device ${i + 1}`))); if (now && !l.some(d => d.deviceId === now)) e.append(h('option', { value: now }, 'Not connected')); e.value = now; };
    put(this.mics, 'audioinput', 'As the system has it', this.micId); put(this.outs, 'audiooutput', 'As the system has it', this.outId); this.outs.disabled = !can; text(this.outLabel.children[1] as HTMLElement, can ? 'Headphones or speakers.' : 'This browser always uses the output of the system.');
  }

  // ---------- keys ----------
  private held = '';
  private wait(code: string | null) { this.waiting = code; if (code) text(this.say, `Press the key for "${this.what(code)}". Escape leaves it as it is.`); this.draw(); }
  private what(code: string) { return KEYS.find(k => k[0] === code)![1]; }
  /** The key that was pressed goes to the row that waits. Whoever had it gets the old key of that row, so nothing is ever without one. */
  private take(pressed: string) {
    const code = this.waiting!; this.held = pressed; if (pressed === 'Escape') { this.wait(null); text(this.say, ''); return; }
    if (!ALLOWED.test(pressed)) { text(this.say, 'That key belongs to the browser. Press another one.'); return; }
    const old = this.moved[code] ?? code, other = KEYS.find(([c]) => c !== code && (this.moved[c] ?? c) === pressed)?.[0], put = (c: string, p: string) => { if (p === c) delete this.moved[c]; else this.moved[c] = p; };
    put(code, pressed); if (other) put(other, old); this.waiting = null; text(this.say, `${this.what(code)} is on ${nameOf(pressed)}.${other ? ` ${this.what(other)} moved to ${nameOf(old)}.` : ''}`); this.changed();
  }
  open() { if (!this.root.isConnected) document.body.append(this.root); text(this.say, ''); text(this.woe, ''); this.draw(); void this.devices(); if (!this.root.open) this.root.showModal(); }
  close() { this.root.close(); }
}
export const settings = new Settings();
