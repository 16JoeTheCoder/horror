// The company speaks. A chime, a voice that was never in a throat, and all the small sounds of a well run night: the change at the desk,
// the vote, the hours nobody pays for, and a red button that thanks you.
import { HANDOVER_WARN, PA_LINES } from '../../../../shared/pacing';
import type { Vec3 } from '../../../../shared/protocol';
import type { Make } from '../../horror/events/types';
import { type Speaker, speak } from '../Speech';
import { tannoy } from '../Speakers';
import { type Synth, filter } from '../Synth';
import { Outlet } from './outlet';

const VOICE: Speaker = { hz: 118, size: 1.08, breath: 0.04, rough: 0, rate: 0.98, flat: 1 };
/** A struck bar, as in a lift that wants you to feel welcome. */
export function bar(s: Synth, o: AudioNode, hz: number, delay: number, vol: number, len = 1.3) { s.tone(o, 'sine', hz, hz, len, vol, { delay, attack: 0.004 }); s.tone(o, 'sine', hz * 2.76, hz * 2.76, len * 0.35, vol * 0.3, { delay }); s.tone(o, 'triangle', hz * 2, hz * 2, len * 0.6, vol * 0.16, { delay }); }
/** Speech with the person taken out: every pitch the same, chopped at one rate, and a tin tube behind it. */
function machine(s: Synth, to: AudioNode): AudioNode {
  const c = s.ctx, into = c.createGain(), ring = c.createGain(), saw = c.createOscillator(), deep = c.createGain(), tube = c.createDelay(0.05), back = c.createGain(); ring.gain.value = 0.62; saw.type = 'square'; saw.frequency.value = 59; deep.gain.value = 0.38; saw.connect(deep).connect(ring.gain); saw.start(); saw.stop(c.currentTime + 14);
  tube.delayTime.value = 0.0085; back.gain.value = 0.55; into.connect(ring); ring.connect(to); ring.connect(tube); tube.connect(back).connect(tube); back.connect(to); return into;
}

export const make: Make = stage => {
  const out = new Outlet(stage); let warn: GainNode | null = null; const pa: GainNode[] = [];
  /** From the two horns nearest to you, or, where none hang, from somewhere above. */
  const horns = (vol: number, sec: number): AudioNode => {
    for (const g of pa) out.cut(g); pa.length = 0; const c = stage.sfx.ctx, into = c.createGain(), at = stage.where(stage.id), far = (p: Vec3) => at ? Math.hypot(p[0] - at.x, p[1] - at.y, p[2] - at.z) : 0;
    const near = (stage.world?.landmarks ?? []).filter(l => l.key === 'speaker').sort((a, b) => far(a.p) - far(b.p)).slice(0, 2); if (!near.length) { const g = out.at(null, vol * 0.6, sec); into.connect(g); pa.push(g); }
    near.forEach((l, i) => { const g = out.at(l.p, vol * (i ? 0.7 : 1), sec, 9, 1, 170), late = c.createDelay(1); late.delayTime.value = Math.min(0.9, far(l.p) / 343); into.connect(late).connect(g); pa.push(g); }); return into;
  };
  return {
    clear() { out.clear(); warn = null; pa.length = 0; },
    event(e) {
      if (e.kind !== 'corporate_pa' && e.kind !== 'red_button' && e.kind !== 'shift') return; if (!out.on) return; const s = stage.sfx.synth, c = s.ctx;
      if (e.kind === 'corporate_pa') {
        const line = PA_LINES[e.line]; if (!line) return; const o = horns(0.7, 14), bright = c.createGain(), horn = tannoy(c, o); bright.gain.value = 0.5; bright.connect(filter(c, 'highpass', 300, 0.7)).connect(o);
        s.burst(horn, 'bandpass', 1700, 1100, 0.03, 0.5, 2); for (const [i, hz] of [783.99, 659.26, 523.25, 698.46].entries()) bar(s, bright, hz, 0.12 + i * 0.27, 0.42); const len = speak(s, machine(s, horn), line, VOICE, 1.65); s.burst(horn, 'bandpass', 1300, 700, 0.035, 0.6, 2, { delay: Math.min(13, len) + 0.1 }); return;
      }
      if (e.kind === 'red_button') { // five notes of gratitude from a speaker the size of a coin
        const g = out.at(e.p, 0.35, 3.6, 5), tin = filter(c, 'bandpass', 1900, 0.8); tin.connect(g); s.burst(g, 'bandpass', 900, 500, 0.04, 1, 2); s.tone(g, 'sine', 170, 90, 0.07, 0.7);
        for (const [t, hz, len] of [[0.25, 1046.5, 0.13], [0.40, 1318.5, 0.13], [0.55, 1568, 0.13], [0.70, 1318.5, 0.13], [0.86, 2093, 0.55]]) { s.tone(tin, 'square', hz, hz, len + 0.1, 0.34, { delay: t, hold: len * 0.6 }); s.tone(tin, 'triangle', hz / 2, hz / 2, len + 0.1, 0.3, { delay: t }); }
        if (e.real) { s.tone(g, 'sine', 64, 31, 1.3, 1.3, { delay: 1.9, attack: 0.02, hold: 0.1 }); s.burst(g, 'lowpass', 420, 70, 0.8, 0.8, 0.8, { delay: 1.9 }); s.burst(g, 'bandpass', 1500, 700, 0.05, 0.8, 3, { delay: 1.88 }); } return; // and once, somewhere in the walls, something heard it
      }
      switch (e.what) {
        case 'warn': { // the desk wants somebody else: a polite double beep, and by the last five seconds not polite any more
          out.cut(warn); const n = HANDOVER_WARN, g = warn = out.at(e.p, 0.4, n + 0.5, 7), beep = (t: number, hz: number, v: number) => { s.tone(g, 'square', hz, hz, 0.12, v * 0.35, { delay: t, hold: 0.06 }); s.tone(g, 'sine', hz, hz, 0.14, v, { delay: t, hold: 0.06 }); };
          beep(0, 880, 0.6); beep(0.18, 880, 0.6); for (let left = n - 5; left > 5; left -= 5) beep(n - left, 880, 0.45); for (let i = 5; i > 0; i--) { beep(n - i, 988, 0.7); beep(n - i + 0.16, 988, 0.6); } break;
        }
        case 'buzzer': { // and it locks
          out.cut(warn); warn = null; const g = out.at(e.p, 0.7, 2.2, 9); for (const hz of [118, 177.5, 236.8]) s.tone(g, 'sawtooth', hz, hz * 0.995, 1.05, 0.30, { hold: 0.95 }); s.burst(g, 'bandpass', 1500, 1400, 1, 0.12, 1, { hold: 0.9 });
          s.burst(g, 'lowpass', 1100, 140, 0.16, 1.2, 0.8, { delay: 1.08 }); s.tone(g, 'sine', 96, 44, 0.3, 1, { delay: 1.08 }); for (const hz of [412, 688, 1130]) s.tone(g, 'triangle', hz, hz * 0.97, 0.35, 0.2, { delay: 1.08 }); break;
        }
        case 'relieved': { out.cut(warn); warn = null; const g = out.at(e.p, 0.4, 2, 7); s.burst(g, 'bandpass', 2100, 1500, 0.03, 1, 3); s.tone(g, 'sine', 180, 95, 0.07, 0.8); bar(s, g, 659.26, 0.14, 0.5); bar(s, g, 987.77, 0.32, 0.5); break; }
        case 'vote': { const g = out.at(null, 0.22, 3); for (const [t, hz] of [[0, 523.25], [0.22, 659.26], [0.44, 587.33], [0.66, 880]]) bar(s, g, hz, t, 0.6, 1.6); break; } // four notes that do not come home: it is a question
        case 'overtime': { // the same four, and nobody asked
          const g = out.at(null, 0.2, 5.5); for (const [t, hz] of [[0, 523.25], [0.42, 493.88], [0.84, 466.16], [1.26, 349.23]]) { bar(s, g, hz, t, 0.55, 2.4); bar(s, g, hz * 1.0595, t + 0.02, 0.16, 2); } s.tone(g, 'sawtooth', 43.65, 41.2, 3.8, 0.24, { delay: 1.2, attack: 0.8, hold: 1 }); s.tone(g, 'sine', 43.65, 38, 3.8, 0.9, { delay: 1.2, attack: 0.5, hold: 1 }); break;
        }
        default: // the rest belongs to the house: jude.ts
      }
    },
  };
};
