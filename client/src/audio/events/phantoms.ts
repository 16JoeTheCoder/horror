// What only one of you hears: the step too many, a friend's gun in an empty room, and a breath on the glass of your own camera.
import type { Make } from '../../horror/events/types';
import { tuned } from '../../net/tuned';
import { recipe, shotSound } from '../Sfx';
import { type Synth, filter } from '../Synth';
import { Outlet } from './outlet';

/** A wet boot that comes down a moment after yours: heel, sole, and the water it lets go of. */
function boot(s: Synth, o: AudioNode) {
  s.burst(o, 'lowpass', 520, 110, 0.10, 1, 0.8); s.tone(o, 'sine', 92, 48, 0.12, 0.7); s.burst(o, 'bandpass', 420, 1350, 0.13, 0.55, 3.5, { delay: 0.045, attack: 0.03 }); s.burst(o, 'bandpass', 760, 420, 0.07, 0.6, 1.2, { delay: 0.10 }); s.ticks(o, 5, 0.22, 1300, 3600, 0.16, 7, 0.14);
}
/** Out of an open mouth, a hand's breadth from the microphone; the glass ticks as it mists over. */
function fog(s: Synth, o: AudioNode) {
  s.burst(o, 'bandpass', 540, 1500, 0.55, 0.35, 1.4, { attack: 0.4 }); s.burst(o, 'bandpass', 1050, 430, 1.7, 1, 0.9, { delay: 0.62, attack: 0.16, hold: 0.55 }); s.burst(o, 'lowpass', 190, 70, 1.2, 1.1, 0.9, { delay: 0.62, attack: 0.10, hold: 0.3 }); // the wind of it on the capsule
  s.burst(o, 'bandpass', 640, 380, 1.4, 0.45, 6, { delay: 0.68, attack: 0.2, hold: 0.3 }); s.tone(o, 'sawtooth', 58, 46, 1.2, 0.05, { delay: 0.75, attack: 0.3 }); s.ticks(o, 14, 1.5, 4200, 8200, 0.05, 6, 0.9);
}
/** A palm over wet glass: it catches, squeaks, catches again. */
function wipe(s: Synth, o: AudioNode) {
  const w = filter(s.ctx, 'bandpass', 1900, 1.6); w.connect(o); for (const [t, a, b, len] of [[0, 780, 1240, 0.17], [0.20, 1120, 830, 0.14], [0.37, 900, 1520, 0.21]]) { s.tone(w, 'sawtooth', a, b, len, 0.34, { delay: t, attack: 0.03 }); s.tone(w, 'triangle', a * 2.01, b * 2.03, len, 0.22, { delay: t, attack: 0.03 }); s.burst(o, 'bandpass', 1300, 2300, len, 0.3, 1.3, { delay: t, attack: 0.04 }); }
  s.burst(o, 'lowpass', 380, 140, 0.55, 0.5, 0.8, { attack: 0.06 }); s.ticks(o, 4, 0.2, 1800, 3600, 0.12, 7, 0.56);
}

export const make: Make = stage => {
  const out = new Outlet(stage);
  return {
    clear() { out.clear(); },
    event(e) {
      if (e.kind !== 'extra_footstep' && e.kind !== 'phantom_gunshots' && e.kind !== 'lens_breath') return; if (e.target !== stage.id || !out.on) return; const s = stage.sfx.synth, c = s.ctx;
      if (e.kind === 'extra_footstep') { boot(s, out.at(e.p, 0.2, 0.6, 2.2)); return; }
      if (e.kind === 'lens_breath') { if (e.wiped) wipe(s, out.at(null, 0.5, 0.9)); else fog(s, out.at(null, 0.34, 2.7)); return; }
      // As many as you have left, as fast as that gun fires, and through a wall: no crack, only the blow. Every shot waits in its own delay line, so the frame rate has no say in the rhythm.
      const slot = e.weapon >= 1 && e.weapon <= 4 && e.weapon !== 3 ? e.weapon : 1, every = tuned.intervals[slot - 1] ?? stage.world?.weapons.find(w => w.slot === slot)?.interval ?? 0.11, n = Math.min(60, Math.max(0, Math.round(e.count))); if (!n) return;
      const g = out.at(e.p, 0.5, n * every + 2.5, 11, 1, 160), wall = filter(c, 'lowpass', 620, 0.6), kind = shotSound(slot, 0), nowhere = c.createGain(), dry = Object.create(s, { valley: { value: nowhere }, walls: { value: nowhere } }) as Synth; /* the valley does not answer: nobody fired */ wall.connect(filter(c, 'lowpass', 900, 0.6)).connect(g);
      for (let i = 0; i < n; i++) { let to: AudioNode = wall; if (i) { const d = c.createDelay(Math.max(0.1, i * every + 0.01)); d.delayTime.value = i * every; d.connect(wall); to = d; } const shot = (vol: number) => { const v = c.createGain(); v.gain.value = vol; v.connect(to); return v; }; recipe(dry, kind, shot); if (slot === 4) recipe(dry, 'pump', shot); }
    },
  };
};
