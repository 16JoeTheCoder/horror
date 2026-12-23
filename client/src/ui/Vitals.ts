// The recorder's vital signs: a pulse that sweeps across a small screen, its number, and what is left of you.
// The pen moves on a canvas nobody clears: each frame draws one short stroke and wipes a little ahead of it.
import type { PlayerSnap } from '../../../shared/protocol';
import { MAX_HP } from '../../../shared/protocol';
import { cls, h, text } from './dom';

/** Canvas pixels, twice what a 720p screen shows, and how fast the pen crosses them. */
const W = 184, H = 54, SPEED = 74, GAP = 16, MID = H * 0.66, TALL = H * 0.56;
const PALE = '#e6ecff', BAD = '#ff6b5e', FLAT = '#b3bcdf', LOW = 30;
const bump = (t: number, at: number, w: number) => { const x = (t - at) / w; return Math.exp(-x * x); };
/** One heartbeat as electrodes see it, t seconds after it began. */
const trace = (t: number) => t > 0.6 ? 0 : -0.14 * bump(t, 0.02, 0.012) + bump(t, 0.055, 0.017) - 0.36 * bump(t, 0.10, 0.018) + 0.22 * bump(t, 0.29, 0.055);

export class Vitals {
  private pen = h('canvas', { width: W, height: H, 'aria-hidden': 'true' }); private ink = this.pen.getContext('2d');
  private rate = h('b'); private hp = h('b'); private bar = h('i');
  readonly root = h('div', { class: 'monitor', 'data-qa': 'vitals' }, this.pen, h('div', { class: 'rate' }, this.rate, h('span', {}, 'BPM')), h('div', { class: 'life' }, h('span', {}, 'HP'), this.hp, h('div', { class: 'track' }, this.bar)));
  private x = 0; private y = MID; private since = 9; private was = 0; private phase = 0; private shown = 0; private wait = 0; private p = -1;

  /** Every frame. bpm and beat come from Sfx; without them the pulse follows fear. */
  update(dt: number, me: PlayerSnap, bpm = me.dead ? 0 : 62 + 70 * me.fear, beat?: number): void {
    const dead = me.dead || bpm <= 0, bad = !dead && (me.downed || me.hp <= LOW), hp = Math.max(0, me.hp);
    if (beat === undefined) { this.phase += dt * bpm / 60; if (this.phase >= 1) { this.phase %= 1; this.since = 0; } }
    else { if (beat > this.was + 0.25) this.since = 0; this.was = beat; }
    // The number is read four times a second: one that changes every frame cannot be.
    if ((this.wait -= dt) <= 0 || dead !== (this.shown === 0)) { this.wait = 0.25; this.shown = dead ? 0 : Math.max(1, Math.round(bpm)); text(this.rate, dead ? '--' : String(this.shown)); }
    text(this.hp, String(Math.ceil(hp))); if (hp !== this.p) { this.p = hp; this.bar.style.setProperty('--p', String(hp / MAX_HP)); } cls(this.root, 'bad', bad); cls(this.root, 'flat', dead);
    const c = this.ink; if (!c) return; c.strokeStyle = dead ? FLAT : bad ? BAD : PALE; c.lineWidth = 3; c.lineJoin = c.lineCap = 'round';
    // In short steps, so a slow frame does not cut the top off a beat.
    for (let left = Math.min(dt, 0.1); left > 1e-5; left -= 0.008) {
      const step = Math.min(left, 0.008); this.since += step; let to = this.x + SPEED * step; const y = MID - (dead ? 0 : trace(this.since)) * TALL;
      if (to >= W) { this.x = 0; to = SPEED * step; c.clearRect(0, 0, GAP, H); }
      c.clearRect(to + 2, 0, GAP, H); c.beginPath(); c.moveTo(this.x, this.y); c.lineTo(to, y); c.stroke(); this.x = to; this.y = y;
    }
  }
}
