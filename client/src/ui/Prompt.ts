// What F and G would do right now, one line per key. Reviving stays where it always was, in Hud.
import type { InteractInit } from '../../../shared/protocol';
import type { Reach } from '../fps/Reach';
import { cls, h, show, text } from './dom';

const USE: Record<InteractInit['kind'], string> = {
  note: 'Read the note', fuse: 'Take the fuse', fuse_slot: 'Put the fuse in', switch: 'Flip the switch', gate: 'Open the gate', radio: 'Listen to the radio',
  flare_box: 'Take a flare', keycard: 'Take the keycard', terminal: 'Use the terminal', campfire: 'Tend the fire',
};
const what = (t: InteractInit) => t.kind === 'switch' && t.key === 'floodlights' ? 'Switch the floodlights' : USE[t.kind];

interface Line { el: HTMLElement; key: HTMLElement; say: HTMLElement }
const line = (k: string): Line => { const key = h('kbd', {}, k), say = h('span'); return { el: h('div', { hidden: true }, key, say), key, say }; };

export class Prompt {
  private f = line('F'); private g = line('G');
  readonly root = h('div', { class: 'reach', role: 'status' }, this.f.el, this.g.el);

  /** Every frame, with the answer of `reach`. An empty list hides it. */
  set(r: readonly Reach[], name: (id: number) => string): void {
    let f = '', g = '', idle = false, stay = false;
    for (let i = 0; i < r.length; i++) {
      const a = r[i];
      if (a.act === 'use') { idle = a.missing; f = idle ? (a.at.kind === 'fuse_slot' ? 'The fuse is missing' : 'Something is missing') : what(a.at); }
      else if (a.act === 'door') f = a.open ? 'Shut the door' : 'Open the door';
      else if (a.act === 'carry') g = `Carry ${name(a.id)}`;
      else if (a.act === 'drop') { g = `Put ${name(a.id)} down`; stay = true; }
      else if (a.act === 'climb') { g = 'Climb down'; stay = true; }
    }
    show(this.f.el, !!f); if (f) { text(this.f.say, f); show(this.f.key, !idle); cls(this.f.el, 'idle', idle); }
    show(this.g.el, !!g); if (g) { text(this.g.say, g); cls(this.g.el, 'stay', stay); }
  }
}
