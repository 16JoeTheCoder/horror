// What really comes out of a torch. The server says how much (`PlayerSnap.beam`) and what is wrong with it; this makes a filament of
// it, that cools and heats, stutters and turns warm as it dies, for your own and for everybody else's. No light is created here.
import * as THREE from 'three';
import type { PlayerSnap } from '../../../shared/protocol';

/** The least that is left of a beam that is not out: too dark to fight by, bright enough to be found by. */
const EMBER = 0.10, SLOTS = 8;
const shown = new Float32Array(SLOTS).fill(1), seen = new Float64Array(SLOTS).fill(-9), dying = new THREE.Color(1, 0.60, 0.27), white = new THREE.Color(1, 1, 1), _c = new THREE.Color();
/** gentle = reduced flashes: it sinks once and stays there, and nothing in it flickers. */
export const torchMood = { gentle: false };

/** 0..1, what the torch of `p` gives right now, to multiply its light with. t = seconds on any clock that only runs forward. Free to ask more than once per frame. */
export function beamOf(p: PlayerSnap, t: number): number {
  const i = p.slot % SLOTS, dt = t - seen[i]; let v = p.beam; if (dt < -1 || dt > 1) shown[i] = v; // out of sight for a while: no fade that nobody asked for
  if (dt > 0 || dt < -1) { // asked again in the same frame, by a clock that was read a little earlier: the same answer
    seen[i] = t;
    if (v > 0 && !torchMood.gentle) {
      const s = i * 2.7; // no two of them stutter together
      if (p.fault === 'flicker') { const n = Math.sin(t * 19 + s) + 0.8 * Math.sin(t * 7.3 + s * 3) + 0.4 * Math.sin(t * 31 + s); v *= 0.26 + 1.32 * THREE.MathUtils.smoothstep(n, -0.7, 0.6); }
      else if (p.fault === 'dim') v *= 0.92 + 0.12 * Math.sin(t * 2.1 + s) * Math.sin(t * 5.3);
      else if (p.charge < 0.2) v *= 1 - (0.2 - p.charge) * 1.4 * (0.5 + 0.5 * Math.sin(t * 15 + s) * Math.sin(t * 4.1));
      if (p.cranking) v *= 1.05 + 0.12 * Math.sin(t * 14);
    }
    if (p.beam > 0) v = Math.max(EMBER, v);
    shown[i] += (Math.min(1, v) - shown[i]) * (1 - Math.exp(-(torchMood.gentle ? 2.5 : v > shown[i] ? 30 : 22) * THREE.MathUtils.clamp(dt, 0, 1)));
    if (p.beam <= 0 && shown[i] < 0.01) shown[i] = 0;
  }
  return shown[i];
}
/** The colour a filament of this brightness has, over the light's own. base = the colour of a healthy torch. */
export function tint(out: THREE.Color, base: THREE.Color, beam: number): THREE.Color { return out.copy(base).multiply(_c.copy(white).lerp(dying, Math.min(1, Math.max(0, 1 - beam)) ** 1.4)); }
