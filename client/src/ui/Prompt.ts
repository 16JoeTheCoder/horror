// What F and G would do right now, one line per key. Reviving stays where it always was, in Hud.
import type { GameEvent, InteractInit, MatchSnap, PlayerSnap } from '../../../shared/protocol';
import type { Reach } from '../fps/Reach';
import { DRUM_ID } from '../../../shared/protocol';
import { cls, h, show, text } from './dom';
import { settings } from './Settings';
import { FUSE, WINGS, jude } from './Watch';

const USE: Record<InteractInit['kind'], string> = {
  note: 'Read the note', fuse: 'Take the fuse', fuse_slot: 'Put the fuse in', switch: 'Flip the switch', gate: 'Open the gate', radio: 'Listen to the radio',
  flare_box: 'Take a flare', keycard: 'Take the keycard', terminal: 'Use the terminal', campfire: 'Tend the fire', pa: 'Hold to speak over the PA', locker: 'Hide in the locker', crank: 'Hold to turn the crank', console: 'Look through the cameras', pole: 'Hold to repair the camera',
};
/** Things with a name of their own, by key. */
const NAMED: Record<string, string> = { floodlights: 'Switch the floodlights', bell: 'Ring the bell', sluice: 'Turn the sluice wheel', parish: 'Call Dispatch', core_a: 'Put the core in', core_b: 'Put the core in', core_lift: 'Put the core in',
  morgue: 'Swipe the keycard', crest: 'Type in the code', breaker: 'Throw the breaker', lift: 'Send the cage up', blast: 'Open the blast door' };
/** A note about the bell is still a note, and the PA desk shares its key with the parish radio. */
const what = (t: InteractInit) => (t.kind !== 'note' && t.kind !== 'pa' && t.kind !== 'keycard' && NAMED[t.key]) || USE[t.kind];

/** St. Jude: what F does there now. idle = nothing at all, and why. hold = it fills a ring (`WatchSnap.holds`). One object, reused. */
const now = { say: '', idle: false, hold: false };
const LEVERS = ['Right', 'Middle', 'Left'];
function ward(key: string): typeof now | null {
  const s = jude.watch; if (!jude.here || !s) return null; const m = /^(?:([a-z]+)_)?(?:(\d)_)?([a-z]+|\d)$/.exec(key); if (!m) return null;
  const what = m[1] ?? m[3], n = m[1] ? Number(m[3]) : 0, out = (s.flags & 1) !== 0, alone = (s.flags & 8) !== 0, shut = (jude.shut >> n & 1) === 1, t = s.task; now.idle = now.hold = false;
  const no = (why: string) => { now.say = why; now.idle = true; return now; }, hold = (say: string) => { now.say = say; now.hold = true; return now; }, press = (say: string) => { now.say = say; return now; };
  switch (what) {
    case 'door': return out ? no('No power. The door stays open') : press(`${shut ? 'Open' : 'Shut'} the door of wing ${WINGS[n]}`);
    case 'light': return out ? no('No power') : t?.kind === 'fuse' ? no('Blown. It wants a fuse') : press(`Floodlight ${s.lights >> n & 1 ? 'off' : 'on'}, wing ${WINGS[n]}`);
    case 'valve': return !(s.flags & 2) ? no('The pressure is low') : s.valves >> n & 1 ? no('Shut. The other one is still open') : press('Shut the steam valve');
    case 'key': return t?.kind !== 'keys' || t.pair !== Number(m[2]) ? no('This breaker holds') : t.keys[n] ? no('Turned. The other one, now') : alone ? hold('Hold to turn both by yourself. It is loud') : press('Turn the key');
    case 'code': return t?.kind !== 'code' ? no('This panel is fine') : press(`Throw the ${LEVERS[n].toLowerCase()} switch`);
    case 'crank': return shut ? hold(`Hold to crank wing ${WINGS[n]} open. It is loud`) : no('The door is open');
    case 'lever': return hold(alone ? 'Hold until the gate stays up. It is loud' : 'Hold the gate up. Let go and it falls');
    case 'release': return jude.shut >> 4 & 1 ? hold('Hold to force the gate from inside') : no('The gate is up');
    case 'phone': return press(s.ring ? 'Pick up the phone' : '');
    case 'generator': return !out ? no('There is power') : s.cool > 0 ? no(`Too hot to crank. ${s.cool} s`) : hold('Hold to crank the generator. It is loud');
    default: return null;
  }
}
/** Seconds of holding that open a crypt, and how long after its last groan the gate has slid back (survival.rs). */
const HEAVE = 6, SLIPS = 1.35;
/** Seconds the cage takes, and what its clock says while it stands. */
const CAGE = 35;
interface Line { el: HTMLElement; key: HTMLElement; say: HTMLElement }
const line = (k: string): Line => { const key = h('kbd', {}, k), say = h('span'); return { el: h('div', { hidden: true }, key, say), key, say }; };

export class Prompt {
  private f = line('F'); private g = line('G'); private b = line('B');
  readonly root = h('div', { class: 'reach', role: 'status' }, this.f.el, this.g.el, this.b.el);

  private held = false; private turns = -1; private turned = 0; private ring = 0; private shown = 0;
  /** `interact` at a gate: once a second while somebody heaves at it, whoever it is. */
  event(e: GameEvent): void {
    if (e.kind !== 'interact' || e.what !== 'gate') return; const now = performance.now() / 1000;
    if (e.key === 'heave') { this.turns = now - this.turned < SLIPS ? this.turns + 1 : 0; this.turned = now; } else if (e.key === 'open' || e.key === 'shut') this.turns = -1;
  }
  /** How far it is, 0..1: it runs on between two groans and is back at nothing when they stop. */
  private get heaved() { if (this.turns < 0) return 0; const d = performance.now() / 1000 - this.turned; if (d > SLIPS) { this.turns = -1; return 0; } return Math.min(1, (this.turns + Math.min(1, d)) / HEAVE); }

  /** Every frame, with the answer of `reach`. An empty list hides it. match and me: what F would give to the campfire. */
  set(r: readonly Reach[], name: (id: number) => string, match?: MatchSnap, me?: PlayerSnap | null): void {
    let f = '', g = '', idle = false, stay = false, rest = false, pull = false, hold = -1;
    let at: typeof now | null; for (let i = 0; i < r.length; i++) {
      const a = r[i];
      if (a.act === 'use' && a.at.kind === 'campfire' && match && me) {
        const need = match.goal - match.progress, give = Math.min(me.scrap, need); idle = give <= 0;
        f = need <= 0 ? 'The fire is as big as it gets' : give > 0 ? `Give ${give} scrap to the fire` : `The fire wants ${need} scrap. You have none`;
      } else if (a.act === 'use' && a.at.key === 'lift' && match && (match.stage !== 'lift' || (match.timer >= 0 && match.timer < CAGE))) continue; // not yet, on its way, or been
      else if (a.act === 'use' && (at = ward(a.at.key))) { f = at.say; idle = at.idle; if (at.hold) { hold = 0; for (const o of jude.watch!.holds) if (o.id === a.at.id) hold = o.k; } }
      else if (a.act === 'use') { idle = a.missing; f = idle ? (/^core_/.test(a.at.key) ? 'Needs a fuse core' : a.at.kind === 'fuse_slot' ? 'The fuse is missing' : a.at.kind === 'terminal' ? 'It wants a keycard' : a.at.kind === 'locker' ? 'Somebody is in there' : 'Something is missing') : a.at.kind === 'pa' && me?.on_air ? 'On air. Let go to stop' : what(a.at); }
      else if (a.act === 'seat') f = a.load ? `Put ${name(a.load)} on the Mule` : a.seat === 0 ? 'Drive the Mule' : 'Get on the Mule';
      else if (a.act === 'trolley') f = a.load ? 'Put the core in the trolley' : 'Take the core out';
      else if (a.act === 'leave') { f = me?.locker ? 'Step out' : 'Get off'; rest = true; }
      else if (a.act === 'trap') f = a.set ? 'Take the bear trap' : 'Set the bear trap';
      else if (a.act === 'core') f = a.id === FUSE ? 'Pull the fuse' : a.id === DRUM_ID ? 'Lift the drum. It takes both hands' : 'Pick up the core. It takes both hands';
      else if (a.act === 'put_core') { g = me?.core === FUSE ? 'Put the fuse down' : me?.core === DRUM_ID ? 'Put the drum down' : 'Put the core down'; stay = true; }
      else if (a.act === 'wheel') { g = 'Take the wheel'; stay = true; }
      else if (a.act === 'lay') { g = a.left > 1 ? `Lay a bear trap (${a.left})` : 'Lay a bear trap'; stay = true; }
      else if (a.act === 'door') f = a.open ? 'Shut the door' : 'Open the door';
      else if (a.act === 'heave') { pull = true; f = this.turns >= 0 ? 'Keep pulling' : a.alone ? 'Nobody else is left. Hold to force the gate' : 'Hold to force the gate'; }
      else if (a.act === 'carry') g = `Carry ${name(a.id)}`;
      else if (a.act === 'drop') { g = `Put ${name(a.id)} down`; stay = true; }
      else if (a.act === 'climb') { g = 'Climb down'; stay = true; }
    }
    // In a locker there is one thing left to do. It is said until you have done it.
    const hid = !!me?.locker && !me.dead && !me.downed; if (hid && me.holding) this.held = true; const tell = hid && !this.held; show(this.b.el, tell); if (tell) { text(this.b.key, settings.keyName('KeyB')); text(this.b.say, 'Hold your breath'); }
    show(this.f.el, !!f); if (f) { text(this.f.key, settings.keyName('KeyF')); text(this.f.say, f); show(this.f.key, !idle); cls(this.f.el, 'idle', idle); cls(this.f.el, 'stay', rest); }
    // Ten answers a second are too few for a ring: it runs after them.
    this.shown = hold > 0 ? Math.abs(hold - this.shown) > 0.3 ? hold : this.shown + (hold - this.shown) * 0.22 : 0;
    const p = pull ? Math.round(this.heaved * 100) : Math.round(this.shown * 100); if (p !== this.ring) { this.ring = p; this.f.key.style.setProperty('--p', `${p}%`); } cls(this.f.key, 'pull', p > 0 || hold >= 0);
    show(this.g.el, !!g); if (g) { text(this.g.key, settings.keyName('KeyG')); text(this.g.say, g); cls(this.g.el, 'stay', stay); }
  }
}
