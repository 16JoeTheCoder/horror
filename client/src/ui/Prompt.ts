// What F and G would do right now, one line per key. Reviving stays where it always was, in Hud.
import type { GameEvent, InteractInit, MatchSnap, PlayerSnap, PoleSnap, RedlineSnap } from '../../../shared/protocol';
import type { Reach } from '../fps/Reach';
import { DRUM_ID } from '../../../shared/protocol';
import { cls, h, show, text } from './dom';
import { settings } from './Settings';
import { FUSE, WINGS, jude, lockedFor, solo } from './Watch';

const USE: Record<InteractInit['kind'], string> = {
  note: 'Read the note', fuse: 'Take the fuse', fuse_slot: 'Put fuse in', switch: 'Flip the switch', gate: 'Open the gate', radio: 'Use the radio',
  flare_box: 'Take a flare', keycard: 'Take the keycard', terminal: 'Use the terminal', campfire: 'Tend the fire', pa: 'Hold to speak', locker: 'Hide inside', crank: 'Hold to crank', console: 'Open the cameras', pole: 'Hold to repair',
  duck: 'Squeeze the duck', cushion: 'Sit on it', fish: 'Poke the fish', red_button: 'Press it', bed: 'Answer the call', lift_button: 'Send it down', mg: 'Man the gun', med: 'Hold: clean the wound', ammo_crate: 'Hold: take ammunition', flood_switch: 'Floodlight', claymore_switch: 'Arm the claymore',
};
/** Things with a name of their own, by key. */
const NAMED: Record<string, string> = { floodlights: 'Switch the floodlights', bell: 'Ring the bell', sluice: 'Turn the wheel', parish: 'Call Dispatch', core_a: 'Put core in', core_b: 'Put core in', core_lift: 'Put core in',
  morgue: 'Swipe the keycard', crest: 'Type the code', breaker: 'Throw the breaker', lift: 'Send the cage up', blast: 'Open the blast door' };
/** A note about the bell is still a note, and the PA desk shares its key with the parish radio. */
const what = (t: InteractInit) => (t.kind !== 'note' && t.kind !== 'pa' && t.kind !== 'keycard' && NAMED[t.key]) || USE[t.kind];

/** St. Jude: what F does there now. idle = nothing at all, and why. hold = it fills a ring (`WatchSnap.holds`). One object, reused. */
const now = { say: '', idle: false, hold: false };
/** `code_0` hangs furthest right. */
export const LEVERS = ['Right', 'Middle', 'Left'];
function ward(key: string): typeof now | null {
  const s = jude.watch; if (!jude.here || !s) return null; const m = /^(?:([a-z]+)_)?(?:(\d)_)?([a-z]+|\d)$/.exec(key); if (!m) return null;
  const what = m[1] ?? m[3], n = m[1] ? Number(m[3]) : 0, out = (s.flags & 1) !== 0, alone = (s.flags & 8) !== 0, shut = (jude.shut >> n & 1) === 1, t = s.task; now.idle = now.hold = false;
  const no = (why: string) => { now.say = why; now.idle = true; return now; }, hold = (say: string) => { now.say = say; now.hold = true; return now; }, press = (say: string) => { now.say = say; return now; };
  const by = solo(), shutdown = lockedFor(); if (shutdown && (what === 'door' || what === 'light')) return no(`Desk is locked. ${shutdown} s`);
  switch (what) {
    case 'door': return out ? no('No power') : press(`${shut ? 'Open' : 'Shut'} wing ${WINGS[n]}`);
    case 'light': return out ? no('No power') : t?.kind === 'fuse' ? no('Needs a fuse') : press(`Wing ${WINGS[n]} light ${s.lights >> n & 1 ? 'off' : 'on'}`);
    case 'valve': return !(s.flags & 2) ? no('Pressure is low') : s.valves >> n & 1 ? no('Now the other one') : press('Shut the valve');
    case 'key': return t?.kind !== 'keys' || t.pair !== Number(m[2]) ? no('Nothing to do') : t.keys[n] ? no(by.keys ? 'Now the other key' : 'The other key, now') : by.keys ? press(t.keys[1 - n] ? 'Turn the key' : `Turn the key. ${by.keys} s for the other`) : alone ? hold('Hold both. Loud') : press('Turn the key');
    case 'code': return t?.kind !== 'code' ? no('Nothing to do') : press(`${LEVERS[n]} switch`);
    case 'crank': return shut ? hold(`Crank wing ${WINGS[n]}. Loud`) : no('Door is open');
    case 'lever': return hold(by.latch ? `Hold. Then open for ${by.latch} s` : alone ? 'Hold until it locks' : 'Keep holding the gate');
    case 'release': return jude.shut >> 4 & 1 ? hold('Hold to force gate') : no('Gate is up');
    case 'phone': return press(s.ring ? 'Answer the phone' : '');
    case 'generator': return !out ? no('Power is on') : s.cool > 0 ? no(`Too hot. ${s.cool} s`) : hold('Hold to crank. Loud');
    default: return null;
  }
}
/** Seconds of holding that open a crypt, and how long after its last groan the gate has slid back (survival.rs). */
const HEAVE = 6, SLIPS = 1.35;
/** Seconds the cage takes, and what its clock says while it stands. */
const CAGE = 35;
interface Line { el: HTMLElement; key: HTMLElement; say: HTMLElement }
const line = (k: string): Line => { const key = h('kbd', {}, k), say = h('span'); return { el: h('div', { hidden: true }, key, say), key, say }; };

/** What F does at the hardware of Sector-9 (CS17), and why not. hold -1 = one press. */
function sector(t: InteractInit, r: RedlineSnap, me?: PlayerSnap | null): { say: string; idle: boolean; hold: number } | null {
  const zone = Number(t.key.split('_')[1]), g = r.gear[zone], q = r.squad.find(s => s.id === me?.id); if (!g || !q || !me) return null;
  const say = (say: string, idle = false, hold = -1) => ({ say, idle, hold }), wait = (what: string, sec: number) => say(`${what} in ${Math.ceil(sec)} s`, true);
  switch (t.kind) {
    case 'mg': { const m = r.mgs.find(m => m.zone === zone); return m?.operator ? say('Somebody has the gun', true) : say('Man the gun'); }
    case 'med': return g.med_cd > 0 ? wait('Med station', g.med_cd) : q.infected > 0 ? say('Hold: burn the bite out', false, q.hold) : me.hp < 100 ? say('Hold: patch up', false, q.hold) : say('You are clean', true);
    case 'ammo_crate': return q.ammo_cd > 0 ? wait('Ammunition', q.ammo_cd) : say('Hold: take ammunition', false, q.hold);
    case 'flood_switch': return g.flood > 0 ? say(`Floodlight ${Math.ceil(g.flood)} s`, true) : g.flood_cd > 0 ? wait('Floodlight', g.flood_cd) : say('Floodlight');
    case 'claymore_switch': return g.armed ? say('Claymore is armed', true) : g.clay_cd > 0 ? wait('Claymore', g.clay_cd) : say('Arm the claymore');
    default: return null;
  }
}

export class Prompt {
  private f = line('F'); private g = line('G'); private b = line('B');
  readonly root = h('div', { class: 'reach', role: 'status' }, this.f.el, this.g.el, this.b.el);

  /** The last list of poles there was: the server leaves it out while nothing changes. */
  private poles: readonly PoleSnap[] = [];
  private held = false; private turns = -1; private turned = 0; private ring = 0; private shown = 0;
  /** `interact` at a gate: once a second while somebody heaves at it, whoever it is. */
  event(e: GameEvent): void {
    if (e.kind !== 'interact' || e.what !== 'gate') return; const now = performance.now() / 1000;
    if (e.key === 'heave') { this.turns = now - this.turned < SLIPS ? this.turns + 1 : 0; this.turned = now; } else if (e.key === 'open' || e.key === 'shut') this.turns = -1;
  }
  /** How far it is, 0..1: it runs on between two groans and is back at nothing when they stop. */
  private get heaved() { if (this.turns < 0) return 0; const d = performance.now() / 1000 - this.turned; if (d > SLIPS) { this.turns = -1; return 0; } return Math.min(1, (this.turns + Math.min(1, d)) / HEAVE); }

  /** CS17: a bitten friend in reach of the own syringe, by name. */
  cure = '';
  /** Every frame, with the answer of `reach`. An empty list hides it. match and me: what F would give to the campfire. */
  set(r: readonly Reach[], name: (id: number) => string, match?: MatchSnap, me?: PlayerSnap | null): void {
    let f = '', g = '', key = 'KeyF', idle = false, stay = false, rest = false, pull = false, hold = -1;
    if (match?.poles) this.poles = match.poles; let at: typeof now | null, at9: ReturnType<typeof sector>; if (this.cure) { f = `Hold: syringe for ${this.cure}`; hold = match?.redline?.squad.find(q => q.id === me?.id)?.hold ?? 0; } for (let i = 0; i < r.length; i++) {
      const a = r[i];
      if (a.act === 'use' && a.at.kind === 'campfire' && match && me) {
        const need = match.goal - match.progress, give = Math.min(me.scrap, need); idle = give <= 0;
        f = need <= 0 ? 'Fire is full' : give > 0 ? `Feed fire: ${give} scrap` : `Needs ${need} scrap`;
      } else if (a.act === 'use' && a.at.key === 'lift' && match && (match.stage !== 'lift' || (match.timer >= 0 && match.timer < CAGE))) continue; // not yet, on its way, or been
      else if (a.act === 'use' && a.at.kind === 'console') { const s = lockedFor(); idle = s > 0; f = s ? `Desk is locked. ${s} s` : USE.console; key = 'KeyE'; } // the desk is not the server's
      else if (a.act === 'use' && match?.redline && (at9 = sector(a.at, match.redline, me))) { f = at9.say; idle = at9.idle; hold = at9.hold; }
      else if (a.act === 'use' && a.at.kind === 'pole') { const p = this.poles.find(o => a.at.key === `pole_${o.id}`); if (p?.sabotaged) { f = USE.pole; hold = p.fix; } }
      else if (a.act === 'use' && a.at.kind === 'bed') { const s = jude.shift; if (s && s.bed > 0 && a.at.key === `bed_${s.bed}`) f = `Answer bed ${s.bed}`; }
      else if (a.act === 'use' && a.at.kind === 'lift_button') { const s = jude.shift; if (s && s.lift > 0 && s.lift_door > 0 && s.lift_load !== 'empty') f = USE.lift_button; }
      else if (a.act === 'use' && (at = ward(a.at.key))) { f = at.say; idle = at.idle; if (at.hold) { hold = 0; for (const o of jude.watch!.holds) if (o.id === a.at.id) hold = o.k; } }
      else if (a.act === 'use') { idle = a.missing; f = idle ? (/^core_/.test(a.at.key) ? 'Needs a fuse core' : a.at.kind === 'fuse_slot' ? 'Needs a fuse' : a.at.kind === 'terminal' ? 'Needs a keycard' : a.at.kind === 'locker' ? 'Somebody is inside' : 'Something is missing') : a.at.kind === 'pa' && me?.on_air ? 'On air' : what(a.at); }
      else if (a.act === 'seat') f = a.load ? `Load ${name(a.load)}` : a.seat === 0 ? 'Drive' : 'Get on';
      else if (a.act === 'trolley') f = a.load ? 'Load the core' : 'Take the core';
      else if (a.act === 'leave') { f = me?.locker ? 'Step out' : 'Get off'; rest = true; }
      else if (a.act === 'trap') f = a.set ? 'Take the trap' : 'Set the trap';
      else if (a.act === 'core') f = a.id === FUSE ? 'Pull the fuse' : a.id === DRUM_ID ? 'Lift the drum' : 'Lift the core';
      else if (a.act === 'put_core') { g = me?.core === FUSE ? 'Put the fuse down' : me?.core === DRUM_ID ? 'Put the drum down' : 'Put the core down'; stay = true; }
      else if (a.act === 'wheel') { g = 'Take the wheel'; stay = true; }
      else if (a.act === 'lay') { g = a.left > 1 ? `Lay a trap (${a.left})` : 'Lay a trap'; stay = true; }
      else if (a.act === 'door') f = a.open ? 'Shut the door' : 'Open the door';
      else if (a.act === 'heave') { pull = true; f = this.turns >= 0 ? 'Keep pulling' : a.alone ? 'Hold to break out' : 'Hold to force gate'; }
      else if (a.act === 'carry') g = `Carry ${name(a.id)}`;
      else if (a.act === 'drop') { g = `Put ${name(a.id)} down`; stay = true; }
      else if (a.act === 'climb') { g = 'Climb down'; stay = true; }
    }
    // In a locker there is one thing left to do. It is said until you have done it.
    const hid = !!me?.locker && !me.dead && !me.downed; if (hid && me.holding) this.held = true; const tell = hid && !this.held; show(this.b.el, tell); if (tell) { text(this.b.key, settings.keyName('KeyB')); text(this.b.say, 'Hold your breath'); }
    show(this.f.el, !!f); if (f) { text(this.f.key, settings.keyName(key)); text(this.f.say, f); show(this.f.key, !idle); cls(this.f.el, 'idle', idle); cls(this.f.el, 'stay', rest); }
    // Ten answers a second are too few for a ring: it runs after them.
    this.shown = hold > 0 ? Math.abs(hold - this.shown) > 0.3 ? hold : this.shown + (hold - this.shown) * 0.22 : 0;
    const p = pull ? Math.round(this.heaved * 100) : Math.round(this.shown * 100); if (p !== this.ring) { this.ring = p; this.f.key.style.setProperty('--p', `${p}%`); } cls(this.f.key, 'pull', p > 0 || hold >= 0);
    show(this.g.el, !!g); if (g) { text(this.g.key, settings.keyName('KeyG')); text(this.g.say, g); cls(this.g.el, 'stay', stay); }
  }
}
