// Your own lungs, a hand's breadth under the microphone. Under a quarter of your strength the calm breath of Sfx.ts goes over into this one.
// And, alone: the needle.
import { INJECT_SEC, PANT_BELOW, STAMINA_MAX } from '../../../../shared/constants';
import type { Make } from '../../horror/events/types';
import { Dial, type Synth, bed, filter, shaper } from '../Synth';
import { Outlet } from './outlet';

interface Lungs { air: AudioBufferSourceNode; cords: OscillatorNode; out: GainNode; all: Dial; mouth: GainNode; chest: GainNode; rasp: GainNode; band: BiquadFilterNode }
function lungs(c: BaseAudioContext, to: AudioNode): Lungs {
  const air = bed(c, 1.13), cords = c.createOscillator(), out = c.createGain(), mouth = c.createGain(), chest = c.createGain(), rasp = c.createGain(), band = filter(c, 'bandpass', 1300, 1.2), torn = shaper(c, 0.4); out.gain.value = mouth.gain.value = chest.gain.value = rasp.gain.value = 0;
  air.connect(band).connect(mouth).connect(out); air.connect(filter(c, 'lowpass', 210, 0.9)).connect(chest).connect(out); cords.type = 'sawtooth'; cords.frequency.value = 104; cords.connect(filter(c, 'bandpass', 640, 2.5)).connect(rasp).connect(torn).connect(filter(c, 'highpass', 90, 0.7)).connect(out); cords.start(); out.connect(to);
  return { air, cords, out, all: new Dial(c, out.gain, 0.12, 0.004), mouth, chest, rasp, band };
}
/** A cap, a stab through cloth, and gas pushing it in. */
function needle(s: Synth, o: AudioNode) {
  s.burst(o, 'bandpass', 1900, 900, 0.03, 0.9, 2.5); s.tone(o, 'triangle', 640, 420, 0.05, 0.4); s.burst(o, 'lowpass', 900, 160, 0.09, 1.2, 0.8, { delay: 0.32 }); s.burst(o, 'bandpass', 3300, 2200, 0.02, 0.8, 5, { delay: 0.33 });
  s.burst(o, 'bandpass', 2600, 5200, INJECT_SEC - 0.45, 0.42, 1.2, { delay: 0.42, attack: 0.08, hold: INJECT_SEC - 1 }); s.tone(o, 'sine', 210, 520, INJECT_SEC - 0.45, 0.10, { delay: 0.42, attack: 0.3, hold: INJECT_SEC - 1.2 }); s.ticks(o, 12, INJECT_SEC - 0.6, 1500, 2600, 0.22, 8, 0.45);
}

export const make: Make = stage => {
  const once = new Outlet(stage); let l: Lungs | null = null, k = 0, t = 0, inhale = false, stuck = 0, still = 0, dose: GainNode | null = null, slack = 0;
  const close = () => { if (!l) return; l.air.stop(); l.cords.stop(); l.air.disconnect(); l.cords.disconnect(); l.out.disconnect(); l = null; };
  return {
    clear() { close(); once.clear(); k = t = still = 0; dose = null; stage.sfx.panting = 0; },
    event(e) {
      if (e.kind !== 'injector' || e.target !== stage.id || !once.on) return; const s = stage.sfx.synth; once.cut(dose); dose = null;
      if (e.what === 'start') { slack = 0; needle(s, dose = once.at(null, 0.32, INJECT_SEC + 0.5)); return; }
      const g = once.at(null, 0.45, 1.2); s.burst(g, 'bandpass', 1500, 800, 0.05, 0.9, 3); s.tone(g, 'sine', 70, 40, 0.5, 1.2, { delay: 0.05, hold: 0.04 }); s.tone(g, 'sine', 70, 40, 0.4, 0.8, { delay: 0.32 }); stage.sfx.play('gasp'); // the heart kicks, and there is air again
    },
    update(dt) {
      const me = stage.me; if (dose && (slack = me && me.revive > 0 ? 0 : slack + dt) > 0.6) { once.cut(dose); dose = null; } // let go of the needle
      const left = me ? STAMINA_MAX - me.tired : STAMINA_MAX, mute = !me || me.dead || me.downed || me.holding || !once.on, goal = mute || left >= PANT_BELOW ? 0 : 0.4 + 0.6 * (1 - left / PANT_BELOW);
      k += (goal - k) * (1 - Math.exp(-dt / (mute ? 0.06 : goal > k ? 0.7 : 1.8))); if (k < 0.01 && !goal) k = 0; stage.sfx.panting = Math.min(1, k * 2);
      if (!k) { if (l && (still += dt) > 1.5) close(); else l?.all.to(0); return; } still = 0; const c = stage.sfx.ctx; if (!l) { l = lungs(c, stage.sfx.listener.getInput()); t = 0; inhale = false; } l.all.to(k * 0.30);
      if ((t -= dt) > 0) return; const now = c.currentTime; inhale = !inhale; const half = (inhale ? 0.42 : 0.54) * (1.5 - 0.6 * k) * (0.86 + Math.random() * 0.28), loud = 0.8 + Math.random() * 0.4; t = half; // never two alike
      const m = l.mouth.gain, puff = l.chest.gain, f = l.band.frequency, v = l.rasp.gain; f.setTargetAtTime(inhale ? 1750 + 500 * k : 760, now, half * 0.25); m.setTargetAtTime((inhale ? 0.8 : 1) * loud, now, half * 0.13); m.setTargetAtTime(0.02, now + half * 0.5, half * 0.15); puff.setTargetAtTime(inhale ? 0.1 : 1.1 * loud, now, half * 0.1); puff.setTargetAtTime(0, now + half * 0.35, half * 0.16);
      l.cords.frequency.setTargetAtTime((inhale ? 168 : 104) * (0.92 + Math.random() * 0.16), now, 0.04); v.setTargetAtTime(Math.max(0, k - 0.55) * (inhale ? 0.16 : 0.3) * loud, now + half * 0.08, half * 0.12); v.setTargetAtTime(0, now + half * 0.42, half * 0.12);
      if (inhale && k > 0.6 && ++stuck > 4 && Math.random() < 0.4) { stuck = 0; m.setTargetAtTime(0, now + half * 0.45, 0.02); m.setTargetAtTime(0.9, now + half * 0.62, 0.05); m.setTargetAtTime(0.02, now + half * 0.95, 0.05); t += half * 0.35; } // it catches in the throat
    },
  };
};
