// CS14: the desk of St. Jude, the job that is open, and whose fault it was. Hidden in every other mode.
import type { MatchSnap, PlayerSnap, ScalingProfile, ShiftSnap, TaskSnap, WatchSnap, WorldInit } from '../../../shared/protocol';
import { CUE, DRUM_ID } from '../../../shared/protocol';
import type { Input } from '../fps/Input';
import { cls, h, show, text } from './dom';
import { settings } from './Settings';

/** What Hud, Prompt and StJudeSfx need to know of St. Jude without App passing it on. shut: blast doors by wing (bit 0 = A, 4 = vault, 5 = gate),
 *  filled in by StJudeSfx from the breakables; watch: the last WatchSnap. */
export const jude = { here: false, shut: 0, watch: null as WatchSnap | null, /** `WorldInit.seed`: whatever is made up here is the same for everybody. */ seed: 0, /** Seconds of the shift still to go. */ left: 0, /** Names of the players who are dead right now; a new list whenever it changes. */ dead: [] as readonly string[], /** What the night does and what so many people are measured by, from cctv/events/clock.ts. */ shift: null as ShiftSnap | null, scaling: null as ScalingProfile | null, /** What this player has on the two screens of the desk, 0, 0 away from it. For replay/Tape.ts; nobody else knows. */ cams: [0, 0] as readonly [number, number] };
/** watch.rs: DESK, the 2.2 m in `drain`, the floor of the core; FUSE. */
const DESK = [0, 3.2], AT_DESK = 2.2, CORE_Y = 2;
export const FUSE = 91;
export const atDesk = (p: PlayerSnap) => !p.dead && !p.downed && p.p[1] > CORE_Y && Math.hypot(p.p[0] - DESK[0], p.p[2] - DESK[1]) < AT_DESK;
/** watch.rs and the spec. Every share of power a second. */
const DRAIN = 0.15, CCTV = 0.05, DOOR = 0.65, LIGHT = 0.35;
export const WINGS = ['A', 'B', 'C', 'D'];
/** Two or three words: they stand over the picture. */
export const CAMS = ['', 'MORGUE ENTRY', 'COLD DRAWERS', 'CREMATORIUM', 'WING A DOOR', 'ISOLATION N', 'PADDED CELLS', 'LINEN JUNCTION', 'WING B DOOR',
  'WARD AISLE', 'HYDROTHERAPY', 'BREAKER CLOSET', 'BOILER PIT', 'VAULT', 'CATWALK', 'FREEZER STAIRS', 'SUB-MORGUE DRAIN'];
/** What stands over a picture and in the legend of the map. Now and then two of them have changed places, and nothing ever says so. */
export const camLabel = (n: number): string => { const [a, b] = jude.shift?.swapped ?? [0, 0]; return CAMS[a > 0 && b > 0 ? n === a ? b : n === b ? a : n : n]; };
/** Seconds until the desk opens again, 0 = it is open. */
export const lockedFor = (): number => Math.max(0, Math.ceil(jude.shift?.locked ?? 0));
/** Alone: the lever holds by itself for a while, and two keys need not be turned at once. 0 = somebody has to help. */
export const solo = () => { const s = jude.scaling; return s?.players === 1 ? { latch: s.bulkhead_latch, keys: s.dual_key_window } : { latch: 0, keys: 0 }; };
const STAMP = ['LOCKED OUT BY BOOTH OPERATOR', 'DROPPED BULKHEAD ON PARTNER', 'IGNORED TWITCHING BODY BAG', 'AMBUSHED IN SECRET BASEMENT', 'CAMPED ON OWN CORPSE'];
/** Seconds a stamp stays on the picture. */
const STAMPED = 3.2;
/** Seconds a new job stands bright before it sinks to a quiet line. */
const NEWS = 9;
const clock = (t: number) => { const s = Math.max(0, Math.ceil(t)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
/** Where the two breaker keys of each pair are. */
const KEYS = ['WINGS C + D', 'WING A', 'WING B'];

/** The open job, with where to go. Never the code: that is on the cameras and nowhere else. */
export function job(t: TaskSnap, core: number): string {
  if (core === FUSE) return 'FUSE TO THE BOILERS';
  if (core === DRUM_ID) return 'DRUM TO THE VAULT';
  switch (t.kind) {
    case 'keys': return t.keys[0] !== t.keys[1] ? 'SECOND KEY, NOW' : `TURN BOTH KEYS: ${KEYS[t.pair] ?? KEYS[0]}`;
    case 'fuse': return 'HOLD LEVER, FETCH FUSE: WING D';
    case 'drum': return 'FETCH THE DRUM: WING D';
    case 'code': return `FLIP SWITCHES: WING B  ${t.step}/3`;
  }
}

export class WatchHud {
  readonly root = h('div', { class: 'watch', hidden: true }); gentle = false;
  /** What the two screens show, 1 to 16; 0, 0 while nobody stands at the desk. `ear`: the one that is listened to. */
  readonly cams: [number, number] = [0, 0]; ear = 0;
  /** Send `Cctv` when the choice changes. */
  onCams: (a: number, b: number) => void = () => {};
  private desk = h('div', { class: 'desk' }); private field = h('div', { class: 'field' });
  private needle = h('i'); private pct = h('b'); private drain = h('span'); private volt = h('div', { class: 'volt' }, h('div', { class: 'dial' }, this.needle), this.pct, this.drain);
  private wings = WINGS.map(w => h('span', { class: 'wing' }, w)); private screens = [h('span'), h('span')]; private dead = h('span', { class: 'dead' }); private climb = h('b', { class: 'climb' });
  private when = h('b'); private lines = [0, 1, 2, 3].map(() => h('div')); private said = ''; private news = 0; private last: WatchSnap | null = null; private dirty = false;
  private stamp = h('div', { class: 'stamp', role: 'alert', hidden: true }); private stampText = h('b'); private stampBy = h('span'); private stampT = 0;
  private at = false; private held = new Map<number, string>();

  constructor(readonly input: Input) {
    jude.cams = this.cams;
    this.desk.append(this.volt, h('div', { class: 'wings' }, ...this.wings), ...this.screens, this.dead, this.climb);
    this.field.append(this.when, ...this.lines); this.stamp.append(this.stampText, this.stampBy);
    this.root.append(this.desk, this.field, this.stamp);
    // Before anything else hears the key: at the desk Z and C turn the two small screens and do nothing else. E opens them on the whole picture (cctv/SecurityDesk).
    input.desk = c => this.key(c);
  }
  build(w: WorldInit): void {
    jude.here = w.map_id === 'st_jude'; jude.seed = w.seed; jude.shut = 0; jude.watch = null; this.held.clear(); this.clear();
    for (const t of w.interacts) { const k = /^crank_(\d)$/.exec(t.key), say = k ? `CRANK ${WINGS[+k[1]]}` : t.key === 'generator' ? 'GENERATOR' : t.key === 'lever' ? 'LEVER' : t.key === 'release' ? 'VAULT' : /^key_/.test(t.key) ? 'KEY' : ''; if (say) this.held.set(t.id, say); }
  }
  clear(): void { this.said = ''; this.news = 0; this.last = null; this.leave(); this.stampT = 0; show(this.stamp, false); show(this.root, false); }
  private leave() { this.at = false; if (this.cams[0] || this.cams[1]) { this.cams[0] = this.cams[1] = this.ear = 0; this.onCams(0, 0); } this.ear = 0; }
  /** True = the desk took the key: App and FpsController do nothing with it. */
  key(code: string): boolean {
    if (!this.at || !jude.here || this.input.view) return false;
    if (lockedFor() && (code === 'KeyZ' || code === 'KeyC')) return true;
    const c = this.cams, step = (v: number, lo: number, d: number) => lo + (v - lo + d + 8) % 8;
    if (code === 'KeyZ') { c[0] = step(c[0], 1, 1); this.ear = c[0]; }
    else if (code === 'KeyC') { c[1] = step(c[1], 9, 1); this.ear = c[1]; }
    else return false;
    this.dirty = true; this.onCams(c[0], c[1]); return true;
  }
  cue(id: number, b: Uint8Array, names: (id: number) => string): void {
    if (id !== CUE.blame || !jude.here) return; const s = STAMP[b[1]]; if (!s) return;
    text(this.stampText, s); text(this.stampBy, names(b[0]).toUpperCase()); this.stampT = STAMPED; show(this.stamp, true); show(this.root, true);
    cls(this.stamp, 'calm', this.gentle); this.stamp.classList.remove('hit'); void this.stamp.offsetWidth; this.stamp.classList.add('hit'); // the thump starts again for a second one
  }
  update(dt: number, m: MatchSnap, s: WatchSnap, me: PlayerSnap): void {
    jude.watch = s; jude.left = m.timer; show(this.root, jude.here); if (!jude.here) return;
    if (this.stampT > 0 && (this.stampT -= dt) <= 0) show(this.stamp, false);
    const alive = !me.dead && !me.downed, at = atDesk(me);
    if (at && !this.at) { this.at = true; this.cams[0] = 1; this.cams[1] = 9; this.ear = 1; this.onCams(1, 9); } else if (!at && this.at) this.leave();
    if (this.news > 0 && (this.news -= dt) <= 0) cls(this.field, 'news', false);
    if (s === this.last && at === !this.desk.hidden && !this.dirty) return; this.last = s; this.dirty = false; // ten times a second is when anything here can change
    const out = (s.flags & 1) !== 0, open = (s.flags & 4) !== 0, alone = (s.flags & 8) !== 0, lock = (s.flags & 16) !== 0, t = s.task;
    show(this.desk, at); show(this.field, true);
    if (at) {
      const shut = [0, 1, 2, 3].filter(k => jude.shut >> k & 1).length, lit = [0, 1, 2, 3].filter(k => s.lights >> k & 1).length, d = out ? 0 : (DRAIN + CCTV + DOOR * shut + LIGHT * lit) * (jude.scaling?.power_drain_mult ?? 1);
      this.needle.style.setProperty('--p', String(Math.min(1, s.power / 100))); text(this.pct, out ? 'NO POWER' : `${Math.ceil(s.power)}%`);
      text(this.drain, out ? '' : `-${d.toFixed(2)}/s  ${clock(s.power / d)}`); cls(this.volt, 'low', out || s.power < 25);
      this.wings.forEach((e, k) => { const door = jude.shut >> k & 1, lamp = s.lights >> k & 1; text(e, `${WINGS[k]}${door ? ' shut' : ''}${lamp ? ' lit' : ''}`); cls(e, 'shut', (jude.shut >> k & 1) === 1); cls(e, 'lit', lamp === 1); });
      const keys = [settings.keyName('KeyZ'), settings.keyName('KeyC')];
      this.screens.forEach((e, i) => { const n = this.cams[i]; text(e, `${keys[i]}  ${String(n).padStart(2, '0')} ${camLabel(n)}${s.cams >> (n - 1) & 1 || n > 14 ? ' NO SIGNAL' : ''}`); cls(e, 'ear', n === this.ear); });
      let dead = ''; for (let n = 1; n <= 14; n++) if (s.cams >> (n - 1) & 1) dead += ` ${n}`; text(this.dead, dead ? `NO SIGNAL:${dead}` : '');
      text(this.climb, s.breach === 1 ? 'IT CLIMBS THE DUMBWAITER' : s.breach === 2 ? 'IT IS IN THE VENT' : '');
    }
    // Away from the desk only what somebody in a dark wing needs. Nothing at all is fine.
    const say = ['', '', '', ''];
    if (!alive) { /* the dead have a text of their own up there */ }
    else if (open) say[0] = `${lock ? 'RUN' : 'REACH THE GATE'}: WING B, YARD  ${clock(m.timer)}`;
    else if (t && !out) { const by = solo(), help = t.kind === 'keys' ? by.keys ? `BOTH WITHIN ${by.keys} S` : alone ? 'HOLD IT ALONE. LOUD' : '' : t.kind === 'fuse' ? by.latch ? `LEVER HOLDS ${by.latch} S` : alone ? 'HOLD IT ALONE. LOUD' : '' : ''; say[0] = job(t, me.core); say[1] = `${t.due > 0 ? `POWER LOSS IN ${clock(t.due)}` : ''}${help ? `${t.due > 0 ? '   ' : ''}${help}` : ''}`; }
    text(this.when, open ? '' : lock ? `JOBS ${m.progress}/3` : `${jude.shift?.overtime ? 'OVERTIME' : 'HOLD UNTIL DAWN'}  ${clock(m.timer)}`); show(this.when, !open); cls(this.when, 'soon', !lock && m.timer < 30);
    const topic = open ? 'open' : t ? `${t.kind}${t.pair}` : ''; if (topic !== this.said) { this.said = topic; this.news = topic ? NEWS : 0; cls(this.field, 'news', !!topic); }
    if (!alive) { /* nor can they crank anything */ } else if (out) say[2] = s.cool > 0 ? `NO POWER. GENERATOR IN ${s.cool} S` : 'CRANK GENERATOR: BASEMENT, WING A';
    else if (s.power < 25 && !at) say[2] = `POWER ${Math.ceil(s.power)}%`;
    if (s.holds.length) say[3] = s.holds.map(o => `${this.held.get(o.id) ?? 'HOLD'} ${Math.round(o.k * 100)}%`).join('   ');
    this.lines.forEach((e, i) => { text(e, say[i]); show(e, !!say[i]); }); cls(this.lines[2], 'bad', out || s.power < 25);
  }
}
