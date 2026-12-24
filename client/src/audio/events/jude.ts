// The house at night: what stands behind a door and holds it, beds that ring for a nurse, a lift nobody called, knuckles on the gate,
// and the drill that opens every door there is.
import { DRILL_WARN } from '../../../../shared/pacing';
import type { Vec3 } from '../../../../shared/protocol';
import type { Make } from '../../horror/events/types';
import { type Synth, filter, shaper } from '../Synth';
import { bar } from './company';
import { Outlet } from './outlet';

const r = Math.random;
/** Old wood that is pushed and does not go: it lets go of itself in small jerks, faster and higher. from = seconds in. */
function strain(s: Synth, o: AudioNode, sec: number, vol: number, delay = 0) {
  const c = s.ctx, wood = c.createGain(); for (const [hz, q, v] of [[232, 9, 1], [418, 11, 0.8], [735, 12, 0.5]]) { const f = filter(c, 'bandpass', hz * (0.94 + r() * 0.12), q), g = c.createGain(); g.gain.value = v; wood.connect(f).connect(g).connect(o); }
  let t = 0; while (t < sec) { const k = t / sec; s.burst(wood, 'bandpass', 420 + 500 * k, 300, 0.02, vol * (1.6 + 1.6 * Math.sin(Math.PI * k)), 0.7, { delay: delay + t }); t += (0.034 - 0.02 * k) * (0.7 + r() * 0.6); }
}
/** A leaf thrown shut with something heavy on it. */
function slam(s: Synth, o: AudioNode, delay: number) {
  s.burst(o, 'lowpass', 1500, 95, 0.2, 1.5, 0.8, { delay, hold: 0.012 }); s.tone(o, 'sine', 96, 38, 0.42, 1.3, { delay, hold: 0.02 }); for (const [hz, v] of [[143, 0.5], [226, 0.42], [371, 0.3]]) s.tone(o, 'triangle', hz, hz * 0.93, 0.26, v, { delay }); s.burst(o, 'bandpass', 2700, 1700, 0.03, 0.8, 4, { delay: delay + 0.012 }); s.ticks(o, 6, 0.25, 1400, 3400, 0.3, 6, delay + 0.05);
}
function knocks(s: Synth, o: AudioNode) { // flat of the fist on two storeys of steel. Whoever it is has time
  for (const [t, v] of [[0, 0.8], [0.74, 0.9], [1.62, 1.1]]) { s.tone(o, 'sine', 78, 43, 0.75, 1.3 * v, { delay: t, hold: 0.02 }); s.burst(o, 'lowpass', 640, 90, 0.16, 1.1 * v, 0.8, { delay: t }); for (const [hz, k, len] of [[117, 0.5, 1.1], [193, 0.34, 0.9], [311, 0.2, 0.6], [527, 0.1, 0.35]]) s.tone(o, 'triangle', hz, hz * 0.99, len, k * v, { delay: t }); }
}
/** One turn of the siren: up, held, and off. */
function whoop(s: Synth, o: AudioNode, delay: number, v = 1) { for (const [k, vol] of [[1, 0.42], [1.006, 0.3], [2, 0.12]]) s.tone(o, 'sawtooth', 420 * k, 930 * k, 0.95, vol * v, { delay, attack: 0.04, hold: 0.82 }); }

export const make: Make = stage => {
  const out = new Outlet(stage); let ring: GainNode | null = null, drill: GainNode | null = null;
  const siren = (sec: number): { g: GainNode; into: AudioNode } => { const c = stage.sfx.ctx, g = out.at(null, 0.17, sec), into = filter(c, 'bandpass', 1150, 0.7); into.connect(shaper(c, 0.25)).connect(filter(c, 'highpass', 90, 0.7)).connect(g); return { g, into }; };
  return {
    clear() { out.clear(); ring = drill = null; },
    event(e) {
      if (e.kind !== 'door_hold' && e.kind !== 'shift') return; if (!out.on) return; const s = stage.sfx.synth;
      if (e.kind === 'door_hold') {
        const d = stage.world?.breakables.find(b => b.id === e.door); if (!d) return; const p: Vec3 = [d.p[0], d.p[1] + 0.2, d.p[2]];
        if (e.cracked) { const g = out.at(p, 0.6, 1.9, 7); strain(s, g, 0.55, 0.8); s.burst(g, 'bandpass', 700, 380, 0.4, 0.3, 2, { delay: 0.35, attack: 0.15 }); slam(s, g, 0.72); } // it gave, there was air from the other side, and it was put back
        else if (e.need > 0) { const g = out.at(p, 0.55, 2, 5); s.burst(g, 'lowpass', 500, 110, 0.12, 1, 0.8); s.tone(g, 'sine', 88, 50, 0.16, 0.8); strain(s, g, 1.2, 0.7, 0.08); }
        else { const g = out.at(p, 1, 2, 5); strain(s, g, 0.9, 0.6); s.burst(g, 'bandpass', 900, 500, 0.7, 0.2, 1.2, { delay: 0.2, attack: 0.3 }); s.burst(g, 'lowpass', 420, 120, 0.14, 0.7, 0.8, { delay: 1 }); } // nobody is holding it now. The door swings by itself
        return;
      }
      switch (e.what) {
        case 'call': { // a buzzer under a pillow, three times three, until somebody answers
          out.cut(ring); const g = ring = out.at(e.p, 0.42, 11, 7); for (let k = 0; k < 3; k++) for (let i = 0; i < 3; i++) { const delay = k * 3.6 + i * 0.42; s.tone(g, 'square', 196, 194, 0.27, 0.34, { delay, hold: 0.24 }); s.tone(g, 'sawtooth', 392, 390, 0.27, 0.2, { delay, hold: 0.24 }); s.burst(g, 'bandpass', 1900, 1900, 0.26, 0.2, 2.5, { delay, hold: 0.22 }); } break;
        }
        case 'answered': { out.cut(ring); ring = null; const g = out.at(e.p, 0.9, 2.2, 5); s.burst(g, 'bandpass', 1700, 1100, 0.03, 1, 2); s.burst(g, 'bandpass', 1900, 1700, 1.6, 0.16, 0.8, { delay: 0.04, hold: 1.2 }); s.burst(g, 'bandpass', 620, 480, 0.9, 0.5, 4, { delay: 0.4, attack: 0.35 }); s.burst(g, 'bandpass', 1300, 700, 0.03, 0.8, 2, { delay: 1.7 }); break; } // the line is open. Somebody is breathing on it
        case 'ding': { const g = out.at(e.p, 0.6, 4.5, 9); for (const [k, v, len] of [[1, 0.6, 2.6], [2.0, 0.22, 1.7], [2.76, 0.26, 1.2], [5.4, 0.12, 0.5]]) s.tone(g, 'sine', 1174.7 * k, 1174.7 * k, len, v, { attack: 0.002 }); s.burst(g, 'highpass', 5000, 3500, 0.015, 0.4); s.burst(g, 'bandpass', 240, 300, 1.9, 0.5, 2, { delay: 0.9, attack: 0.25, hold: 1.1 }); s.ticks(g, 9, 1.7, 700, 1900, 0.2, 7, 1); s.burst(g, 'lowpass', 500, 110, 0.14, 0.9, 0.8, { delay: 2.9 }); break; }
        case 'sent': { const g = out.at(e.p, 0.6, 5.5, 8); s.burst(g, 'bandpass', 300, 240, 1.1, 0.5, 2, { attack: 0.15, hold: 0.7 }); s.burst(g, 'lowpass', 700, 100, 0.2, 1.2, 0.8, { delay: 1.15 }); s.tone(g, 'sine', 84, 44, 0.3, 1, { delay: 1.15 }); s.tone(g, 'sawtooth', 52, 38, 3.4, 0.34, { delay: 1.5, attack: 0.5, hold: 1.2 }); s.burst(g, 'bandpass', 180, 110, 3.4, 0.7, 1.4, { delay: 1.5, attack: 0.5, hold: 1 }); break; } // away with it, down
        case 'knock': knocks(s, out.at(e.p, 0.65, 3.3, 11)); break;
        case 'drill': { // three turns to tell you, then one every ten seconds until it happens
          out.cut(drill); const n = DRILL_WARN, { g, into } = siren(n + 1); drill = g; for (let i = 0; i < 3; i++) whoop(s, into, i * 1.15); for (let t = 10; t < n - 4; t += 10) whoop(s, into, t, 0.6); break;
        }
        case 'doors': { // every lock in the house lets go in the same second
          out.cut(drill); const { g, into } = siren(5.5); drill = g; for (let i = 0; i < 4; i++) whoop(s, into, 0.5 + i * 1.15); const h = out.at(null, 0.4, 2); for (const t of [0, 0.07, 0.16, 0.31]) { s.burst(h, 'lowpass', 900 - t * 1400, 110, 0.14, 0.9 - t, 0.8, { delay: t }); s.tone(h, 'sine', 105, 52, 0.2, 0.7 - t, { delay: t }); s.burst(h, 'bandpass', 2300, 1500, 0.025, 0.5 - t, 4, { delay: t }); } bar(s, h, 587.33, 0.4, 0.12); break;
        }
        default: // the desk and the vote: company.ts
      }
    },
  };
};
