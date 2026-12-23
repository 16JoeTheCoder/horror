// CS14: the desk of St. Jude, the job that is open, and whose fault it was. Hidden in every other mode.
import type { MatchSnap, PlayerSnap, TaskSnap, WatchSnap, WorldInit } from '../../../shared/protocol';
import { CUE, DRUM_ID } from '../../../shared/protocol';
import type { Input } from '../fps/Input';
import { cls, h, show, text } from './dom';
import { settings } from './Settings';

/** What Hud, Prompt and StJudeSfx need to know of St. Jude without App passing it on. shut: blast doors by wing (bit 0 = A, 4 = vault, 5 = gate),
 *  filled in by StJudeSfx from the breakables; watch: the last WatchSnap. */
export const jude = { here: false, shut: 0, watch: null as WatchSnap | null, /** `WorldInit.seed`: whatever is made up here is the same for everybody. */ seed: 0, /** Seconds of the shift still to go. */ left: 0, /** Names of the players who are dead right now; a new list whenever it changes. */ dead: [] as readonly string[], /** What this player has on the two screens of the desk, 0, 0 away from it. For replay/Tape.ts; nobody else knows. */ cams: [0, 0] as readonly [number, number] };
/** watch.rs: DESK, the 2.2 m in `drain`, the floor of the core; FUSE. */
const DESK = [0, 3.2], AT_DESK = 2.2, CORE_Y = 2;
export const FUSE = 91;
export const atDesk = (p: PlayerSnap) => !p.dead && !p.downed && p.p[1] > CORE_Y && Math.hypot(p.p[0] - DESK[0], p.p[2] - DESK[1]) < AT_DESK;
/** watch.rs and the spec. Every share of power a second. */
const DRAIN = 0.15, CCTV = 0.05, DOOR = 0.65, LIGHT = 0.35;
export const WINGS = ['A', 'B', 'C', 'D'];
export const CAMS = ['', 'Morgue entry', 'Cold drawers', 'Crematorium', 'Wing A door', 'Isolation north', 'Padded cells', 'Linen junction', 'Wing B door',
  'Ward aisle', 'Hydrotherapy', 'Breaker closet', 'Boiler pit', 'Transformer vault', 'Catwalk', 'Freezer stairs', 'Sub-morgue drain'];
const STAMP = ['LOCKED OUT BY BOOTH OPERATOR', 'DROPPED BULKHEAD ON PARTNER', 'IGNORED TWITCHING BODY BAG', 'AMBUSHED IN SECRET BASEMENT', 'CAMPED ON OWN CORPSE'];
/** Seconds a stamp stays on the picture. */
const STAMPED = 3.2;
/** Seconds a new job stands bright before it sinks to a quiet line. */
const NEWS = 9;
const clock = (t: number) => { const s = Math.max(0, Math.ceil(t)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const KEYS = [
  'Turn both breaker keys: one in the ward breaker closet (wing C, south), one in the transformer vault (wing D, west). Within 3 s of each other.',
  'Turn both keys in the morgue (wing A, north), one at each end of the autopsy hall. Within 3 s of each other.',
  'Turn both keys in the isolation hall (wing B, east), one near the door, one far down. Within 3 s of each other.',
];

/** The open job in one plain sentence, with where to go. Never the code: that is on screen B and nowhere else. */
export function job(t: TaskSnap, core: number): string {
  if (core === FUSE) return 'Carry the fuse to the socket by the boilers. Walk up to it and it seats itself.';
  if (core === DRUM_ID) return 'Carry the drum into the transformer vault, up to its socket. It seats itself.';
  switch (t.kind) {
    case 'keys': return t.keys[0] !== t.keys[1] ? 'One key is turned. The other one, now.' : KEYS[t.pair] ?? KEYS[0];
    case 'fuse': return 'The floodlight breaker blew. One holds the lever at the vault (wing D, west), the other takes the fuse inside to the boilers.';
    case 'drum': return 'Steam in wing D. Carry the coolant drum from the boiler pit into the transformer vault. Both hands; somebody else keeps the gun up.';
    case 'code': return `Wing B cameras are dead. Flip the three switches at the far end of wing B in the order screen B shows. ${t.step} of 3 right.`;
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
    // Before anything else hears the key: at the desk Q/E and Z/C turn the screens and do nothing else.
    input.desk = c => this.key(c);
  }
  build(w: WorldInit): void {
    jude.here = w.map_id === 'st_jude'; jude.seed = w.seed; jude.shut = 0; jude.watch = null; this.held.clear(); this.clear();
    for (const t of w.interacts) { const k = /^crank_(\d)$/.exec(t.key), say = k ? `Wing ${WINGS[+k[1]]} crank` : t.key === 'generator' ? 'Generator' : t.key === 'lever' ? 'Lever' : t.key === 'release' ? 'Vault handle' : /^key_/.test(t.key) ? 'Key' : ''; if (say) this.held.set(t.id, say); }
  }
  clear(): void { this.said = ''; this.news = 0; this.last = null; this.leave(); this.stampT = 0; show(this.stamp, false); show(this.root, false); }
  private leave() { this.at = false; if (this.cams[0] || this.cams[1]) { this.cams[0] = this.cams[1] = this.ear = 0; this.onCams(0, 0); } this.ear = 0; }
  /** True = the desk took the key: App and FpsController do nothing with it. */
  key(code: string): boolean {
    if (!this.at || !jude.here) return false;
    const c = this.cams, step = (v: number, lo: number, d: number) => lo + (v - lo + d + 8) % 8;
    if (code === 'KeyQ' || code === 'KeyE') { c[0] = step(c[0], 1, code === 'KeyQ' ? -1 : 1); this.ear = c[0]; }
    else if (code === 'KeyZ' || code === 'KeyC') { c[1] = step(c[1], 9, code === 'KeyZ' ? -1 : 1); this.ear = c[1]; }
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
      const shut = [0, 1, 2, 3].filter(k => jude.shut >> k & 1).length, lit = [0, 1, 2, 3].filter(k => s.lights >> k & 1).length, d = out ? 0 : DRAIN + CCTV + DOOR * shut + LIGHT * lit;
      this.needle.style.setProperty('--p', String(Math.min(1, s.power / 100))); text(this.pct, out ? 'NO POWER' : `${Math.ceil(s.power)}%`);
      text(this.drain, out ? '' : `-${d.toFixed(2)}/s, ${clock(s.power / d)} left`); cls(this.volt, 'low', out || s.power < 25);
      this.wings.forEach((e, k) => { const door = jude.shut >> k & 1, lamp = s.lights >> k & 1; text(e, `${WINGS[k]}${door ? ' shut' : ''}${lamp ? ' lit' : ''}`); cls(e, 'shut', (jude.shut >> k & 1) === 1); cls(e, 'lit', lamp === 1); });
      const keys = [`${settings.keyName('KeyQ')} / ${settings.keyName('KeyE')}`, `${settings.keyName('KeyZ')} / ${settings.keyName('KeyC')}`];
      this.screens.forEach((e, i) => { const n = this.cams[i]; text(e, `${keys[i]}  ${String(n).padStart(2, '0')} ${CAMS[n]}${s.cams >> (n - 1) & 1 || n > 14 ? ' (static)' : ''}`); cls(e, 'ear', n === this.ear); });
      let dead = ''; for (let n = 1; n <= 14; n++) if (s.cams >> (n - 1) & 1) dead += ` ${n}`; text(this.dead, dead ? `No picture:${dead}` : '');
      text(this.climb, s.breach === 1 ? 'Something climbs the dumbwaiter' : s.breach === 2 ? 'Something is in the ceiling vent' : '');
    }
    // Away from the desk only what somebody in a dark wing needs. Nothing at all is fine.
    const say = ['', '', '', ''];
    if (!alive) { /* the dead have a text of their own up there */ }
    else if (open) say[0] = `The gate is open. Run east through wing B to the yard${lock ? ' before it shuts' : ', or stay alive until full daylight'}. ${clock(m.timer)}`;
    else if (t && !out) { say[0] = job(t, me.core); say[1] = `${t.due > 0 ? `Costs power in ${clock(t.due)}` : ''}${alone && (t.kind === 'keys' || t.kind === 'fuse') ? `${t.due > 0 ? '. ' : ''}One of you can do it alone: hold it. It is loud` : ''}`; }
    text(this.when, open ? '' : lock ? `${m.progress} of 3 jobs done, then the gate opens` : `Morning in ${clock(m.timer)}`); show(this.when, !open); cls(this.when, 'soon', !lock && m.timer < 30);
    const topic = open ? 'open' : t ? `${t.kind}${t.pair}` : ''; if (topic !== this.said) { this.said = topic; this.news = topic ? NEWS : 0; cls(this.field, 'news', !!topic); }
    if (!alive) { /* nor can they crank anything */ } else if (out) say[2] = s.cool > 0 ? `No power. The generator can be cranked in ${s.cool} s` : 'No power. Crank the generator in the basement, down the freezer stairs in wing A';
    else if (s.power < 25 && !at) say[2] = `Power ${Math.ceil(s.power)}%`;
    if (s.holds.length) say[3] = s.holds.map(o => `${this.held.get(o.id) ?? 'Held'} ${Math.round(o.k * 100)}%`).join('   ');
    this.lines.forEach((e, i) => { text(e, say[i]); show(e, !!say[i]); }); cls(this.lines[2], 'bad', out || s.power < 25);
  }
}
