// The ground plan of Sector-9 (CS17). The server compiles the same `redline.json` into itself (`server/src/maps/redline.rs`), so nothing here can drift.
// Offsets inside a zone are [side, forward]: forward is the way its gun looks, side is to the left of whoever looks that way.
import plan from './redline.json';
import type { Vec3 } from './protocol';

export const REDLINE = plan;
export const OUTPOSTS = [1, 2, 3, 4] as const;

/** World x and z of a [side, forward] offset in this zone. */
export function spot(zone: number, side: number, forward: number): [number, number] {
  const z = plan.zones[zone], s = Math.sin(z.yaw), c = Math.cos(z.yaw);
  return [z.p[0] + side * c + forward * s, z.p[1] - side * s + forward * c];
}
/** Middle line of the trench between the bunker and this outpost, floor included. First and last point are at ground level. */
export function trench(zone: number): Vec3[] {
  const yaw = plan.zones[zone].yaw, s = Math.sin(yaw), c = Math.cos(yaw), t = plan.trench;
  return t.line.map(([out, side], i) => [out * s + side * c, i === 0 || i === t.line.length - 1 ? 0 : -t.depth, out * c - side * s]);
}
/** Middle line of the cave from this outpost to the next one (1 to 2, 2 to 3, 3 to 4, 4 to 1). */
export function cave(zone: number): Vec3[] {
  const a = plan.zones[zone].yaw, v = plan.cave, rad = Math.PI / 180, from = v.from, low = from + v.ramp, last = 90 - low;
  const turns = [from, ...Array.from({ length: v.steps + 1 }, (_, i) => low + (last - low) * i / v.steps), 90 - from];
  return turns.map((d, i) => { const at = a - d * rad; return [Math.sin(at) * v.radius, i === 0 || i === turns.length - 1 ? 0 : -v.depth, Math.cos(at) * v.radius]; });
}
