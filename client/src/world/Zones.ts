// Which place a point is in, and what the air is like there. The lookup is pure; the blend follows the camera, so walking
// from the yard into the ossuary takes a second or two to close in. Forest.ts reads `air`, whoever makes sound reads `kind`,
// `blend` and `weight`.
import type { MapId, Vec3, ZoneInit, ZoneKind } from '../../../shared/protocol';
import design from '../../../shared/game_design.json';

/** Factors on the night of Forest.ts: colour of the haze, how thick it is, skylight and its colour, moonlight and lightning. */
interface Air { fog: Vec3; thick: number; dome: number; tint: Vec3; moon: number }
const OPEN: Air = { fog: [1, 1, 1], thick: 1, dome: 1, tint: [1, 1, 1], moon: 1 };
const AIR: Record<ZoneKind, Air> = {
  forest: OPEN, village: { fog: [1.05, 1.15, 1.05], thick: 1.04, dome: 0.95, tint: [0.95, 1.02, 1], moon: 1 }, trench: { fog: [1.1, 1.05, 0.72], thick: 1.08, dome: 0.62, tint: [1.05, 0.98, 0.85], moon: 0.6 },
  chapel: { fog: [0.75, 0.62, 0.72], thick: 0.94, dome: 0.55, tint: [0.92, 0.88, 1.08], moon: 0.35 }, crypt: { fog: [0.62, 0.40, 0.13], thick: 1.14, dome: 0.30, tint: [1.15, 0.95, 0.70], moon: 0 },
  cave: { fog: [0.30, 0.42, 0.20], thick: 1.08, dome: 0.26, tint: [0.85, 1.05, 0.95], moon: 0 }, waterfall: { fog: [1.0, 1.35, 0.72], thick: 1.25, dome: 0.36, tint: [0.85, 1.05, 1.1], moon: 0 },
  // Teal belongs to the dam and to nothing else.
  dam: { fog: [0.62, 1.24, 1.30], thick: 0.90, dome: 1.05, tint: [0.80, 1.10, 1.10], moon: 1 }, turbine: { fog: [0.36, 0.98, 0.95], thick: 0.94, dome: 0.42, tint: [0.75, 1.10, 1.06], moon: 0 }, mine: { fog: [0.42, 0.56, 0.48], thick: 1.10, dome: 0.26, tint: [0.92, 1.05, 1], moon: 0 },
};
/** What a whole map has of the haze. Gallows Hill is a wide bare yard round one fire: from one side of it the other must still be there. St. Jude is all corridors, 20 to 30 m long. */
const MAPS: Partial<Record<MapId, number>> = { endless: 0.80, st_jude: 1.03, site09: 0.97 };
export const ZONE_KINDS = Object.keys(AIR) as ZoneKind[];
/** What Forest.ts multiplies its night with. `still` = nothing changed since the last frame. */
export const air = { fog: [1, 1, 1] as Vec3, thick: 1, dome: 1, tint: [1, 1, 1] as Vec3, moon: 1, still: true };

export class Zones {
  /** The place the camera is in, and how far its air has closed in, 0..1. */
  kind: ZoneKind = 'forest'; zone: ZoneInit | null = null; blend = 1;
  /** Share of every kind in the present mix; they add up to 1. */
  readonly weight = Object.fromEntries(ZONE_KINDS.map(k => [k, k === 'forest' ? 1 : 0])) as Record<ZoneKind, number>;
  private thin = 1; private list: readonly ZoneInit[] = []; private village: readonly number[] | null = null;

  build(w: { zones?: readonly ZoneInit[]; map_id?: MapId }): void {
    this.thin = (w.map_id && MAPS[w.map_id]) ?? 1; this.list = [...w.zones ?? []].sort((a, b) => a.half[0] * a.half[1] * a.half[2] - b.half[0] * b.half[1] * b.half[2]); // the first hit is the smallest
    const maps = design.maps as unknown as Record<string, { zones?: Record<string, number[]> }>; this.village = (w.map_id && this.list.length && (maps[w.map_id]?.zones?.village ?? maps[w.map_id]?.zones?.town)) || null;
    this.kind = 'forest'; this.zone = null; for (const k of ZONE_KINDS) this.weight[k] = k === 'forest' ? 1 : 0; this.mix();
  }
  /** The smallest zone around a point. */
  zoneAt(x: number, y: number, z: number): ZoneInit | null {
    for (const o of this.list) { const s = Math.sin(o.yaw), c = Math.cos(o.yaw), dx = x - o.p[0], dz = z - o.p[2]; if (Math.abs(y - o.p[1]) < o.half[1] && Math.abs(dx * c - dz * s) < o.half[0] && Math.abs(dx * s + dz * c) < o.half[2]) return o; } return null;
  }
  kindAt(x: number, y: number, z: number): ZoneKind { const o = this.zoneAt(x, y, z), v = this.village; return o ? o.kind : v && Math.hypot(x - v[0], z - v[1]) < v[2] ? 'village' : 'forest'; }

  /** Once per frame, before Forest.update. `p` = the camera. */
  update(dt: number, p: { x: number; y: number; z: number }): void {
    this.zone = this.zoneAt(p.x, p.y, p.z); this.kind = this.kindAt(p.x, p.y, p.z); const w = this.weight, k = 1 - Math.exp(-2.4 * dt); if (w[this.kind] > 0.999) { if (w[this.kind] !== 1) { for (const o of ZONE_KINDS) w[o] = o === this.kind ? 1 : 0; this.mix(); } else air.still = true; this.blend = 1; return; }
    for (const o of ZONE_KINDS) w[o] += ((o === this.kind ? 1 : 0) - w[o]) * k; this.blend = w[this.kind]; this.mix();
  }
  private mix() {
    air.fog[0] = air.fog[1] = air.fog[2] = air.tint[0] = air.tint[1] = air.tint[2] = air.thick = air.dome = air.moon = 0; air.still = false;
    for (const o of ZONE_KINDS) { const k = this.weight[o], a = AIR[o]; if (k === 0) continue; for (let i = 0; i < 3; i++) { air.fog[i] += a.fog[i] * k; air.tint[i] += a.tint[i] * k; } air.thick += a.thick * k; air.dome += a.dome * k; air.moon += a.moon * k; }
    air.thick *= this.thin;
  }
}
