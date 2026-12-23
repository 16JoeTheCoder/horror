// St. Jude as the client reads it from the plan in server/src/maps/st_jude.rs: which room a point is in, what that room is made of,
// and where its lamps hang. Every lamp sits on a circuit of its own (textures/kit.ts `jude.circuit`), so a hall can die tube by tube.
import * as THREE from 'three';
import type { IndoorInit, LandmarkInit, WorldInit } from '../../../../shared/protocol';
import type { Look } from '../Mold';
import { heightAt, outside } from '../terrain';

export const CORE = 2.4, DEEP = -4.0, WALK = 4.0, GLASS = 7.0;
/** Where the operator stands. */
export const DESK = new THREE.Vector3(0, CORE, 3.2);
/** The dug ways of `below()`: points and half width. */
export const PASSAGES: readonly { key: string; pts: readonly (readonly [number, number, number])[]; half: number }[] = [
  { key: 'freezer_stairs', pts: [[-9.6, 0, 52.5], [-22, DEEP, 52.5], [-31, DEEP, 52.5]], half: 1.6 },
  { key: 'sub_morgue', pts: [[-34, DEEP, 52], [-34, DEEP, 40]], half: 4 },
  { key: 'ossuary', pts: [[-34, DEEP, 38], [-50.5, DEEP, 38]], half: 1.6 },
  { key: 'service_stairs', pts: [[-50.5, DEEP, 38], [-50.5, DEEP, 18.5], [-50.5, 0, 6]], half: 1.6 },
  { key: 'altar', pts: [[-34, DEEP, 38], [-34, DEEP, 22]], half: 2.6 },
];
/** Circuits: 0 the booth and the basement's one bulb, 1..4 the floodlights of wings A..D, then the tubes. */
export const FLOOD0 = 1, TUBE0 = 5, CIRCUITS = 64;

export type Style = 'hub' | 'tile' | 'cold' | 'fire' | 'hall' | 'padded' | 'linen' | 'ward' | 'bath' | 'boiler' | 'vault' | 'deep' | 'bones';
const L = (layer: Look['layer'], r: number, g: number, b: number, gloss = 0): Look => ({ layer, tint: [r, g, b], gloss });
export interface Skin { wall: Look; low: Look; band: number; floor: Look; ceil: Look }
export const OUT: Look = L('brick', 0.62, 0.52, 0.48), ROOF: Look = L('concrete', 0.32, 0.31, 0.30), TRIM: Look = L('concrete', 0.55, 0.55, 0.53), STEEL: Look = L('metal', 0.55, 0.57, 0.58), DARK: Look = L('metal', 0.16, 0.16, 0.17), RUST: Look = L('metal', 0.42, 0.27, 0.18);
const TILE = L('tile', 0.95, 0.96, 0.94, 0.55), PLASTER = L('plaster', 0.82, 0.86, 0.78), GREEN = L('plaster', 0.62, 0.74, 0.64);
export const SKIN: Record<Style, Skin> = {
  hub: { wall: L('plaster', 0.70, 0.72, 0.66), low: L('concrete', 0.55, 0.56, 0.54), band: 1.3, floor: L('concrete', 0.60, 0.60, 0.57, 0.15), ceil: L('concrete', 0.42, 0.42, 0.42) },
  tile: { wall: TILE, low: TILE, band: 0, floor: L('tile', 0.66, 0.68, 0.66, 0.7), ceil: PLASTER },
  cold: { wall: TILE, low: L('tile', 0.74, 0.80, 0.82, 0.6), band: 1.2, floor: L('tile', 0.56, 0.60, 0.62, 0.7), ceil: L('metal', 0.5, 0.52, 0.54) },
  fire: { wall: L('brick', 0.36, 0.30, 0.28), low: L('brick', 0.24, 0.2, 0.19), band: 1.0, floor: L('concrete', 0.38, 0.36, 0.34), ceil: L('concrete', 0.22, 0.21, 0.2) },
  hall: { wall: PLASTER, low: GREEN, band: 1.25, floor: L('concrete', 0.50, 0.50, 0.47, 0.25), ceil: PLASTER },
  padded: { wall: L('canvas', 0.86, 0.84, 0.76), low: L('canvas', 0.72, 0.68, 0.58), band: 0.4, floor: L('canvas', 0.66, 0.64, 0.58), ceil: PLASTER },
  linen: { wall: PLASTER, low: L('timber', 0.5, 0.42, 0.34), band: 1.0, floor: L('timber', 0.46, 0.38, 0.30), ceil: PLASTER },
  ward: { wall: L('plaster', 0.80, 0.82, 0.70), low: GREEN, band: 1.3, floor: L('tile', 0.62, 0.66, 0.58, 0.4), ceil: PLASTER },
  bath: { wall: L('tile', 0.80, 0.90, 0.86, 0.6), low: L('tile', 0.58, 0.72, 0.70, 0.7), band: 1.4, floor: L('tile', 0.60, 0.66, 0.64, 0.8), ceil: GREEN },
  boiler: { wall: L('brick', 0.70, 0.56, 0.50), low: L('brick', 0.46, 0.38, 0.34), band: 1.0, floor: L('concrete', 0.42, 0.41, 0.39, 0.2), ceil: L('concrete', 0.30, 0.30, 0.30) },
  vault: { wall: L('concrete', 0.56, 0.56, 0.54), low: L('caution', 0.8, 0.75, 0.6), band: 0.35, floor: L('metal', 0.40, 0.40, 0.40), ceil: L('concrete', 0.36, 0.36, 0.36) },
  deep: { wall: L('brick', 0.50, 0.40, 0.36, 0.5), low: L('masonry', 0.36, 0.34, 0.30, 0.7), band: 0.7, floor: L('masonry', 0.30, 0.30, 0.28, 0.8), ceil: L('brick', 0.36, 0.30, 0.28) },
  bones: { wall: L('ossuary', 0.82, 0.76, 0.66), low: L('masonry', 0.36, 0.34, 0.30, 0.7), band: 0.5, floor: L('masonry', 0.30, 0.30, 0.28, 0.8), ceil: L('brick', 0.36, 0.30, 0.28) },
};
const BY_ZONE: Record<string, [Style, number]> = { hub: ['hub', -1], autopsy: ['tile', 0], cold: ['cold', 0], crematorium: ['fire', 0], isolation: ['hall', 1], junction: ['hall', 1], ward: ['ward', 2], baths: ['bath', 2], boilers: ['boiler', 3], vault: ['vault', 3], ossuary: ['bones', 4] };

export interface Room { r: IndoorInit; style: Style; wing: number; floor: number; top: number; key: string }
export interface Lamp { p: THREE.Vector3; room: number; circuit: number; power: number; far: number; warm?: boolean; dir?: THREE.Vector3; wing: number; order: number; kind: 'tube' | 'bulb' | 'flood' | 'warm' }

const _d = new THREE.Vector3();
export class Plan {
  readonly rooms: Room[]; readonly lamps: Lamp[] = []; readonly marks = new Map<string, LandmarkInit[]>();
  /** Tubes of each wing from the hub outward: what a cascade runs along. */
  readonly wings: Lamp[][] = [[], [], [], [], []];
  /** Red lamps that turn in a blackout. */
  readonly strobes: THREE.Vector3[] = [];
  constructor(readonly w: WorldInit) {
    for (const l of w.landmarks) { const a = this.marks.get(l.key); if (a) a.push(l); else this.marks.set(l.key, [l]); }
    this.rooms = w.indoors.map(r => {
      const near = (k: string) => (this.marks.get(k) ?? []).some(l => Math.abs(l.p[0] - r.p[0]) < 0.3 && Math.abs(l.p[2] - r.p[2]) < 0.3);
      let key = near('padded') ? 'padded' : near('linen') ? 'linen' : near('breaker_closet') ? 'closet' : '', size = Infinity;
      if (!key) for (const z of w.zones) { const v = z.half[0] * z.half[2]; if (v < size && outside(z, r.p[0], r.p[2]) < 0.05 && Math.abs(r.p[1] - z.p[1]) < z.half[1] + 0.5) { size = v; key = z.key; } }
      const [style, wing] = key === 'padded' || key === 'linen' ? [key as Style, 1] : key === 'closet' ? ['ward' as Style, 2] : BY_ZONE[key] ?? (r.p[1] < -1 ? ['deep' as Style, 4] : ['hub' as Style, -1]);
      return { r, style, wing, floor: r.p[1] - r.half[1], top: r.p[1] + r.half[1], key };
    });
    this.light();
  }
  one(key: string): LandmarkInit | undefined { return this.marks.get(key)?.[0]; }
  all(key: string): readonly LandmarkInit[] { return this.marks.get(key) ?? []; }
  /** The smallest room around a point, -1 = out in the yard. */
  roomAt(x: number, y: number, z: number, slack = 0): number {
    let best = -1, size = Infinity; this.rooms.forEach((o, i) => { const r = o.r; if (outside(r, x, z) < slack && y > o.floor - 0.6 && y < o.top + 0.35) { const v = r.half[0] * r.half[2]; if (v < size) { size = v; best = i; } } }); return best;
  }
  ground(x: number, z: number): number { return heightAt(this.w, x, z); }

  private light() {
    const add = (o: Omit<Lamp, 'order' | 'room'> & { room?: number }) => { const l: Lamp = { ...o, order: 0, room: o.room ?? this.roomAt(o.p.x, o.p.y - 0.3, o.p.z, 0.05) }; this.lamps.push(l); return l; };
    let next = TUBE0; const tube = (p: THREE.Vector3, wing: number, kind: 'tube' | 'bulb' = 'tube', power = 1) => { if (next >= CIRCUITS) return; const l = add({ p, circuit: next++, power, far: kind === 'tube' ? 9 : 5, wing, kind }); if (wing >= 0) this.wings[wing].push(l); };
    for (const o of this.rooms) {
      const r = o.r, long = r.half[0] > r.half[2] ? 0 : 2, L = r.half[long], W = r.half[2 - long], s = Math.sin(r.yaw), c = Math.cos(r.yaw);
      const at = (a: number, b: number, y: number) => { const x = long === 0 ? a : b, z = long === 0 ? b : a; return new THREE.Vector3(r.p[0] + x * c + z * s, y, r.p[2] - x * s + z * c); };
      const hang = Math.min(o.top - 0.12, o.floor + 4.2);
      if (o.style === 'hub') { for (let i = 0; i < 8; i++) { const a = (i + 0.5) * Math.PI / 4; tube(new THREE.Vector3(Math.sin(a) * 12.5, 4.6, Math.cos(a) * 12.5), -1, 'tube', 2.6); } continue; }
      if (o.style === 'deep' || o.style === 'bones') continue;
      if (o.style === 'padded' || o.style === 'linen' || o.style === 'fire' || o.style === 'vault' && W < 2) { tube(at(0, 0, o.top - 0.15), o.wing, 'bulb', o.style === 'fire' ? 0.5 : 0.7); continue; }
      const n = Math.max(1, Math.round(L * 2 / (W > 5 ? 8.2 : 4.8))), rows = W > 5 ? [-W * 0.45, W * 0.45] : [0];
      for (let i = 0; i < n; i++) for (const b of rows) tube(at((i + 0.5) / n * L * 2 - L, b, hang), o.wing);
    }
    // The booth keeps two of its own and the basement one: both on circuit 0.
    for (const x of [-2.6, 2.6]) add({ p: new THREE.Vector3(x, CORE + 3.7, -1.5), circuit: 0, power: 0.9, far: 8, wing: -1, kind: 'tube' });
    const gen = this.one('generator'); if (gen) add({ p: new THREE.Vector3(gen.p[0] + 1.2, DEEP + 2.6, gen.p[2] - 1.2), circuit: 0, power: 0.55, far: 7, wing: 4, kind: 'bulb' });
    for (let k = 0; k < 4; k++) { const f = this.one(`flood_${k}`); if (f) add({ p: new THREE.Vector3(...f.p), circuit: FLOOD0 + k, power: 9, far: 28, wing: k, kind: 'flood', dir: new THREE.Vector3(Math.sin(f.yaw), -0.22, Math.cos(f.yaw)).normalize() }); }
    const fire = this.one('furnace'); if (fire) add({ p: new THREE.Vector3(fire.p[0] - 0.4, 0.9, fire.p[2]), circuit: 0, power: 5, far: 13, wing: 0, kind: 'warm', warm: true });
    const altar = this.one('altar'); if (altar) add({ p: new THREE.Vector3(altar.p[0], altar.p[1] + 1.3, altar.p[2]), circuit: 0, power: 1.6, far: 7, wing: 4, kind: 'warm', warm: true });
    for (const list of this.wings) { list.sort((a, b) => Math.hypot(a.p.x, a.p.z) - Math.hypot(b.p.x, b.p.z)); list.forEach((l, i) => l.order = i); }
    // Strobes: round the hall, at each wing's door, in the basement.
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; this.strobes.push(new THREE.Vector3(Math.sin(a) * 16.5, 5.2, Math.cos(a) * 16.5)); }
    for (let k = 0; k < 4; k++) { const f = this.one(`flood_${k}`); if (f) this.strobes.push(new THREE.Vector3(f.p[0] + Math.sin(f.yaw) * 7, 2.9, f.p[2] + Math.cos(f.yaw) * 7)); }
    for (const p of [[-34, DEEP + 2.8, 46], [-44, DEEP + 2.8, 38], [-34, DEEP + 2.8, 26], [-50.5, DEEP + 2.8, 26]]) this.strobes.push(new THREE.Vector3(...p));
  }

  /** Light that reaches a point from the lamps: x how much, y which circuit gives most of it, z the warm light. */
  bake(p: THREE.Vector3, n: THREE.Vector3 | null, room: number, out: THREE.Vector3): THREE.Vector3 {
    let best = 0, sum = 0, warm = 0, idx = 0;
    for (const l of this.lamps) {
      const d2 = _d.subVectors(l.p, p).lengthSq(); if (d2 > l.far * l.far || (l.room !== room && (l.room < 0 || room < 0 || d2 > 40))) continue;
      const d = Math.sqrt(d2) || 1e-3, face = n ? 0.2 + 0.8 * Math.max(0, n.dot(_d) / d) : 0.8; let e = l.power * face / (0.5 + d2 * 0.45) * (1 - d / l.far) ** 2;
      if (l.dir) e *= Math.max(0, -_d.dot(l.dir) / d - 0.55) / 0.45 * 1.6;
      if (l.room !== room) e *= 0.35;
      if (l.warm) { warm += e; continue; } sum += e; if (e > best) { best = e; idx = l.circuit; }
    }
    return out.set(Math.min(sum, 3), idx, Math.min(warm, 3));
  }
}
