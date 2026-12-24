// Player settings, kept in this browser. One shared instance: the lobby and the pause overlay open the same panel.
import { cls, h, text } from './dom';

const KEY = 'horror.settings';
export type Quality = 'low' | 'medium' | 'high';
/** What App.ts reads for each: the highest pixel ratio it may use, and whether torch and fire cast shadows. */
export const QUALITY: Record<Quality, { ratio: number; shadows: boolean }> = { low: { ratio: 0.75, shadows: false }, medium: { ratio: 1.1, shadows: true }, high: { ratio: 1.75, shadows: true } };
const SIZES = [1, 1.25, 1.5] as const;

/** Every key the game speaks of, by the position it has when nobody has changed anything. */
const KEYS: readonly (readonly [code: string, what: string])[] = [
  ['KeyW', 'Forward'], ['KeyS', 'Back'], ['KeyA', 'Left'], ['KeyD', 'Right'], ['ShiftLeft', 'Sprint'], ['Space', 'Jump'], ['KeyC', 'Crouch'], ['KeyQ', 'Roll left'], ['KeyE', 'Roll right'], ['KeyF', 'Use, revive'], ['KeyG', 'Carry, put down'], ['KeyR', 'Reload, clear a jam'], ['KeyV', 'Check the magazine'], ['KeyT', 'Torch, wind it'],
  ['KeyB', 'Hold your breath, build'], ['KeyZ', 'Throw a flare'], ['KeyX', 'Throw a grenade'], ['Digit1', 'Rifle'], ['Digit2', 'Pistol'], ['Digit3', 'Pipe'], ['Digit4', 'Shotgun'], ['KeyM', 'Map'], ['Backslash', 'Mute'], ['KeyN', 'Walkie on or off'], ['KeyH', 'Horn, key list'], ['KeyP', 'Bodycam picture'],
];
/** Ctrl, Alt and the system keys belong to the browser, Escape to the mouse. */
const ALLOWED = /^(Key[A-Z]|Digit\d|Arrow(Up|Down|Left|Right)|Space|Shift(Left|Right)|Tab|CapsLock|Enter|Backspace|Backquote|Minus|Equal|Bracket(Left|Right)|Backslash|IntlBackslash|Semicolon|Quote|Comma|Period|Slash|Numpad\w+|Insert|Home|End|Page(Up|Down)|Delete)$/;
const NAMES: Record<string, string> = { ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', CapsLock: 'Caps Lock', PageUp: 'Page Up', PageDown: 'Page Down' };
const nameOf = (code: string) => NAMES[code] ?? code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num ');
const share = (v: unknown, or: number) => typeof v === 'number' && v >= 0 && v <= 1 ? v : or;
const toggle = (qa: string) => h('input', { type: 'checkbox', role: 'switch', 'data-qa': qa }), slider = (qa: string) => h('input', { type: 'range', min: 0, max: 100, step: 5, 'data-qa': qa });
/** One of a few, as a row of buttons. */
function choice<T>(label: string, qa: string, list: readonly (readonly [T, string])[], pick: (v: T) => void) {
  const all = list.map(([v, t]) => ({ v, el: h('button', { type: 'button', 'data-qa': `${qa}-${t.toLowerCase()}`, onclick: () => pick(v) }, t) }));
  return { root: h('div', { class: 'seg', role: 'group', 'aria-label': label }, ...all.map(a => a.el)), set: (v: T) => { for (const a of all) { cls(a.el, 'mine', a.v === v); a.el.setAttribute('aria-pressed', String(a.v === v)); } } };
}

export class Settings {
  /** The Wrong Camera. Off: a monster's picture never replaces yours. App copies it into FeedCut.enabled. */
  feedCut = true;
  /** For photosensitive players. App copies it into Storm.gentle, Lightning.gentle and Effects.gentle. Until they choose, the system decides. */
  softFlash = matchMedia('(prefers-reduced-motion: reduce)').matches;
  quality: Quality = 'high';
  /** What people beside you say, written under the picture. The stylesheet does the rest: `html[data-subtitles=off]` and `--say`. */
  subtitles = true; subtitleSize = 0;
  /** 0..1. */
  master = 1; voice = 1;
  /** Key pressed -> key meant, for Input.keys. A new object after every change; '' = this key does nothing any more. */
  keys: Record<string, string> = {};
  /** Called after every change, with the new values already in place. */
  onChange: ((s: Settings) => void) | null = null;
  /** Key meant -> key pressed, only where they differ. */
  private moved: Record<string, string> = {}; private waiting: string | null = null;
  private cut = toggle('set-feedcut'); private soft = toggle('set-softflash'); private subs = toggle('set-subtitles'); private loud = slider('set-master'); private talk = slider('set-voice');
  private look = choice<Quality>('Picture quality', 'set-quality', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], v => { this.quality = v; this.changed(); }); private size = choice<number>('Subtitle size', 'set-size', [[0, 'Normal'], [1, 'Large'], [2, 'Larger']], v => { this.subtitleSize = v; this.changed(); });
  private caps = KEYS.map(([code, what]) => { const cap = h('kbd'), el = h('button', { type: 'button', 'data-qa': `key-${code}`, onclick: () => this.wait(this.waiting === code ? null : code) }, h('span', {}, what), cap); return { code, what, cap, el }; });
  private say = h('p', { role: 'status' });
  readonly root = h('dialog', { class: 'settings', 'data-qa': 'settings', 'aria-labelledby': 'settings-title' }, h('h2', { id: 'settings-title' }, 'Settings'),
    h('div', { class: 'opt' }, h('b', {}, 'Picture quality'), h('span', {}, 'Low has no shadows and fewer pixels. The game lowers the resolution by itself when frames are late.'), this.look.root),
    h('label', {}, h('b', {}, 'Volume'), h('span', {}, 'Everything you hear.'), this.loud), h('label', {}, h('b', {}, 'Voices'), h('span', {}, 'Your friends, wherever they speak from.'), this.talk),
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
    this.cut.onchange = this.soft.onchange = this.subs.onchange = this.loud.oninput = this.talk.oninput = () => { this.feedCut = this.cut.checked; this.softFlash = this.soft.checked; this.subtitles = this.subs.checked; this.master = Number(this.loud.value) / 100; this.voice = Number(this.talk.value) / 100; this.changed(); };
    this.apply();
  }
  /** What is printed on the key that does this now, e.g. for "Hold F". */
  keyName(meant: string): string { return nameOf(this.moved[meant] ?? meant); }

  /** Anything unknown, broken or from another version leaves the default standing. */
  private read() {
    let v: Record<string, unknown> | null = null; try { v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Record<string, unknown> | null; } catch { /* storage blocked or damaged: defaults */ } if (!v || typeof v !== 'object') return;
    if (typeof v.feedCut === 'boolean') this.feedCut = v.feedCut; if (typeof v.softFlash === 'boolean') this.softFlash = v.softFlash; if (typeof v.subtitles === 'boolean') this.subtitles = v.subtitles; if (typeof v.quality === 'string' && Object.hasOwn(QUALITY, v.quality)) this.quality = v.quality as Quality;
    if (typeof v.subtitleSize === 'number' && SIZES[v.subtitleSize]) this.subtitleSize = v.subtitleSize; this.master = share(v.master, 1); this.voice = share(v.voice, 1);
    const k = v.keys; if (!k || typeof k !== 'object') return; const m: Record<string, string> = {}; for (const [code] of KEYS) { const p = (k as Record<string, unknown>)[code]; if (typeof p === 'string' && ALLOWED.test(p)) m[code] = p; }
    if (new Set(KEYS.map(([c]) => m[c] ?? c)).size === KEYS.length) this.moved = m; // two things on one key: somebody edited it by hand
  }
  private changed() {
    this.apply(); try { localStorage.setItem(KEY, JSON.stringify({ feedCut: this.feedCut, softFlash: this.softFlash, quality: this.quality, subtitles: this.subtitles, subtitleSize: this.subtitleSize, master: this.master, voice: this.voice, keys: this.moved })); } catch { /* it still holds until the page closes */ } this.onChange?.(this);
  }
  private apply() {
    const keys: Record<string, string> = {}; for (const code of Object.keys(this.moved)) keys[code] = ''; for (const [code, pressed] of Object.entries(this.moved)) keys[pressed] = code; this.keys = keys;
    const page = document.documentElement; page.dataset.subtitles = this.subtitles ? 'on' : 'off'; page.style.setProperty('--say', String(SIZES[this.subtitleSize])); this.draw();
  }
  private draw() {
    this.cut.checked = this.feedCut; this.soft.checked = this.softFlash; this.subs.checked = this.subtitles; this.loud.value = String(Math.round(this.master * 100)); this.talk.value = String(Math.round(this.voice * 100)); this.look.set(this.quality); this.size.set(this.subtitleSize);
    for (const c of this.caps) { const on = this.waiting === c.code; text(c.cap, on ? 'Press a key' : this.keyName(c.code)); cls(c.el, 'on', on); }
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
  open() { if (!this.root.isConnected) document.body.append(this.root); text(this.say, ''); this.draw(); if (!this.root.open) this.root.showModal(); }
  close() { this.root.close(); }
}
export const settings = new Settings();
