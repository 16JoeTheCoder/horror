// A note held up to the camera. It takes no focus and no keys: you can keep walking, and what comes for you does not wait.
import design from '../../../shared/game_design.json';
import { h, show, text } from './dom';
import { settings } from './Settings';
import { jude } from './Watch';

const NOTES = design.notes as Record<string, { title: string; text: string }>;
/** Written by hand; everything else came out of a printer and a laminator. */
const HAND = /^(ranger|shift)/;
/** Metres you can step away before it goes back in the pocket, and how long an F that closed the note may echo back from the server. */
const AWAY = 1.3, ECHO = 1000;

/** Turns clean type into an unsteady pen: no handwriting font ships with the game. */
function ink(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg', make = (tag: string, a: Record<string, string>, ...kids: Element[]) => { const e = document.createElementNS(ns, tag); for (const k in a) e.setAttribute(k, a[k]); e.append(...kids); return e; };
  return make('svg', { 'aria-hidden': 'true' }, make('filter', { id: 'ink', x: '-2%', y: '-5%', width: '104%', height: '110%' }, make('feTurbulence', { baseFrequency: '0.025 0.04', numOctaves: '2', seed: '4', result: 'n' }), make('feDisplacementMap', { in: 'SourceGraphic', in2: 'n', scale: '3', xChannelSelector: 'R', yChannelSelector: 'G' }))) as SVGSVGElement;
}
/** Every word sits a little differently on its line, and always the same way. */
function scrawl(p: HTMLElement, msg: string) {
  p.replaceChildren(...msg.split(/(\s+)/).map((w, i) => { if (!w.trim()) return w; const e = h('span', {}, w), k = Math.sin(i * 12.9 + w.length * 4.1); e.style.transform = `translateY(${(k * 1.6).toFixed(1)}px) rotate(${(Math.cos(i * 7.3) * 1.3).toFixed(1)}deg) skewX(-7deg)`; return e; }));
}

/** The register of St. Jude (`jude_tags`): twenty tables, a name for each, and none where nobody is sure. Seeded by the world, so all of you read the same. */
const REGISTER = 'jude_tags', TABLES = 20, NAMES = ['Abling', 'Bexter', 'Corrow', 'Dunmire', 'Elsworth', 'Farrick', 'Gantley', 'Hobbard', 'Inskip', 'Jarrold', 'Kettman', 'Lorrimer', 'Maddock', 'Nesbeth', 'Orlow', 'Pellham', 'Quennel', 'Rusk', 'Stannard', 'Tolliver', 'Umber', 'Vance', 'Wickett', 'Yarrow', 'Zeller', 'Ashdown', 'Brandle', 'Crewe', 'Dorsett', 'Eddowes', 'Fenn', 'Grice', 'Halloway', 'Loomis', 'Marchbank', 'Pruett'];
function register(seed: number, tags: number): string[] {
  const all = NAMES.slice(); let t = (seed ^ 0x51ed270b) >>> 0; const next = () => { t = (t + 0x6d2b79f5) >>> 0; let x = Math.imul(t ^ (t >>> 15), t | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  for (let i = 0; i < TABLES; i++) { const k = i + Math.floor(next() * (all.length - i)), a = all[i]; all[i] = all[k]; all[k] = a; } // a name goes missing, and the others keep theirs
  return all.slice(0, TABLES).map(n => `${n}, ${'ABCDEFGHJKLMRSTW'[Math.floor(next() * 16)]}.`).map((n, i) => tags >>> i & 1 ? '' : n);
}

export class Note {
  private key1 = h('kbd', {}, 'F');
  private title = h('h2'); private body = h('p'); private sheet = h('div', { class: 'sheet' }, this.title, this.body);
  readonly root = h('div', { class: 'note', role: 'status', hidden: true }, ink(), this.sheet, h('div', { class: 'away' }, this.key1, ' puts it away'));
  private key = ''; private from: { x: number; z: number } | null = null; private echo = ''; private echoTill = 0; private late: readonly string[] | null = null;
  get shown() { return !this.root.hidden; }

  constructor() {
    addEventListener('keydown', e => {
      if (!this.shown || e.repeat) return;
      if (e.code === 'Escape') this.close();
      // The same press also reaches the server, which will say "read" once more. That one answer is not a wish to read again.
      if ((settings.keys[e.code] ?? e.code) === 'KeyF') { this.echo = this.key; this.echoTill = performance.now() + ECHO; this.close(); }
    });
    // Escape frees the mouse first, and most browsers keep that key press to themselves.
    document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement) this.close(); });
  }

  /** On the player's own `interact` event for a note. An unknown key opens nothing. */
  open(key: string): void {
    if (key === this.echo && performance.now() < this.echoTill) { this.echo = ''; return; }
    const list = key === REGISTER && jude.watch, n = Object.hasOwn(NOTES, key) ? NOTES[key] : list ? { title: 'Cold storage, register', text: 'One line for each table. Whoever is sure signs the name.' } : null; if (!n) return;
    text(this.key1, settings.keyName('KeyF')); this.key = key; this.from = null; this.echo = ''; const hand = HAND.test(key); text(this.title, n.title);
    this.sheet.className = `sheet ${hand ? 'hand' : 'plastic'}`; if (hand) scrawl(this.body, n.text); else this.body.textContent = n.text; this.sheet.querySelector('ol')?.remove(); if (list) this.sheet.append(h('ol', { class: 'register' }, ...register(jude.seed, jude.watch!.tags).map(t => h('li', {}, h('span', {}, t))))); this.late = null; this.tag(); show(this.root, true);
  }
  /** Every frame while playing. Walking away puts the note back. */
  near(feet: { x: number; z: number }): void {
    if (!this.shown) return; this.tag(); this.from ??= { x: feet.x, z: feet.z };
    if (Math.hypot(feet.x - this.from.x, feet.z - this.from.z) > AWAY) this.close();
  }
  close(): void { show(this.root, false); }
  /** Below the twenty, in somebody's hand: each of you who is dead now. Up again, and the line was never there. */
  private tag() {
    if (this.key !== REGISTER || this.late === jude.dead) return; const ol = this.sheet.querySelector('ol'); if (!ol) return; this.late = jude.dead; ol.querySelectorAll('.late').forEach(e => e.remove());
    for (const name of this.late) { const s = h('span'); scrawl(s, name); ol.append(h('li', { class: 'late' }, s)); }
  }
}
