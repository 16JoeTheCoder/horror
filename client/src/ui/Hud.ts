import { tuned } from '../net/tuned';
import type { PickupKind, PlayerSnap } from '../../../shared/protocol';
import { MAX_HP, RELOAD_SEC, ROLL_COOLDOWN } from '../../../shared/protocol';
import { SQUAD_COLORS } from '../../../shared/characters';
import type { MicState } from '../audio/VoiceChat';
import { tap } from '../fps/Tap';
import { cls, h, show, text } from './dom';
import { Lies } from './Lies';
import { settings } from './Settings';
import { Vitals } from './Vitals';

/** `{KeyR}` is whatever key does that now. */
const named = (s: string) => s.replace(/\{(\w+)\}/g, (_, c: string) => settings.keyName(c));
const KEYS: [string, string][] = [
  ['{KeyW} {KeyA} {KeyS} {KeyD}', 'move'], ['{ShiftLeft}', 'run (slow, loud)'], ['{Space}', 'jump'], ['{KeyC}', 'crouch (quiet)'], ['{KeyQ} / {KeyE}', 'roll left / right'], ['Left mouse', 'shoot or swing (loud)'], ['Right mouse', 'aim'],
  ['{Digit1} {Digit2} {Digit3} {Digit4}', 'weapons'], ['{KeyR}', 'reload'], ['Mash {KeyR}', 'clear a jam'], ['{KeyV}', 'check the magazine, wipe a frosted lens'], ['{KeyZ}', 'throw a flare'], ['{KeyX}', 'throw a grenade'], ['{KeyF}', 'use, or hold to revive'], ['{KeyG}', 'carry or put down, string cans in a doorway'], ['{Digit5}', 'chalk, hold for the next sign'], ['Hold {Digit6}', 'record, let go to throw'], ['Hold {KeyB}', 'hold your breath'], ['Hold right mouse', 'peek, while hiding'], ['{KeyE}', 'cameras, at the desk'], ['{KeyM}', 'map — follow the amber light'], ['{KeyB}', 'build, in Camp Endless'], ['{KeyT}', 'flashlight, or hit it when it fails'], ['Hold {KeyT}', 'wind the flashlight'], ['{KeyN}', 'walkie on / off'], ['{Backslash}', 'mute'], ['{KeyP}', 'bodycam picture on / off'], ['{KeyH}', 'show or hide this list'],
];
/** Only while the server allows dev actions. App.ts owns the keys, so it can pass its own list. */
const DEV_KEYS: [string, string][] = [['K / J', 'dev: ammo / ragdoll'], ['U / L', 'dev: take a hit / end the match']];
/** Seconds the hum warning takes to leave after the pipe is away. */
const RELEASE = 0.18;
/** Charge from which on the torch is worth a mark (torch.rs dims it below 0.2). */
const LOW_CELL = 0.22;
/** Whether the key list stands, remembered between matches. null = never touched: hidden, and mentioned once. */
const KEEP = 'horror.keys';
const wanted = (): boolean | null => { try { const v = localStorage.getItem(KEEP); return v === null ? null : v === '1'; } catch { return null; } };
const NAMES = ['Rust bucket AR', 'Silenced pistol', 'Lead pipe', 'Pump shotgun'];
/** What lies in a tray in the woods, and what the log calls it. */
const FOUND: Partial<Record<PickupKind, string>> = { flare: 'a flare', frag: 'a grenade', shotgun: 'a shotgun', att_suppressor: 'a suppressor', att_extmag: 'a longer magazine', att_reddot: 'a red dot sight', att_torch: 'a stronger gun light' };
/** From here on V wipes the glass instead of looking at the magazine. */
const FROST = 0.05;
/** A teammate's health is worth a line below this. */
const HURT = 60;
/** The `stage` event, in the log's own words. */
const STAGE: Record<string, string> = { clear: 'Stage clear. The dead return', dawn: 'Dawn. The dead return', restart: 'All dead. Stage restarts',
  task: 'Something broke', mended: 'Fixed. Power up', gate: 'Gate is open' };
/** Seconds your things are named after one of them changed. */
const KIT = 4;
/** So many times in a row the bar says which key. After that the hand knows. */
const TEACH = 3;

export class Hud {
  readonly root = h('div', { class: 'hud', hidden: true });
  readonly resume = h('button', { class: 'resume', type: 'button', hidden: true }, h('b', {}, 'Click to play'));
  private cross = h('div', { class: 'cross' }, h('i'), h('i'), h('i'), h('i'));
  private marker = h('div', { class: 'marker' });
  /** Opens the settings panel. Shown with the pause overlay. */
  private gear = h('button', { class: 'gear', type: 'button', 'data-qa': 'settings-open', onclick: () => settings.open() }, 'Settings');
  private vitals = new Vitals(); private ammo!: HTMLElement;
  private mag = h('b'); private reserve = h('span'); private wname = h('span', { class: 'wname' });
  private slots = [1, 2, 3, 4].map(n => h('span', { class: 'slot' }, String(n)));
  private mic = h('i'); private micBox = h('div', { class: 'mic' }, h('span', {}, 'Mic'), h('div', { class: 'track' }, this.mic)); private micText = this.micBox.firstChild as HTMLElement;
  /** The walkie and the battery of the recorder: two words, small. */
  private walkie = h('span', { 'data-qa': 'walkie' }); private batt = h('span', { 'data-qa': 'batt' }); private pips = h('div', { class: 'pips' }, this.walkie, this.batt);
  /** What the recorder gets wrong now and then. App asks it for the clock, see BodycamState.seconds. */
  readonly lies = new Lies(); private tally = h('div', { class: 'tally', 'data-qa': 'squad' });
  /** The recorder's own warning about the torch, there only while it needs winding or a blow. */
  private cell = h('div', { class: 'cell', 'data-qa': 'torch', hidden: true }, h('i'), h('span')); private cellText = this.cell.lastChild as HTMLElement;
  private flares = h('span'); private frags = h('span'); private chalk = h('span'); private cans = h('span'); private tape = h('span');
  private roll = h('i'); private rollBox = h('div', { class: 'roll' }, h('span', {}, 'Roll'), h('div', { class: 'track' }, this.roll));
  private prompt = h('div', { class: 'prompt', role: 'status', hidden: true }); private promptText = h('span'); private promptBar = h('i');
  /** Active reload: the lit part of the bar is where Space belongs. */
  private tapWin = h('i', { class: 'win' }); private tapCur = h('i', { class: 'cur' }); private tapBar = h('div', { class: 'tap', 'data-qa': 'tap', hidden: true }, this.tapWin, this.tapCur); private tapLo = -1; private tapHi = -1; private learnt = 0; private tapRes = 0;
  /** A jammed pistol: every blow on R fills it, and it runs back between them. Straight from the server, never smoothed. */
  private jamKey = h('kbd', {}, 'R'); private jamBar = h('i'); private jam = h('div', { class: 'jam', 'data-qa': 'jam', role: 'status', hidden: true }, h('b', {}, 'MASH ', this.jamKey), h('div', { class: 'track' }, this.jamBar)); private jamT = 0;
  private hurt = h('div', { class: 'hurt' });
  private keyOne = h('kbd', {}, '1'); private keyTwo = h('kbd', {}, '2');
  private rod = h('div', { class: 'rod', hidden: true }, h('div', { class: 'call', role: 'alert' }, h('b', {}, 'DROP THE PIPE'), h('span', {}, this.keyOne, ' or ', this.keyTwo, ', lightning')));
  private rodOn = false; private rodT = 0; private rodLen = 1; private rodOut = 0; private dark = false;
  private downBox = h('div', { class: 'downed', hidden: true }); private downTitle = h('b'); private downSub = h('span'); private downBar = h('i'); private downWhen = h('span'); private downVoice = h('span', { class: 'air' });
  /** Alone the time to find the needle is another one: the most it has been. */
  private fuse = 1;
  private squad = h('div', { class: 'squad' }, this.tally);
  private squadRows = new Map<number, { el: HTMLElement; name: HTMLElement; bar: HTMLElement; st: HTMLElement; pip: HTMLElement; heard: number }>();
  private feed = h('div', { class: 'feed', role: 'log' });
  private help = h('dl', { class: 'help', 'data-qa': 'keys', hidden: true }, ...KEYS.map(([k, v]) => h('div', {}, h('dt', { 'data-key': k }, named(k)), h('dd', {}, v))));
  private readonly seen = new Set<number>(); private hurtV = 0; private markV = 0; private markT = 0.2; private bloodV = 0;
  /** CS19: the gun is slung, so the fighting HUD stays out of the picture; H brings it back for three seconds. */
  private slungShow = 0; private wasSlung = false;

  constructor(dev: boolean, devKeys: readonly [string, string][] = DEV_KEYS) {
    if (dev) this.help.append(...devKeys.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v)))); show(this.help, wanted() === true);
    this.prompt.append(this.promptText, h('div', { class: 'track' }, this.promptBar), this.tapBar);
    this.downBox.append(this.downTitle, this.downSub, this.downWhen, this.downVoice, h('div', { class: 'track' }, this.downBar));
    this.root.append(this.hurt, this.rod, this.cross, this.marker, this.squad, this.feed, this.help, this.prompt, this.jam, this.downBox,
      h('div', { class: 'vitals' }, this.cell, this.pips, this.micBox, this.rollBox, this.vitals.root),
      h('div', { class: 'arms' }, h('div', { class: 'kit nades', 'data-qa': 'tools' }, this.chalk, this.cans, this.tape), h('div', { class: 'kit nades', 'data-qa': 'nades' }, this.flares, this.frags), h('div', { class: 'kit' }, this.wname, h('span', { class: 'slots' }, ...this.slots)), this.ammo = h('div', { class: 'ammo', 'data-qa': 'ammo' }, this.mag, this.reserve)), this.resume, this.gear);
  }
  /** H. The choice holds until it is made again, in later matches too. While slung it also brings the fighting HUD back for three seconds. */
  toggleHelp() { this.help.hidden = !this.help.hidden; this.slungShow = 3; for (const e of this.help.querySelectorAll<HTMLElement>('dt[data-key]')) text(e, named(e.dataset.key!)); try { localStorage.setItem(KEEP, this.help.hidden ? '0' : '1'); } catch { /* storage blocked: it holds for this match */ } }
  /** Seconds the names and tools beside the ammunition still stand, and what they said last. */
  private kitT = 0; private kitKey = -1;
  private cells = -1; private told = false; private had = [-1, -1];
  /** Your shot landed. weak = where it hurts: a larger, ember-coloured mark that stays twice as long. */
  hit(weak = false) {
    if (!weak && this.markV > 0.35 && this.marker.classList.contains('weak')) return; // pellets of one shot: the weak spot wins
    cls(this.marker, 'weak', weak); this.markT = weak ? 0.42 : 0.2; this.markV = 1;
  }
  /** The `stage` event. */
  stage(what: string) { if (STAGE[what]) this.say(STAGE[what]); }
  /** Lightning Rod: `seconds` until the pipe in this player's hand is struck. It leaves by itself once the pipe is away or the time is up; hum(0) ends it at once. */
  hum(seconds: number) {
    this.rodOn = seconds > 0; this.rodT = this.rodOn ? this.rodLen = seconds : 0; this.rodOut = this.rodOn ? RELEASE : 0; show(this.rod, this.rodOn);
    if (this.rodOn) { this.rod.style.opacity = '1'; text(this.keyOne, settings.keyName('Digit1')); text(this.keyTwo, settings.keyName('Digit2')); }
  }
  /** True while the warning stands. When it turns false early, the hum in the ears has to stop too: StormSfx.hum(0). */
  get humming() { return this.rodOn; }
  /** The `blackout` event, or env.blackout every frame: it speaks only when that changes. */
  blackout(on: boolean) { if (on === this.dark) return; this.dark = on; this.say(on ? 'Power out' : 'Power back'); }
  /** The `pickup` event. by = the teammate who took it, null = you. */
  pickup(item: PickupKind, by: string | null) { if (item === 'ammo') this.say(by === null ? 'Magazines found' : `${by} found magazines`); else if (FOUND[item]) this.say(`${by ?? 'You'} found ${FOUND[item]}${by === null && item === 'shotgun' ? `. Press ${settings.keyName('Digit4')}` : ''}`); }
  damage(n: number) { this.hurtV = Math.min(1, this.hurtV + 0.25 + n / 40); this.bloodV = Math.min(1, this.bloodV + 0.15 + n / 50); }
  /** Blood on the lens, 0..1, for BodycamPass. Fades over about ten seconds. */
  get blood() { return this.bloodV; }
  say(msg: string) { const e = h('div', {}, msg); this.feed.append(e); while (this.feed.childElementCount > 2) this.feed.firstChild!.remove(); setTimeout(() => e.remove(), 3500); }

  update(dt: number, me: PlayerSnap, others: PlayerSnap[], v: { ads: number; spread: number; mic: MicState; level: number; canRevive: PlayerSnap | null; mag: number; rollCd: number; rollMult: number;
    /** Muzzle position on screen in NDC. */ aim?: { x: number; y: number };
    /** Living teammates whose camera a dead player can switch to, and the one on screen ('' = own body). */ cams?: number; watching?: string;
    /** Survival brings the dead back at dawn, story when the stage is clear. */ survival?: boolean;
    /** Sfx.bpm and Sfx.beat. Without them the monitor makes up a pulse from fear. */ bpm?: number; beat?: number;
    /** For what the recorder gets wrong: the monsters as drawn, the match clock, and what the own torch gives, 0..1. Without monsters it never lies. */ monsters?: readonly { kind: string; phase: number; x: number; y: number; z: number }[]; elapsed?: number; light?: number }) {
    const alive = !me.downed && !me.dead; cls(this.root, 'gone', me.dead);
    const slung = !!me.slung; if (slung && !this.wasSlung) this.slungShow = 0; this.wasSlung = slung; this.slungShow = Math.max(0, this.slungShow - dt);
    cls(this.root, 'slung-quiet', slung && this.slungShow <= 0);
    // The start of a story shows almost nothing but the world: no hint line in the corner; H still opens the key list.
    if (!this.told) { this.told = true; if (wanted() === null) { try { localStorage.setItem(KEEP, '0'); } catch { /* storage blocked: hidden by default for this match */ } } }
    { const k = ((((me.weapon * 8 + me.nades[0]) * 8 + me.nades[1]) * 32 + me.chalk) * 8 + me.wires) * 4 + me.tape; if (k !== this.kitKey) { this.kitKey = k; this.kitT = KIT; } this.kitT = Math.max(0, this.kitT - dt); cls(this.root, 'quiet', this.kitT <= 0 && this.help.hidden && me.tape !== 2); }
    if (v.monsters) this.lies.update(dt, me, others, v.monsters, v.elapsed ?? 0, v.light ?? 0);
    this.vitals.update(dt, me, v.bpm, v.beat); cls(this.root, 'low', alive && me.hp <= 30);
    const melee = me.weapon === 3; text(this.mag, melee ? '∞' : String(v.mag)); text(this.reserve, melee ? '' : `/ ${me.ammo[1]}`); cls(this.ammo, 'few', !melee && v.mag <= (me.weapon === 4 ? 2 : 5)); cls(this.ammo, 'out', !melee && v.mag === 0); text(this.wname, NAMES[me.weapon - 1]);
    const [flares, frags] = me.nades; show(this.flares, flares > 0); show(this.frags, frags > 0); if (flares !== this.had[0]) text(this.flares, `${settings.keyName('KeyZ')}  ${flares === 1 ? 'flare' : `${flares} flares`}`); if (frags !== this.had[1]) text(this.frags, `${settings.keyName('KeyX')}  ${frags === 1 ? 'grenade' : `${frags} grenades`}`); this.had[0] = flares; this.had[1] = frags;
    show(this.chalk, me.chalk > 0); show(this.cans, me.wires > 0); show(this.tape, me.tape > 0); if (me.chalk > 0) text(this.chalk, `${settings.keyName('Digit5')}  chalk ${me.chalk}`); if (me.wires > 0) text(this.cans, `${settings.keyName('KeyG')}  cans ${me.wires}`); if (me.tape > 0) { text(this.tape, `${settings.keyName('Digit6')}  ${me.tape === 2 ? 'recording' : 'recorder'}`); cls(this.tape, 'rec', me.tape === 2); }
    const bad = me.fault !== 'none', weak = alive && !me.vehicle && !me.locker && (bad || me.charge < LOW_CELL); show(this.cell, weak); if (weak) { cls(this.cell, 'bad', bad); this.cell.style.setProperty('--p', String(me.charge)); text(this.cellText, bad ? settings.keyName('KeyT') : `Hold ${settings.keyName('KeyT')}`); }
    show(this.pips, !me.dead); const charge = this.lies.battery ? 0 : Math.ceil(me.charge * 20) * 5; if (charge !== this.cells) { this.cells = charge; text(this.batt, `Batt ${charge}%`); show(this.batt, charge <= 20); cls(this.batt, 'low', true); } text(this.walkie, 'Walkie off'); show(this.walkie, me.radio_off);
    this.slots.forEach((s, i) => cls(s, 'on', me.weapon === i + 1)); show(this.slots[3], me.has_shotgun);
    this.roll.style.setProperty('--p', String(1 - Math.min(1, v.rollCd / (ROLL_COOLDOWN * v.rollMult)))); cls(this.rollBox, 'ready', v.rollCd <= 0);
    this.mic.style.setProperty('--p', String(v.level / 255)); text(this.micText, v.mic === 'on' ? '' : 'Muted'); show(this.micBox, v.mic === 'on' || v.mic === 'muted'); cls(this.micBox, 'off', v.mic !== 'on');
    this.cross.style.setProperty('--gap', `${5 + v.spread * 5}px`); this.cross.style.opacity = String(alive && !me.mag_check && !me.locker ? Math.max(0, 1 - v.ads * 1.3) : 0);
    if (v.aim) this.cross.style.translate = this.marker.style.translate = `${(v.aim.x * innerWidth / 2).toFixed(1)}px ${(-v.aim.y * innerHeight / 2).toFixed(1)}px`;
    this.bloodV = Math.max(0, this.bloodV - dt * 0.09);
    this.markV = Math.max(0, this.markV - dt / this.markT); this.marker.style.opacity = String(Math.min(1, this.markV * 1.6)); this.marker.style.scale = String(1 + 0.35 * this.markV * this.markV);
    this.hurtV = Math.max(0, this.hurtV - dt * 1.6); this.hurt.style.opacity = String(Math.max(this.hurtV, alive ? (me.hp <= 30 ? 0.35 : 0) : me.dead ? 0.22 : 0.6));

    // The current itself crawls over the pipe (fx/PipeArcs.ts); this is only the line that says what to press.
    // Counts on while the pipe is away: whoever takes it out again before the strike is still the target.
    this.rodT = Math.max(0, this.rodT - dt); this.rodOn = alive && this.rodT > 0 && (melee || this.rodLen - this.rodT < 0.1);
    if (this.rodOn) { this.rodOut = RELEASE; show(this.rod, true); this.rod.style.opacity = '1'; }
    else if (this.rodOut > 0) { this.rodOut = alive ? this.rodOut - dt : 0; this.rod.style.opacity = String(Math.max(0, this.rodOut / RELEASE)); if (this.rodOut <= 0) show(this.rod, false); }

    tap.after = Math.max(0, tap.after - dt); const bar = alive && !melee && (tap.on || tap.after > 0) && !me.jammed;
    let msg = '', p = -1, alarm = false;
    if (alive) {
      if (me.jammed) { /* it has a bar of its own */ }
      else if (bar) msg = this.learnt < TEACH && !tap.tried && !tap.res ? settings.keyName('Space') : '';
      else if (me.reload_t > 0) { p = 1 - me.reload_t / (tuned.sector.on && me.weapon === 1 ? tuned.sector.reload : RELOAD_SEC); }
      else if (me.mag_check) msg = String(v.mag);
      else if (v.canRevive) { msg = me.reviving ? '' : `Hold ${settings.keyName('KeyF')}: revive`; p = v.canRevive.revive; }
      else if (me.frost > FROST) msg = settings.keyName('KeyV');
      else if (!melee && v.mag === 0 && me.ammo[1] === 0) { msg = 'Empty'; alarm = true; }
      else if (!melee && v.mag === 0) { msg = settings.keyName('KeyR'); alarm = true; }
      else if (this.dark && !me.light) msg = settings.keyName('KeyT');
    }
    const stands = !!msg || p >= 0 || bar; show(this.prompt, stands); if (stands) { cls(this.prompt, 'alarm', alarm); text(this.promptText, msg); show(this.promptBar.parentElement!, p >= 0); this.promptBar.style.setProperty('--p', String(p)); }
    const stuck = alive && me.jammed; show(this.jam, stuck); if (stuck) { text(this.jamKey, settings.keyName('KeyR')); this.jamBar.style.setProperty('--p', String(me.clear_t)); if (me.clear_t > this.jamT + 0.02) { this.jam.classList.remove('hit'); void this.jam.offsetWidth; this.jam.classList.add('hit'); } } this.jamT = me.clear_t;
    this.reload(bar);
    show(this.downBox, !alive); cls(this.downBox, 'dead', me.dead);
    if (alive) this.fuse = 1;
    if (!alive) {
      const back = me.dead && me.revive > 0, needle = !me.dead && me.injector > 0; cls(this.downBox, 'back', back);
      text(this.downTitle, back ? 'REVIVING YOU' : me.dead ? 'YOU DIED' : needle && me.revive > 0 ? 'INJECTING' : me.revive > 0 ? 'REVIVING YOU' : 'YOU ARE DOWN');
      text(this.downSub, me.dead ? '' : needle && me.revive <= 0 ? `Hold ${settings.keyName('KeyF')}` : '');
      text(this.downWhen, me.dead ? '' : me.revive > 0 ? '' : String(Math.ceil(me.bleedout))); show(this.downWhen, !me.dead);
      show(this.downVoice, me.dead && v.mic === 'on' && me.haunts > 0); text(this.downVoice, 'You speak through a monster'); cls(this.downVoice, 'on', true);
      this.downBar.style.setProperty('--p', String(me.dead && !back ? 0 : me.revive > 0 ? me.revive : Math.min(1, me.bleedout / (needle ? this.fuse = Math.max(this.fuse, me.bleedout) : tuned.bleedout))));
    }

    // Who is with you, in one line; under it a name and the level of their microphone. More only when something is wrong with them.
    let up = alive ? 1 : 0, all = 1; for (const o of others) if (o.connected) { all++; if (!o.dead && !o.downed) up++; } text(this.tally, `Squad ${up + this.lies.extra}/${all}`); show(this.tally, this.lies.extra > 0); // one too many is worth a line, the right number is not
   
    const seen = this.seen; seen.clear();
    for (const o of others) {
      seen.add(o.id); let r = this.squadRows.get(o.id);
      if (!r) { const name = h('b'), st = h('span'), bar = h('i'), pip = h('i', { class: 'pip' }); r = { el: h('div', {}, pip, name, st, h('div', { class: 'track' }, bar)), name, bar, st, pip, heard: 0 }; this.squadRows.set(o.id, r); this.squad.append(r.el); }
      r.el.style.setProperty('--who', `#${SQUAD_COLORS[o.slot % SQUAD_COLORS.length].toString(16).padStart(6, '0')}`); text(r.name, o.name); text(r.st, !o.connected ? 'reconnecting' : o.dead ? 'dead' : o.downed ? 'down' : o.no_mic ? 'no mic' : o.radio_off ? 'walkie off' : ''); const level = o.dead ? this.lies.pip(o.id) : o.voice / 255; r.heard = Math.max(level, r.heard - dt * 3); r.pip.style.setProperty('--p', r.heard.toFixed(2)); show(r.bar.parentElement!, !o.dead && o.hp < HURT); r.bar.style.setProperty('--p', String(o.hp / MAX_HP)); cls(r.el, 'talking', !o.dead && o.voice > 12); cls(r.el, 'bad', o.downed || o.dead); cls(r.el, 'gone', !o.connected);
    }
    for (const [id, r] of this.squadRows) if (!seen.has(id)) { r.el.remove(); this.squadRows.delete(id); }
  }
  /** The bar of the active reload. Only what changed is written. */
  private reload(on: boolean) {
    show(this.tapBar, on); if (!on) { this.tapRes = 0; return; }
    if (tap.lo !== this.tapLo || tap.hi !== this.tapHi) { this.tapLo = tap.lo; this.tapHi = tap.hi; this.tapWin.style.left = `${(tap.lo * 100).toFixed(2)}%`; this.tapWin.style.width = `${((tap.hi - tap.lo) * 100).toFixed(2)}%`; }
    if (tap.res !== this.tapRes) { this.tapRes = tap.res; if (tap.res === 1) this.learnt++; }
    if (tap.on) this.tapCur.style.left = `${(tap.at() * 100).toFixed(2)}%`; cls(this.tapBar, 'good', tap.res === 1); cls(this.tapBar, 'bad', tap.res === 2); cls(this.tapBar, 'spent', tap.tried && !tap.res);
  }
}
