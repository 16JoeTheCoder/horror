import type { PickupKind, PlayerSnap } from '../../../shared/protocol';
import { BLEEDOUT_SEC, JAM_CLEAR_SEC, MAX_HP, RELOAD_SEC, ROLL_COOLDOWN } from '../../../shared/protocol';
import type { MicState } from '../audio/VoiceChat';
import { cls, h, show, text } from './dom';
import { settings } from './Settings';

const KEYS: [string, string][] = [
  ['WASD', 'move'], ['Shift', 'sprint'], ['Space', 'jump'], ['C', 'crouch'], ['Q / E', 'roll left / right'], ['Left mouse', 'shoot or swing'], ['Right mouse', 'aim'],
  ['1 2 3', 'weapons'], ['R', 'reload'], ['Hold R', 'clear a jam (or tap twice)'], ['V', 'check the magazine'], ['F', 'use, or hold to revive'], ['G', 'carry or put down'], ['B', 'build, in Camp Endless'], ['T', 'flashlight'], ['M', 'mute'], ['P', 'bodycam picture on / off'], ['H', 'hide this list'],
];
/** Only while the server allows dev actions. App.ts owns the keys, so it can pass its own list. */
const DEV_KEYS: [string, string][] = [['K / J', 'dev: ammo / ragdoll'], ['U / L', 'dev: take a hit / end the match']];
/** Seconds the hum warning takes to leave after the pipe is away. */
const RELEASE = 0.18;
/** Current crawling round the rim of the picture: two drawings that take turns, so it never sits still like a crack in the lens. */
function arcs(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), r = Math.random; svg.setAttribute('viewBox', '0 0 1600 900'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
  for (let turn = 0; turn < 2; turn++) {
    const g = document.createElementNS(ns, 'g'); let d = '';
    for (let pass = 0; pass < 2; pass++) for (const [x0, y0, x1, y1, ix, iy] of [[0, 0, 1600, 0, 0, 1], [1600, 0, 1600, 900, -1, 0], [1600, 900, 0, 900, 0, -1], [0, 900, 0, 0, 1, 0]]) {
      const n = x0 === x1 ? 34 : 60, bow = r() * 6;
      for (let i = 0; i <= n; i++) { const k = i / n, deep = 8 + 26 * pass * Math.abs(Math.sin(k * 9 + bow)) + r() * r() * (pass ? 58 : 30); d += `${i ? 'L' : 'M'}${(x0 + (x1 - x0) * k + ix * deep).toFixed(0)} ${(y0 + (y1 - y0) * k + iy * deep).toFixed(0)}`; }
    }
    for (const c of ['halo', 'wire']) { const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); p.setAttribute('class', c); g.append(p); }
    svg.append(g);
  }
  return svg;
}
const NAMES = ['Rust bucket AR', 'Silenced pistol', 'Lead pipe'];

export class Hud {
  readonly root = h('div', { class: 'hud', hidden: true });
  readonly resume = h('button', { class: 'resume', type: 'button', hidden: true }, h('b', {}, 'Click to play'), h('span', {}, 'Esc frees the mouse'));
  private cross = h('div', { class: 'cross' }, h('i'), h('i'), h('i'), h('i'));
  private marker = h('div', { class: 'marker' });
  /** Opens the settings panel. Shown with the pause overlay. */
  private gear = h('button', { class: 'gear', type: 'button', 'data-qa': 'settings-open', onclick: () => settings.open() }, 'Settings');
  private hp = h('b'); private hpBar = h('i');
  private mag = h('b'); private reserve = h('span'); private wname = h('span', { class: 'wname' });
  private slots = [1, 2, 3].map(n => h('span', { class: 'slot' }, String(n)));
  private mic = h('i'); private micBox = h('div', { class: 'mic' }, h('span', {}, 'Mic'), h('div', { class: 'track' }, this.mic)); private micText = this.micBox.firstChild as HTMLElement;
  private roll = h('i'); private rollBox = h('div', { class: 'roll' }, h('span', {}, 'Roll'), h('div', { class: 'track' }, this.roll));
  private prompt = h('div', { class: 'prompt', role: 'status', hidden: true }); private promptText = h('span'); private promptBar = h('i');
  private hurt = h('div', { class: 'hurt' });
  private rod = h('div', { class: 'rod', hidden: true }, arcs(), h('div', { class: 'call', role: 'alert' }, h('b', {}, 'Put the pipe away'), h('span', {}, h('kbd', {}, '1'), ' or ', h('kbd', {}, '2'), ' before lightning hits it')));
  private rodOn = false; private rodT = 0; private rodLen = 1; private rodOut = 0; private dark = false;
  private downBox = h('div', { class: 'downed', hidden: true }); private downTitle = h('b'); private downSub = h('span'); private downBar = h('i'); private downWhen = h('span'); private downVoice = h('span', { class: 'air' });
  private squad = h('div', { class: 'squad' });
  private squadRows = new Map<number, { el: HTMLElement; name: HTMLElement; bar: HTMLElement; st: HTMLElement }>();
  private feed = h('div', { class: 'feed', role: 'log' });
  private help = h('dl', { class: 'help' }, ...KEYS.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]));
  private hurtV = 0; private markV = 0; private markT = 0.2; private bloodV = 0;

  constructor(dev: boolean, devKeys: readonly [string, string][] = DEV_KEYS) {
    if (dev) this.help.append(...devKeys.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]));
    this.prompt.append(this.promptText, h('div', { class: 'track' }, this.promptBar));
    this.downBox.append(this.downTitle, this.downSub, this.downWhen, this.downVoice, h('div', { class: 'track' }, this.downBar));
    this.root.append(this.hurt, this.rod, this.cross, this.marker, this.squad, this.feed, this.help, this.prompt, this.downBox,
      h('div', { class: 'vitals' }, h('div', { class: 'hp' }, this.hp, h('div', { class: 'track' }, this.hpBar)), this.rollBox, this.micBox),
      h('div', { class: 'arms' }, h('div', { class: 'ammo' }, this.mag, this.reserve), this.wname, h('div', { class: 'slots' }, ...this.slots)), this.resume, this.gear);
  }
  /** Shown for the first 25 s of a match, then on demand. */
  private helpTimer = setTimeout(() => { this.help.hidden = true; }, 25000);
  toggleHelp() { clearTimeout(this.helpTimer); this.help.hidden = !this.help.hidden; }
  /** Your shot landed. weak = where it hurts: a larger, ember-coloured mark that stays twice as long. */
  hit(weak = false) {
    if (!weak && this.markV > 0.35 && this.marker.classList.contains('weak')) return; // pellets of one shot: the weak spot wins
    cls(this.marker, 'weak', weak); this.markT = weak ? 0.42 : 0.2; this.markV = 1;
  }
  /** The `stage` event, in the log's own words. */
  stage(what: 'clear' | 'restart' | 'dawn') { this.say(what === 'clear' ? 'Stage clear. The dead are back on their feet' : what === 'dawn' ? 'Dawn. The dead are back on their feet' : 'Nobody was left standing. The stage starts again'); }
  /** Lightning Rod: `seconds` until the pipe in this player's hand is struck. It leaves by itself once the pipe is away or the time is up; hum(0) ends it at once. */
  hum(seconds: number) {
    this.rodOn = seconds > 0; this.rodT = this.rodOn ? this.rodLen = seconds : 0; this.rodOut = this.rodOn ? RELEASE : 0; show(this.rod, this.rodOn);
    if (this.rodOn) { this.rod.style.opacity = '1'; this.rod.style.setProperty('--k', '0'); }
  }
  /** True while the warning stands. When it turns false early, the hum in the ears has to stop too: StormSfx.hum(0). */
  get humming() { return this.rodOn; }
  /** The `blackout` event, or env.blackout every frame: it speaks only when that changes. */
  blackout(on: boolean) { if (on === this.dark) return; this.dark = on; this.say(on ? 'The power is out. Torches still work' : 'The power is back'); }
  /** The `pickup` event. by = the teammate who took it, null = you. */
  pickup(item: PickupKind, by: string | null) { if (item === 'ammo') this.say(by === null ? 'Picked up one magazine per gun' : `${by} picked up the ammo`); }
  damage(n: number) { this.hurtV = Math.min(1, this.hurtV + 0.25 + n / 40); this.bloodV = Math.min(1, this.bloodV + 0.15 + n / 50); }
  /** Blood on the lens, 0..1, for BodycamPass. Fades over about ten seconds. */
  get blood() { return this.bloodV; }
  say(msg: string) { const e = h('div', {}, msg); this.feed.append(e); while (this.feed.childElementCount > 5) this.feed.firstChild!.remove(); setTimeout(() => e.remove(), 6000); }

  update(dt: number, me: PlayerSnap, others: PlayerSnap[], v: { ads: number; spread: number; mic: MicState; level: number; canRevive: PlayerSnap | null; mag: number; rollCd: number; rollMult: number;
    /** Muzzle position on screen in NDC. */ aim?: { x: number; y: number };
    /** Living teammates whose camera a dead player can switch to, and the one on screen ('' = own body). */ cams?: number; watching?: string;
    /** Survival brings the dead back at dawn, story when the stage is clear. */ survival?: boolean }) {
    const alive = !me.downed && !me.dead;
    text(this.hp, String(Math.ceil(me.hp))); this.hpBar.style.setProperty('--p', String(me.hp / MAX_HP)); cls(this.root, 'low', alive && me.hp <= 30);
    const melee = me.weapon === 3; text(this.mag, melee ? '∞' : String(v.mag)); text(this.reserve, melee ? '' : `/ ${me.ammo[1]}`); cls(this.mag, 'empty', !melee && v.mag <= 5); text(this.wname, NAMES[me.weapon - 1]);
    this.slots.forEach((s, i) => cls(s, 'on', me.weapon === i + 1));
    this.roll.style.setProperty('--p', String(1 - Math.min(1, v.rollCd / (ROLL_COOLDOWN * v.rollMult))));
    this.mic.style.setProperty('--p', String(v.level / 255)); text(this.micText, v.mic === 'on' ? 'Mic' : v.mic === 'muted' ? 'Muted' : 'No mic'); cls(this.micBox, 'off', v.mic !== 'on');
    this.cross.style.setProperty('--gap', `${5 + v.spread * 5}px`); this.cross.style.opacity = String(alive && !me.mag_check ? 1 - v.ads * 0.92 : 0);
    if (v.aim) this.cross.style.translate = this.marker.style.translate = `${(v.aim.x * innerWidth / 2).toFixed(1)}px ${(-v.aim.y * innerHeight / 2).toFixed(1)}px`;
    this.bloodV = Math.max(0, this.bloodV - dt * 0.09);
    this.markV = Math.max(0, this.markV - dt / this.markT); this.marker.style.opacity = String(Math.min(1, this.markV * 1.6)); this.marker.style.scale = String(1 + 0.35 * this.markV * this.markV);
    this.hurtV = Math.max(0, this.hurtV - dt * 1.6); this.hurt.style.opacity = String(Math.max(this.hurtV, alive ? (me.hp <= 30 ? 0.35 : 0) : me.dead ? 0.22 : 0.6));

    // The rim changes five times a second at most, which is under three flashes.
    // Counts on while the pipe is away: whoever takes it out again before the strike is still the target.
    this.rodT = Math.max(0, this.rodT - dt); this.rodOn = alive && this.rodT > 0 && (melee || this.rodLen - this.rodT < 0.1);
    if (this.rodOn) { this.rodOut = RELEASE; show(this.rod, true); this.rod.style.opacity = '1'; this.rod.style.setProperty('--k', String(1 - this.rodT / this.rodLen)); if (!settings.softFlash) cls(this.rod, 'turn', Math.floor(this.rodT * 5) % 2 === 1); }
    else if (this.rodOut > 0) { this.rodOut = alive ? this.rodOut - dt : 0; this.rod.style.opacity = String(Math.max(0, this.rodOut / RELEASE)); if (this.rodOut <= 0) show(this.rod, false); }

    let msg = '', p = -1;
    if (alive) {
      if (me.jammed) { msg = me.clear_t > 0 ? 'Clearing the jam' : 'Jammed. Hold R'; p = me.clear_t / JAM_CLEAR_SEC; }
      else if (me.reload_t > 0) { msg = 'Reloading'; p = 1 - me.reload_t / RELOAD_SEC; }
      else if (me.mag_check) msg = v.mag === 1 ? '1 round left' : `${v.mag} rounds left`;
      else if (v.canRevive) { msg = me.reviving ? `Reviving ${v.canRevive.name}` : `Hold F to revive ${v.canRevive.name}`; p = v.canRevive.revive; }
      else if (!melee && v.mag === 0 && me.ammo[1] === 0) msg = 'Out of ammo';
      else if (!melee && v.mag === 0) msg = 'Press R to reload';
      else if (this.dark && !me.light) msg = 'Press T for your torch';
    }
    show(this.prompt, !!msg); if (msg) { text(this.promptText, msg); show(this.promptBar.parentElement!, p >= 0); this.promptBar.style.setProperty('--p', String(p)); }
    show(this.downBox, !alive); cls(this.downBox, 'dead', me.dead);
    if (!alive) {
      text(this.downTitle, me.dead ? 'You bled out' : me.revive > 0 ? 'Getting patched up' : 'You are down');
      text(this.downSub, me.dead ? (v.watching ? `${v.watching}'s camera. Click for the next one` : v.cams ? 'Your own camera, still recording. Click for the next one' : 'Your own camera, still recording') : me.revive > 0 ? 'Hold still' : `${Math.ceil(me.bleedout)} s left. Yell for help`);
      show(this.downWhen, me.dead); show(this.downVoice, me.dead);
      if (me.dead) {
        text(this.downWhen, v.survival ? 'You are back at dawn' : 'You are back when the stage is clear');
        text(this.downVoice, v.mic !== 'on' ? 'Your mic is off, so nothing speaks for you' : me.haunts ? 'Your voice now comes out of the nearest monster' : 'No monster is near. Your voice stays with the body'); cls(this.downVoice, 'on', v.mic === 'on' && me.haunts > 0);
      }
      this.downBar.style.setProperty('--p', String(me.dead ? 0 : me.revive > 0 ? me.revive : Math.min(1, me.bleedout / BLEEDOUT_SEC)));
    }

    const seen = new Set<number>();
    for (const o of others) {
      seen.add(o.id); let r = this.squadRows.get(o.id);
      if (!r) { const name = h('b'), st = h('span'), bar = h('i'); r = { el: h('div', {}, name, st, h('div', { class: 'track' }, bar)), name, bar, st }; this.squadRows.set(o.id, r); this.squad.append(r.el); }
      text(r.name, o.name); text(r.st, !o.connected ? 'reconnecting' : o.dead ? 'dead' : o.downed ? 'down' : ''); r.bar.style.setProperty('--p', String(o.hp / MAX_HP)); cls(r.el, 'talking', o.voice > 12); cls(r.el, 'bad', o.downed || o.dead); cls(r.el, 'gone', !o.connected);
    }
    for (const [id, r] of this.squadRows) if (!seen.has(id)) { r.el.remove(); this.squadRows.delete(id); }
  }
}
