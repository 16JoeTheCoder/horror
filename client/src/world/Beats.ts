// Practical lights, far apart: what glows warm in the dark and what it paints on the ground. The count of real lights never
// changes (one shadow from a torch, one from the fire); everything here is an additive sprite and a painted pool fed into the
// terrain shader's lamp channel, so a lantern is a dot in the fog and a warm patch of mud under it.
import type { WorldShape } from './terrain';
import { heightAt, outside } from './terrain';
import { placesOf, type HouseKind } from './Places';
import { PLACES } from './props/landmarks';

/** One glow: colour is linear HDR for the additive sprite, `line` follows kitLight.lamps (0 burns by itself, 1 pumps, 2 candles). */
export interface LightPoint {
  p: [number, number, number];
  color: [number, number, number];
  /** Sprite diameters in metres: bright core and soft halo. Zero = painted pool only (the fire has its own flicker). */
  core: number; halo: number;
  power: number;
  line: 0 | 1 | 2;
  groundR: number; groundPower: number;
  /** 0 = steady; otherwise a phase for candle flicker. */
  flicker: number;
  kind: 'lantern' | 'candle' | 'bulb' | 'tube' | 'fire';
}

const WARM: [number, number, number] = [2.3, 1.05, 0.38], AMBER: [number, number, number] = [2.0, 0.86, 0.30], CANDLE: [number, number, number] = [2.1, 0.92, 0.34], COOL: [number, number, number] = [1.35, 1.75, 2.3];

/** Outward normal of the wall a door sits in, in world xz. */
function wallOut(r: { p: readonly number[]; half: readonly number[]; yaw: number }, x: number, z: number): [number, number] {
  const dx = x - r.p[0], dz = z - r.p[2], c = Math.cos(r.yaw), s = Math.sin(r.yaw), lx = dx * c - dz * s, lz = dx * s + dz * c;
  const ex = Math.abs(lx) - r.half[0], ez = Math.abs(lz) - r.half[2];
  let nx = 0, nz = 0;
  if (Math.abs(ex) < Math.abs(ez)) nx = Math.sign(lx); else nz = Math.sign(lz);
  return [nx * c + nz * s, -nx * s + nz * c];
}

/** The lanterns over the doors of a house: warm, small, and the first thing that says somebody lives here. */
function doorLanterns(w: WorldShape, kinds: readonly HouseKind[], power: number, out: LightPoint[]) {
  const P = placesOf(w);
  for (const h of P.houses) {
    if (!kinds.includes(h.kind)) continue;
    const r = h.room;
    for (const b of w.breakables) {
      if (b.kind !== 'door') continue;
      if (Math.abs(outside(r, b.p[0], b.p[2])) > 0.45) continue;
      const [nx, nz] = wallOut(r, b.p[0], b.p[2]), x = b.p[0] + nx * 0.34, z = b.p[2] + nz * 0.34;
      out.push({ p: [x, b.p[1] + 1.12, z], color: h.kind === 'pumphouse' ? AMBER : WARM, core: 0.1, halo: 1.05, power, line: 0, groundR: 6.2, groundPower: 0.85, flicker: 0, kind: 'lantern' });
      break; // one over the main door is enough
    }
  }
}

/** All practicals of a built world: the map's own lamps plus the few lit by hand for the five beats of Pinefall. */
export function collectLights(w: WorldShape, hearth: { x: number; y: number; z: number }, burning: boolean): LightPoint[] {
  const out: LightPoint[] = [], P = placesOf(w), at = (x: number, z: number, h: number): [number, number, number] => [x, heightAt(w, x, z) + h, z];
  const add = (p: [number, number, number], color: [number, number, number], core: number, halo: number, power: number, line: 0 | 1 | 2, groundR: number, groundPower: number, kind: LightPoint['kind'], flicker = 0) =>
    out.push({ p, color, core, halo, power, line, groundR, groundPower, flicker, kind });
  // 1. Everything the map's own lamp list says: lanterns, candles, caged bulbs, tubes. Their models are already hung (Oakhaven, Kit).
  for (const l of P.lamps) {
    if (l.shape === 'none') continue;
    const line = l.line as 0 | 1 | 2, p: [number, number, number] = [l.p.x, l.p.y, l.p.z];
    if (l.shape === 'candles') add(p, CANDLE, 0.07, 0.85, 0.7 + l.power * 0.4, line, 4.8, 0.72 + l.power * 0.25, 'candle', (l.p.x * 1.7 + l.p.z * 2.3) % 6.28);
    else if (l.shape === 'lantern') add([p[0], p[1] - 0.16, p[2]], WARM, 0.1, 1.05, 0.85 + l.power * 0.5, line, 6.0, 0.95, 'lantern');
    else if (l.shape === 'cage') add(p, l.room < 0 ? WARM : AMBER, 0.11, 1.15, 0.8 + l.power * 0.34, line, 6.2, 0.8 + l.power * 0.22, 'bulb');
    else add(p, COOL, 0.26, 1.7, 0.72 + l.power * 0.12, line, l.far ?? 8, 0.5, 'tube');
  }
  if (w.map_id === 'pinefall') {
    // Beat 1, the fire at arrival: its halo is dynamic (Forest.update), its pool on the clearing is painted here.
    if (burning) add([hearth.x, hearth.y + 0.5, hearth.z], WARM, 0, 0, 0, 0, 12, 1.05, 'fire');
    // The oil lanterns on posts the props bring (props/landmarks.ts): each one glows warm and paints its pool on the mud.
    for (const p of PLACES) if (p.kind === 'lantern') add([p.x, heightAt(w, p.x, p.z) + 1.55, p.z], WARM, 0.11, 1.05, 1.3, 0, 8.2, 1.0, 'lantern');
    // And one over each house door of the parish.
    doorLanterns(w, ['cabin', 'clinic', 'parson', 'shack', 'boathouse', 'pumphouse', 'shed', 'wheelhouse'], 0.86, out);
    // Beat 2, the trench mouth: one caged work lamp at each way in and one at the bend inside.
    add(at(10, 43.4, 2.35), AMBER, 0.11, 1.15, 1.0, 0, 6.2, 0.78, 'bulb');
    add(at(20, 69.6, 2.35), AMBER, 0.11, 1.15, 1.0, 0, 6.2, 0.78, 'bulb');
    add(at(19.2, 57.4, 2.15), AMBER, 0.1, 1.0, 1.05, 0, 5.4, 0.72, 'bulb');
    // Beat 3, the ossuary: candles on the skull walls and a row at its far end.
    for (const [x, z] of [[79.1, 50.5], [81.9, 55.5], [79.1, 61.5], [81.9, 66.5], [79.2, 71.5]]) add(at(x, z, 0.85), CANDLE, 0.075, 0.9, 0.82, 2, 4.8, 0.62, 'candle', x * 1.7 + z);
    for (const [x, z] of [[95.3, 91.4], [97.2, 91.8], [99.4, 92.0], [101.2, 91.4]]) add(at(x, z, 0.75), CANDLE, 0.08, 1.05, 0.88, 2, 5.4, 0.66, 'candle', x + z);
    // Beat 4, the pump house: a work lamp over the gate and a lantern on the switch shed, both warm against the cold metal.
    add([-69.5, heightAt(w, -69.5, 4.6) + 2.65, 4.8], AMBER, 0.13, 1.25, 1.2, 0, 8.0, 0.95, 'bulb');
    // Beat 5, the causeway in moonlight: lanterns on posts rising out of the flooded way, receding to the landing.
    for (const [x, z, y] of [[-72.6, -72.0, 0.78], [-78.2, -77.8, 0.78], [-83.8, -83.4, 0.78], [-89.4, -89.0, 0.74], [-93.4, -93.4, 0.9]] as const) add([x, y, z], WARM, 0.1, 1.0, 1.0, 0, 0, 0, 'lantern');
  } else if (w.map_id === 'site09') {
    // The dam's own lamps are in Places; the town and the yard get a lantern over a door so the dark between them has a warm pulse.
    doorLanterns(w, ['foreman', 'company', 'security', 'post', 'morgue'], 0.82, out);
  }
  return out;
}
