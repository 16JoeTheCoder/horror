// What F and G would do right now, one line per key. Reviving stays where it always was, in Hud.
import type { GameEvent, InteractInit, MatchSnap, PlayerSnap } from '../../../shared/protocol';
import type { Reach } from '../fps/Reach';
import { cls, h, show, text } from './dom';
import { settings } from './Settings';

const USE: Record<InteractInit['kind'], string> = {
  note: 'Read the note', fuse: 'Take the fuse', fuse_slot: 'Put the fuse in', switch: 'Flip the switch', gate: 'Open the gate', radio: 'Listen to the radio',
  flare_box: 'Take a flare', keycard: 'Take the keycard', terminal: 'Use the terminal', campfire: 'Tend the fire', pa: 'Hold to speak over the PA', locker: 'Hide in the locker', crank: 'Hold to turn the crank',
};
/** Things with a name of their own, by key. */
const NAMED: Record<string, string> = { floodlights: 'Switch the floodlights', bell: 'Ring the bell', sluice: 'Turn the sluice wheel', parish: 'Call Dispatch', core_a: 'Put the core in', core_b: 'Put the core in', core_lift: 'Put the core in',
  morgue: 'Swipe the keycard', crest: 'Type in the code', breaker: 'Throw the breaker', lift: 'Send the cage up', blast: 'Open the blast door' };
/** A note about the bell is still a note, and the PA desk shares its key with the parish radio. */
const what = (t: InteractInit) => (t.kind !== 'note' && t.kind !== 'pa' && t.kind !== 'keycard' && NAMED[t.key]) || USE[t.kind];

/** Seconds of holding that open a crypt, and how long after its last groan the gate has slid back (survival.rs). */
const HEAVE = 6, SLIPS = 1.35;
/** Seconds the cage takes, and what its clock says while it stands. */
const CAGE = 35;
interface Line { el: HTMLElement; key: HTMLElement; say: HTMLElement }
const line = (k: string): Line => { const key = h('kbd', {}, k), say = h('span'); return { el: h('div', { hidden: true }, key, say), key, say }; };

export class Prompt {
  private f = line('F'); private g = line('G'); private b = line('B');
  readonly root = h('div', { class: 'reach', role: 'status' }, this.f.el, this.g.el, this.b.el);

  private held = false; private turns = -1; private turned = 0; private ring = 0;
  /** `interact` at a gate: once a second while somebody heaves at it, whoever it is. */
  event(e: GameEvent): void {
    if (e.kind !== 'interact' || e.what !== 'gate') return; const now = performance.now() / 1000;
    if (e.key === 'heave') { this.turns = now - this.turned < SLIPS ? this.turns + 1 : 0; this.turned = now; } else if (e.key === 'open' || e.key === 'shut') this.turns = -1;
  }
  /** How far it is, 0..1: it runs on between two groans and is back at nothing when they stop. */
  private get heaved() { if (this.turns < 0) return 0; const d = performance.now() / 1000 - this.turned; if (d > SLIPS) { this.turns = -1; return 0; } return Math.min(1, (this.turns + Math.min(1, d)) / HEAVE); }

  /** Every frame, with the answer of `reach`. An empty list hides it. match and me: what F would give to the campfire. */
  set(r: readonly Reach[], name: (id: number) => string, match?: MatchSnap, me?: PlayerSnap | null): void {
    let f = '', g = '', idle = false, stay = false, rest = false, pull = false;
    for (let i = 0; i < r.length; i++) {
      const a = r[i];
      if (a.act === 'use' && a.at.kind === 'campfire' && match && me) {
        const need = match.goal - match.progress, give = Math.min(me.scrap, need); idle = give <= 0;
        f = need <= 0 ? 'The fire is as big as it gets' : give > 0 ? `Give ${give} scrap to the fire` : `The fire wants ${need} scrap. You have none`;
      } else if (a.act === 'use' && a.at.key === 'lift' && match && (match.stage !== 'lift' || (match.timer >= 0 && match.timer < CAGE))) continue; // not yet, on its way, or been
      else if (a.act === 'use') { idle = a.missing; f = idle ? (/^core_/.test(a.at.key) ? 'Needs a fuse core' : a.at.kind === 'fuse_slot' ? 'The fuse is missing' : a.at.kind === 'terminal' ? 'It wants a keycard' : a.at.kind === 'locker' ? 'Somebody is in there' : 'Something is missing') : a.at.kind === 'pa' && me?.on_air ? 'On air. Let go to stop' : what(a.at); }
      else if (a.act === 'seat') f = a.load ? `Put ${name(a.load)} on the Mule` : a.seat === 0 ? 'Drive the Mule' : 'Get on the Mule';
      else if (a.act === 'trolley') f = a.load ? 'Put the core in the trolley' : 'Take the core out';
      else if (a.act === 'leave') { f = me?.locker ? 'Step out' : 'Get off'; rest = true; }
      else if (a.act === 'trap') f = a.set ? 'Take the bear trap' : 'Set the bear trap';
      else if (a.act === 'core') f = 'Pick up the core. It takes both hands';
      else if (a.act === 'put_core') { g = 'Put the core down'; stay = true; }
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
    const p = pull ? Math.round(this.heaved * 100) : 0; if (p !== this.ring) { this.ring = p; this.f.key.style.setProperty('--p', `${p}%`); cls(this.f.key, 'pull', p > 0); }
    show(this.g.el, !!g); if (g) { text(this.g.key, settings.keyName('KeyG')); text(this.g.say, g); cls(this.g.el, 'stay', stay); }
  }
}
