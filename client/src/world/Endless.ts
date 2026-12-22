// The look of Camp Endless on top of what Landmarks and Forest draw from the map: the scrapyard, the quarry, the yard
// between the cabins, and the campfire's tiers. Everything is an instance in the shared batch, so it costs no draw call.
// Big things stand only where the server put a solid of their size (BIG in terrain.ts), so nobody ever walks through a
// wreck. What this file adds by itself is litter that feet step over: nothing of it is higher than 0.22 m.
import * as THREE from 'three';
import design from '../../../shared/game_design.json';
import type { MapId } from '../../../shared/protocol';
import { Fixtures, loadGroups } from './Fixtures';
import { blaze } from './Forest';
import { BIG, bigOf, heightAt, outside, rng, type BigKind, type WorldShape } from './terrain';

type Litter = 'tyre' | 'tin' | 'offcut' | 'planks';
type Piece = BigKind | Litter | 'tier2' | 'tier3';
const LITTER: readonly Litter[] = ['tyre', 'tin', 'offcut', 'planks'];
/** What lies where: zone, thing, how many, and between which distances from the middle of the zone. */
const STREWN: readonly [zone: 'scrapyard' | 'quarry' | 'cabins', what: Litter, count: number, from: number, to: number][] = [
  ['scrapyard', 'tyre', 7, 4.6, 9.2], ['scrapyard', 'tin', 7, 4.4, 9.0], ['scrapyard', 'planks', 3, 4.4, 8.5],
  ['quarry', 'offcut', 15, 2.5, 9.6], ['quarry', 'planks', 2, 3.5, 8], ['quarry', 'tyre', 1, 4, 8],
  ['cabins', 'planks', 5, 1.5, 8.5], ['cabins', 'tin', 2, 3, 8.5], ['cabins', 'tyre', 1, 5, 8.5],
];
/** Size of the fire per tier: embers, the story's campfire, a big fire, a bonfire. */
const BLAZE = [0.3, 1, 1.7, 2.9];
const _c = new THREE.Color();

export class Endless {
  /** Resolves once the models are in. A world that was built earlier is dressed then. */
  readonly ready: Promise<void>;
  private fix: Fixtures; private geo: Record<Piece, number> | null = null; private shape: (WorldShape & { map_id?: MapId }) | null = null;
  private ids: number[] = []; private rings: [tier2: number, tier3: number] | null = null; private tier = 0;

  constructor(scene: THREE.Object3D) {
    this.fix = Fixtures.of(scene);
    this.ready = Promise.all([loadGroups('/assets/world/yard.glb'), loadGroups('/assets/world/hearth.glb')]).then(([yard, hearth]) => {
      const id = (g: THREE.BufferGeometry | null, name: string) => { if (!g) throw new Error(`no ${name} in the yard models`); return this.fix.batch.geometryId(g); };
      this.geo = Object.fromEntries([...[...Object.keys(BIG), ...LITTER].map(k => [k, id(yard(k), k)]), ...['tier2', 'tier3'].map(k => [k, id(hearth(k), k)])]) as Record<Piece, number>;
      if (this.shape) this.build(this.shape);
    });
  }

  /** After every world build, whatever the map: anywhere but in Camp Endless it only clears up after itself. */
  build(w: WorldShape & { map_id?: MapId }): void {
    for (const id of this.ids) this.fix.batch.drop(id); this.ids.length = 0; this.rings = null; this.shape = w; this.fix.batch.dirty = true; this.fix.changed();
    if (w.map_id !== 'endless') { blaze.want = 1; return; }
    if (this.geo) {
      for (const s of w.solids) { const k = bigOf(s); if (k) this.put(k, s.p[0], s.p[1] - s.half[1], s.p[2], 2 * Math.atan2(s.q[1], s.q[3])); }
      this.strew(w);
      const f = w.landmarks.find(l => l.key === 'campfire'); if (f) this.rings = [this.put('tier2', ...f.p, 0.4), this.put('tier3', ...f.p, 0.4)];
    }
    this.setTier(this.tier);
  }

  /** 0 embers, 1 campfire, 2 half a ring of scrap, 3 a bonfire in a closed one. Same light, only stronger and further. */
  setTier(tier: number): void {
    const t = THREE.MathUtils.clamp(Math.round(tier), 0, 3); if (this.shape?.map_id === 'endless') blaze.want = BLAZE[t];
    if (this.rings) { this.fix.batch.show(this.rings[0], t === 2); this.fix.batch.show(this.rings[1], t === 3); if (t !== this.tier) this.fix.changed(); } this.tier = t;
  }

  private put(k: Piece, x: number, y: number, z: number, yaw: number, size = 1): number {
    const n = new THREE.Object3D(); n.position.set(x, y, z); n.rotation.y = yaw; n.scale.setScalar(size); n.updateMatrixWorld(true); _c.setScalar(1);
    const id = this.fix.batch.attachNode(n, this.geo![k], _c, 0); this.ids.push(id); return id;
  }

  /** The same litter for everybody: it depends on nothing but the map. */
  private strew(w: WorldShape) {
    const r = rng(4711), zones = design.maps.endless.zones, taken: [number, number][] = [];
    const clear = (x: number, z: number) => w.indoors.every(h => outside(h, x, z) > 1.1) && w.trees.every(t => Math.hypot(t.p[0] - x, t.p[2] - z) > t.r + 0.8) && w.rocks.every(o => Math.hypot(o.p[0] - x, o.p[2] - z) > Math.max(o.half[0], o.half[2]) + 0.7)
      && w.solids.every(s => { const a = 2 * Math.atan2(s.q[1], s.q[3]); return outside({ p: s.p, half: s.half, yaw: a }, x, z) > 0.75; }) && taken.every(t => Math.hypot(t[0] - x, t[1] - z) > 1.3);
    for (const [zone, what, count, from, to] of STREWN) for (let i = 0, tries = 0; i < count && tries < 200; tries++) {
      const [cx, cz] = zones[zone], a = r() * 6.283, d = from + r() * (to - from), x = cx + Math.sin(a) * d, z = cz + Math.cos(a) * d, yaw = r() * 6.283, size = what === 'tyre' ? 1 : 0.85 + r() * 0.3;
      if (!clear(x, z)) continue; taken.push([x, z]); this.put(what, x, heightAt(w, x, z) - 0.01, z, yaw, size); i++;
    }
  }
}
