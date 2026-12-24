// What stands where on a big map, read once from what the server sent: which house is whose, where a passage runs under its
// cover, and where lamps hang. Kit.ts builds walls from it, Oakhaven.ts puts the things in, Forest.ts lights the ground.
import * as THREE from 'three';
import type { IndoorInit, SolidInit, ZoneInit, ZoneKind } from '../../../shared/protocol';
import { CAGE, heightAt, isDam, isHill, outside, type WorldShape } from './terrain';

export type HouseKind = 'cabin' | 'farm' | 'butcher' | 'clinic' | 'shack' | 'barn' | 'parson' | 'boathouse' | 'chapel' | 'pumphouse' | 'shed' | 'wheelhouse' | 'foreman' | 'company' | 'morgue' | 'security' | 'hall' | 'post' | 'bunker';
export interface HouseAt { kind: HouseKind; room: IndoorInit; ground: number }
/** A covered stretch of a passage. x and z of `room` are its middle, local z runs along it. */
export interface Way { kind: ZoneKind; key: string; room: IndoorInit; floor: number; roof: number }
/** line: 0 burns by itself, 1 hangs on the pumps' line, 2 candles. At the dam 0 is its own power, 1 burns by itself, 2 is what passes the lift. `room` = index into indoors that it lights, -1 = the open. */
export interface LampAt { p: THREE.Vector3; yaw: number; line: 0 | 1 | 2; power: number; shape: 'cage' | 'lantern' | 'candles' | 'pendant' | 'tube' | 'none'; room: number; /** Metres, 8 unless said otherwise. */ far?: number }
export interface Places { houses: HouseAt[]; ways: Way[]; lamps: LampAt[] }

/** Which note, desk or switch is in which house (server/src/maps/{pinefall,site09}.rs). */
const OWNER: Record<string, HouseKind> = { 'note:rules': 'cabin', 'note:butcher': 'butcher', 'note:waiver': 'clinic', 'pa:parish': 'shack', 'note:taxidermist': 'barn', 'note:parson': 'parson', 'note:ranger2': 'boathouse', 'switch:bell': 'chapel', 'fuse_slot:core_a': 'pumphouse', 'switch:floodlights': 'shed', 'gate:sluice': 'wheelhouse', 'keycard:morgue': 'foreman', 'note:shift_c': 'morgue', 'pa:security': 'security', 'switch:breaker': 'hall', 'gate:blast': 'post' };
/** Maps with zones of their own are built from the kit; the small ones keep the boards of Landmarks.ts. */
export const dressed = (w: WorldShape) => !!w.zones?.length;
export const yawOf = (s: SolidInit) => 2 * Math.atan2(s.q[1], s.q[3]);
/** Local x, z of a room to world. */
export const inRoom = (r: IndoorInit, x: number, z: number, y = 0, out = new THREE.Vector3()) => { const s = Math.sin(r.yaw), c = Math.cos(r.yaw); return out.set(r.p[0] + x * c + z * s, y, r.p[2] - x * s + z * c); };

/** The smallest zone around a point, with some slack: walls stand just outside. */
export function zoneOf(w: WorldShape, x: number, z: number, slack = 0.45): ZoneInit | null {
  let best: ZoneInit | null = null, size = Infinity; for (const o of w.zones ?? []) { if (o.p[1] > 0 || Math.abs(x - o.p[0]) > o.half[0] + slack || Math.abs(z - o.p[2]) > o.half[2] + slack) continue; const v = o.half[0] * o.half[2]; if (v < size) { size = v; best = o; } } return best;
}

const hasDesk = (w: WorldShape, r: IndoorInit) => w.interacts.some(t => t.kind === 'console' && outside(r, t.p[0], t.p[2]) < 0.1);
let last: { w: WorldShape; p: Places } | null = null;
export function placesOf(w: WorldShape): Places {
  if (last?.w === w) return last.p; const p: Places = { houses: [], ways: [], lamps: [] }; last = { w, p }; if (!dressed(w)) return p;
  w.indoors.forEach(room => {
    const floor = room.p[1] - room.half[1];
    if (floor < -1.5) { const z = zoneOf(w, room.p[0], room.p[2]); p.ways.push({ kind: z?.kind ?? 'cave', key: z?.key ?? '', room, floor, roof: room.p[1] + room.half[1] }); return; }
    // On the hill: the one with the desk is the little wooden chapel, closets are of tin.
    if (isHill(w)) { p.houses.push({ kind: hasDesk(w, room) ? 'barn' : room.half[2] > 4 ? 'farm' : room.half[0] > 3 || Math.min(room.half[0], room.half[2]) < 1.6 ? 'shed' : 'cabin', room, ground: floor }); return; }
    const t = w.interacts.find(t => OWNER[`${t.kind}:${t.key}`] && outside(room, t.p[0], t.p[2]) < 0.1); p.houses.push({ kind: t ? OWNER[`${t.kind}:${t.key}`] : !isDam(w) ? 'shed' : room.half[1] > 2 ? 'bunker' : 'company', room, ground: floor });
  });
  const lamp = (room: IndoorInit, x: number, y: number, z: number, line: 0 | 1 | 2, power: number, shape: LampAt['shape'], yaw = 0, far = 8) => { p.lamps.push({ p: inRoom(room, x, z, y), yaw: room.yaw + yaw, line, power, shape, room: w.indoors.indexOf(room), far }); };
  if (isDam(w)) { damLamps(p, w, lamp); return p; }
  if (isHill(w)) {
    // Each cabin has a line of its own, inside and over the door, so that one can go out before the other. Candles: the crypts, and one kitchen.
    p.houses.filter(h => h.kind === 'cabin').forEach((h, i) => { const line = Math.min(i, 1) as 0 | 1, q = inRoom(h.room, 1.42, h.room.half[2] + 0.24 + 0.2, h.ground + 2.42); lamp(h.room, 0.5, h.ground + h.room.half[1] * 2 - 0.12, 0, line, 0.6, 'lantern'); p.lamps.push({ p: q, yaw: h.room.yaw, line, power: 1.5, shape: 'lantern', room: -1, far: 8 }); });
    for (const h of p.houses) if (h.kind === 'barn') lamp(h.room, h.room.half[0] - 0.16, h.ground + 1.32, h.room.half[2] * 0.4, 2, 0.5, 'candles', -Math.PI / 2);
    for (const h of p.houses) if (h.kind === 'farm' && h.room.p[2] > 0) lamp(h.room, 0.22, h.ground + 0.83, -1.16, 2, 0.6, 'candles'); for (const o of p.ways) lamp(o.room, o.room.half[0] - 0.09, o.floor + 0.365, o.room.half[2] * 0.35, 2, 0.34, 'candles', -Math.PI / 2); return p;
  }
  for (const h of p.houses) {
    const [hx, hy, hz] = h.room.half, top = h.ground + hy * 2, r = h.room;
    if (h.kind === 'cabin') lamp(r, 0.5, top - 0.12, 0, 0, 0.55, 'lantern'); else if (h.kind === 'shack') lamp(r, 0, h.ground + 2.1, hz, 0, 0.42, 'cage', Math.PI); else if (h.kind === 'boathouse') lamp(r, 1.6, top - 0.35, 1.8, 0, 0.5, 'lantern');
    else if (h.kind === 'barn') lamp(r, 0.4, h.ground + 2.62, -1.7, 0, 0.42, 'lantern'); else if (h.kind === 'parson') lamp(r, hx - 0.16, h.ground + 1.32, 1.7, 2, 0.35, 'candles', -Math.PI / 2);
    else if (h.kind === 'wheelhouse') lamp(r, -1.2, top - 0.12, -1.0, 0, 0.45, 'lantern'); else if (h.kind === 'pumphouse') for (const x of [-2.6, 2.2]) lamp(r, x, h.ground + 2.7, hz, 1, 0.9, 'cage', Math.PI);
    else if (h.kind === 'chapel') for (const x of [-2.6, 2.6]) lamp(r, x, h.ground + 1.26, hz - 0.17, 2, 0.6, 'candles');
  }
  for (const o of p.ways) {
    const [hx, , hz] = o.room.half, r = o.room;
    if (o.key === 'cellar') lamp(r, 0, o.roof - 0.12, 1.5, 0, 0.4, 'lantern'); else if (o.key === 'ossuary_end') { for (const x of [-1.9, 1.9]) lamp(r, x, o.floor + 0.345, hz - 0.09, 2, 0.6, 'candles'); }
    else if (o.kind === 'crypt') lamp(r, hx - 0.09, o.floor + 0.345, hz * 0.35, 2, 0.34, 'candles', -Math.PI / 2);
    else if (o.kind === 'waterfall') { lamp(r, hx - 0.1, o.floor + 2.7, -4.5, 1, 1.1, 'cage', -Math.PI / 2); lamp(r, 0.1 - hx, o.floor + 2.7, 5, 1, 1.1, 'cage', Math.PI / 2); }
    else if (o.key !== 'squeeze') for (let z = -hz + 3.5; z < hz - 2; z += 7) lamp(r, hx - 0.1, o.floor + 2.1, z, 1, 0.6, 'cage', -Math.PI / 2);
  }
  // The quarantine wired its trenches: a caged bulb on every long wall, dead until the pumps' line has power again.
  w.solids.forEach(s => {
    if (s.half[0] !== 0.15 || s.half[2] < 3.8) return; const z = zoneOf(w, s.p[0], s.p[2]); if (z?.kind !== 'trench') return;
    const yaw = yawOf(s), side = inner(w, s), nx = Math.cos(yaw) * side, nz = -Math.sin(yaw) * side; p.lamps.push({ p: new THREE.Vector3(s.p[0] + nx * 0.16, s.p[1] + s.half[1] - 0.42, s.p[2] + nz * 0.16), yaw: Math.atan2(nx, nz), line: 1, power: 1.1, shape: 'cage', room: -1 });
  });
  return p;
}
/** Blackwater: cold tubes on the dam's own power, lanterns in the company's houses, caged bulbs in the mine. */
function damLamps(p: Places, w: WorldShape, lamp: (room: IndoorInit, x: number, y: number, z: number, line: 0 | 1 | 2, power: number, shape: LampAt['shape'], yaw?: number, far?: number) => void) {
  const W = Math.PI / 2, wall = (x: number, y: number, z: number, yaw: number, line: 0 | 1, power: number) => p.lamps.push({ p: new THREE.Vector3(x, y, z), yaw, line, power, shape: 'cage', room: -1, far: 11 });
  for (const h of p.houses) {
    const [hx, hy, hz] = h.room.half, top = h.ground + hy * 2, r = h.room;
    if (h.kind === 'foreman' || h.kind === 'company') lamp(r, 0.4, top - 0.12, -0.2, 1, h.kind === 'foreman' ? 0.6 : 0.34, 'lantern'); else if (h.kind === 'morgue') for (const z of [-4.2, 0.2, 4.4]) lamp(r, 0, top - 0.02, z, 0, 2.6, 'tube', 0, 11);
    else if (h.kind === 'security') lamp(r, 0.2, top - 0.02, -0.6, 0, 3.4, 'tube', 0, 9); else if (h.kind === 'hall') for (const x of [-5.4, 5.4]) for (const z of [-7.4, 0, 7.4]) lamp(r, x, h.ground + 5.35, z, 0, 5, 'pendant', 0, 17);
    else if (h.kind === 'post') lamp(r, 0.3, h.ground + 2.2, -hz, 1, 0.55, 'cage'); else for (const e of [-1, 1]) lamp(r, e * hx, h.ground + 3.0, 1.2, 1, 1.3, 'cage', -e * W, 11);
  }
  for (const o of p.ways) {
    const [hx, , hz] = o.room.half; for (let z = -hz + 3.2, k = 0; z < hz - 2; z += 7.5, k++) {
      const e = k % 2 ? 1 : -1, q = inRoom(o.room, e * hx, z); if (p.ways.some(a => a !== o && outside(a.room, q.x, q.z) < 0.4) || Math.abs(q.x - CAGE.x) < 4 && Math.abs(q.z - CAGE.z) < CAGE.long + 0.6) continue; lamp(o.room, e * (hx - 0.1), o.floor + 2.1, z, 1, 0.85, 'cage', -e * W, 9);
    }
  }
  const lift = p.ways.find(o => outside(o.room, CAGE.x, CAGE.z) < -1); if (lift) { const y = CAGE.floor + 1.7; for (const e of [-1, 1]) for (const z of [-1.6, 1.6]) lamp(lift.room, e * (CAGE.half + 0.2), y, inLocal(lift.room, CAGE.z + z), 2, 0.8, 'none'); lamp(lift.room, 0, CAGE.roof - 0.14, inLocal(lift.room, CAGE.z), 1, 0.4, 'none'); }
  // Outside: over both doors of the hall, at the gatehouse, over the mouth of the mine and where the lift comes out.
  // And half way down both faces of the dam: without them nobody could tell how far it goes.
  for (const e of [-1, 1]) for (const x of [6, 14, 22]) { let d = 2.6; while (d < 6 && heightAt(w, x, 60 + e * d) > -8.5) d += 0.02; p.lamps.push({ p: new THREE.Vector3(x, -8.4, 60 + e * (d + 0.12)), yaw: e > 0 ? 0 : Math.PI, line: 0, power: 7, shape: 'cage', room: -1, far: 9 }); }
  const hall = p.houses.find(h => h.kind === 'hall'); if (hall) { const r = hall.room, [, , hz] = r.half; for (const e of [-1, 1]) { const q = inRoom(r, 0.5, e * (hz + 0.24)); wall(q.x, 3.35, q.z, r.yaw + (e > 0 ? 0 : Math.PI), 0, 1.5); } }
  for (const e of [-1, 1]) wall(-15.71, 2.05, 60 + e * 2.9 - (e > 0 ? 1.0 : 0), -W, 0, 1.0); wall(-15.29, 2.9, 60, W, 0, 1.1); wall(92, 0.2, -5.54, 0, 1, 1.5); wall(78, 0.2, -94.62, Math.PI, 1, 1.3);
}
/** Local z of a point that lies at world z in a room whose long side runs along world z. */
const inLocal = (r: IndoorInit, z: number) => (z - r.p[2]) * Math.sign(Math.cos(r.yaw));
/** On which side of a passage wall (local x) people walk: +1 or -1. */
export function inner(w: WorldShape, s: SolidInit): 1 | -1 {
  const yaw = yawOf(s), c = Math.cos(yaw), n = -Math.sin(yaw), low = (k: number) => { let y = 0; for (const t of [-0.6, 0, 0.6]) y += heightAt(w, s.p[0] + c * k * 1.3 + Math.sin(yaw) * s.half[2] * t, s.p[2] + n * k * 1.3 + Math.cos(yaw) * s.half[2] * t); return y; };
  return low(1) <= low(-1) ? 1 : -1;
}

const _d = new THREE.Vector3();
/** Light of every lamp at a point, one number per line. `room` = -1 in the open. No shadows: a lamp lights its own room and spills a little into the next. */
export function lampLight(lamps: readonly LampAt[], p: THREE.Vector3, n: THREE.Vector3 | null, room: number, out: THREE.Vector3): THREE.Vector3 {
  out.set(0, 0, 0); for (const l of lamps) {
    const d2 = _d.subVectors(l.p, p).lengthSq(); const far = l.far ?? 8; if (d2 > far * far || (l.room !== room && (l.room < 0 || room < 0 || d2 > 30))) continue;
    const d = Math.sqrt(d2), face = n ? 0.25 + 0.75 * Math.max(0, n.dot(_d) / (d || 1)) : 0.8, e = l.power * face / (0.35 + d2 * 0.55) * (1 - d / far) ** 2; if (l.line === 0) out.x += e; else if (l.line === 1) out.y += e; else out.z += e;
  } return out;
}
