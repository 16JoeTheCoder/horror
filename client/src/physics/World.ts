// Client Rapier world: same static colliders as the server, kinematic props, ragdolls.
import RAPIER from '@dimforge/rapier3d-compat';
import type { BreakableSnap, PropSnap, StructureSnap } from '../../../shared/protocol';
import { DEFS } from '../build/defs';
import type { WorldShape } from '../world/terrain';

const STATIC = 1, PROP = 2, PLAYER = 4, RAGDOLL = 8, DEBRIS = 16, FLOOR = 32, LEVEL = 64;
const groups = (member: number, filter: number) => ((member << 16) | filter) >>> 0;
/** What a walking player collides with: never teammates, never ragdolls. */
export const G_MOVE = groups(PLAYER, STATIC | PROP);
/** On level ground players walk on a plane instead of the terrain mesh, see G_LEVEL in server/src/world.rs. */
export const G_MOVE_LEVEL = groups(LEVEL, STATIC | PROP | FLOOR);
/** Limbs hit the world and props only. No limb-limb contacts, so ragdolls cannot explode. */
export const G_RAGDOLL = groups(RAGDOLL, STATIC | PROP);
/** Splinters hit the world and props only. Nothing asks for them, so they cannot touch prediction. */
export const G_DEBRIS = groups(DEBRIS, STATIC | PROP);
/** What stops eyes and hands: walls and closed doors. Windows and props do not. */
const G_SIGHT = groups(PLAYER, STATIC);
/** What a new structure may not stand in: the world, closed doors and crates. People are asked separately (build/Rules.ts). */
export const G_BUILD = G_MOVE;
const G_PLAYER_BODY = groups(PLAYER, 0);
const STEP = 1 / 60;

export { RAPIER };
export const initPhysics = () => RAPIER.init();

export class Physics {
  readonly world = new RAPIER.World({ x: 0, y: -14, z: 0 });
  private props = new Map<number, RAPIER.RigidBody>();
  /** The terrain mesh and the level floor. */
  readonly ground = new Set<number>();
  /** What is open while it is on: doors, shutters, and tunnels that have not come down yet. */
  private doors = new Set<number>();
  private breakables = new Map<number, RAPIER.Collider>();
  private structures = new Map<number, RAPIER.Collider>();
  private acc = 0;
  onStep: (() => void)[] = [];

  constructor(readonly shape: WorldShape) {
    this.world.timestep = STEP;
    const g = groups(STATIC, 0xffff), n = shape.grid_res, cm = new Float32Array(n * n);
    for (let ix = 0; ix < n; ix++) for (let iz = 0; iz < n; iz++) cm[iz + ix * n] = shape.heights[iz * n + ix];
    const add = (d: RAPIER.ColliderDesc, as = g) => this.world.createCollider(d.setCollisionGroups(as).setFriction(0.9));
    this.ground.add(add(RAPIER.ColliderDesc.heightfield(n - 1, n - 1, cm, { x: shape.map_size, y: 1, z: shape.map_size }), groups(STATIC, 0xffff & ~LEVEL)).handle);
    this.ground.add(add(new RAPIER.ColliderDesc(new RAPIER.HalfSpace({ x: 0, y: 1, z: 0 })), groups(FLOOR, LEVEL)).handle);
    for (const s of shape.solids) add((s.shape === 'cylinder' ? RAPIER.ColliderDesc.cylinder(s.half[1], s.half[0]) : RAPIER.ColliderDesc.cuboid(...s.half)).setTranslation(...s.p).setRotation({ x: s.q[0], y: s.q[1], z: s.q[2], w: s.q[3] }));
    for (const b of shape.breakables) { if (b.kind !== 'rockfall') this.setBreakable(b.id, true); if (b.kind === 'door' || b.kind === 'shutter' || b.kind === 'rockfall') this.doors.add(b.id); }
    for (const t of shape.trees) add(RAPIER.ColliderDesc.cylinder(t.h / 2, t.r).setTranslation(t.p[0], t.p[1] + t.h / 2 - 0.3, t.p[2]));
    for (const r of shape.rocks) {
      const [x, y, z] = r.half, d = r.kind === 'ball' ? RAPIER.ColliderDesc.ball(x) : r.kind === 'tent' ? RAPIER.ColliderDesc.convexHull(new Float32Array([-x, 0, z, x, 0, z, 0, y, z, -x, 0, -z, x, 0, -z, 0, y, -z]))! : RAPIER.ColliderDesc.cuboid(x, y, z);
      add(d.setTranslation(...r.p).setRotation({ x: 0, y: Math.sin(r.yaw / 2), z: 0, w: Math.cos(r.yaw / 2) }));
    }
    this.world.step();
  }

  /** Closed doors block exactly what they block on the server. Windows count as props there: they stop bodies, not eyes. */
  setBreakable(id: number, whole: boolean) {
    const c = this.breakables.get(id); if (!!c === whole) return;
    if (c) { this.world.removeCollider(c, false); this.breakables.delete(id); return; }
    const b = this.shape.breakables.find(o => o.id === id); if (!b) return;
    const d = RAPIER.ColliderDesc.cuboid(...b.half).setTranslation(b.p[0], b.p[1] + b.half[1], b.p[2]).setRotation({ x: 0, y: Math.sin(b.yaw / 2), z: 0, w: Math.cos(b.yaw / 2) });
    this.breakables.set(id, this.world.createCollider(d.setFriction(0.9).setCollisionGroups(groups(b.kind === 'window' ? PROP : STATIC, 0xffff))));
  }
  syncBreakables(list: BreakableSnap[]) { for (const b of list) this.setBreakable(b.id, b.hp > 0 && !(b.on && this.doors.has(b.id))); }

  /** `WorldData::level_at`: perfectly level at height 0, here and one grid cell around. */
  level(x: number, z: number): boolean {
    const s = this.shape, n = s.grid_res, f = Math.fround, cell = (v: number) => Math.floor(f(f(f(f(v) / s.map_size) + 0.5) * (n - 1))), cx = cell(x), cz = cell(z);
    if (cx < 1 || cz < 1 || cx + 2 >= n || cz + 2 >= n) return false;
    for (let iz = cz - 1; iz <= cz + 2; iz++) for (let ix = cx - 1; ix <= cx + 2; ix++) if (s.heights[iz * n + ix] !== 0) return false;
    return true;
  }
  /** Colliders people can climb, and how high they are: watch platforms. */
  readonly tops = new Map<number, number>();
  /** The full list, whenever the server sends one. Solid structures block exactly what they block there: a box on its bottom centre. */
  syncStructures(list: readonly StructureSnap[]) {
    for (const s of list) {
      const d = DEFS[s.kind]; if (!d.solid || this.structures.has(s.id)) continue;
      const c = RAPIER.ColliderDesc.cuboid(...d.half).setTranslation(s.p[0], s.p[1] + d.half[1], s.p[2]).setRotation({ x: 0, y: Math.sin(s.yaw / 2), z: 0, w: Math.cos(s.yaw / 2) });
      const col = this.world.createCollider(c.setFriction(0.9).setCollisionGroups(groups(STATIC, 0xffff))); this.structures.set(s.id, col);
      if (s.kind === 'platform') this.tops.set(col.handle, s.p[1] + 2 * d.half[1]);
    }
    if (this.structures.size) for (const id of this.structures.keys()) if (!list.some(s => s.id === id)) this.dropStructure(id);
  }
  /** `structure_hit` with `destroyed`: gone before its debris appears, not with the snapshot after it. */
  dropStructure(id: number) { const c = this.structures.get(id); if (c) { this.tops.delete(c.handle); this.world.removeCollider(c, false); this.structures.delete(id); } }

  playerCollider(halfHeight: number, radius: number) {
    return this.world.createCollider(RAPIER.ColliderDesc.capsule(halfHeight, radius).setCollisionGroups(G_PLAYER_BODY));
  }

  setProps(list: PropSnap[]) {
    for (const s of list) {
      let b = this.props.get(s.id);
      const p = { x: s.p[0], y: s.p[1], z: s.p[2] }, q = { x: s.q[0], y: s.q[1], z: s.q[2], w: s.q[3] };
      if (!b) {
        b = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(p.x, p.y, p.z).setRotation(q));
        const d = s.kind === 'crate' ? RAPIER.ColliderDesc.cuboid(...s.half) : RAPIER.ColliderDesc.cylinder(s.half[1], s.half[0]);
        this.world.createCollider(d.setCollisionGroups(groups(PROP, 0xffff)), b); this.props.set(s.id, b);
      }
      b.setNextKinematicTranslation(p); b.setNextKinematicRotation(q);
    }
  }

  update(dt: number) {
    this.acc = Math.min(this.acc + dt, 0.1);
    while (this.acc >= STEP) { this.acc -= STEP; this.world.step(); for (const f of this.onStep) f(); }
  }
  /** One ray for every question: casting copies it, and nothing keeps it. */
  private beam = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  private aim(x: number, y: number, z: number, dx: number, dy: number, dz: number) { const r = this.beam; r.origin.x = x; r.origin.y = y; r.origin.z = z; r.dir.x = dx; r.dir.y = dy; r.dir.z = dz; return r; }
  /** Distance to the first world or prop surface along a unit direction. */
  ray(o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, max: number): number {
    const h = this.world.castRay(this.aim(o.x, o.y, o.z, d.x, d.y, d.z), max, true, undefined, G_MOVE);
    return h ? h.timeOfImpact : max;
  }
  /** Is there a wall or a closed door between o and o + d? Same filter as the server's reach and sight checks. */
  walled(o: { x: number; y: number; z: number }, dx: number, dy: number, dz: number): boolean {
    return this.world.castRay(this.aim(o.x, o.y, o.z, dx, dy, dz), 1, true, undefined, G_SIGHT) !== null;
  }
  dispose() { this.world.free(); }
}
