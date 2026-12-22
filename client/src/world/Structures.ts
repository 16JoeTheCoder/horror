// What players build. Models are three states of one thing (tools/sculta/buildables; the house rules are at the top of
// barricade.sculta): whole, below two thirds and below one third of its hit points. All of them are instances in the
// shared batch of Fixtures.ts, so 80 structures of six kinds are one draw call per pass.
import * as THREE from 'three';
import type { BuildKind, StructureSnap } from '../../../shared/protocol';
import { DULL, Fixtures, type Lamp, lampLevel, loadGroups, strike } from './Fixtures';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const KINDS: readonly BuildKind[] = ['barricade', 'spikes', 'platform', 'floodlight', 'bench', 'boards'];
/** How far a blow rocks it (radians about its long side), how fast, and how long it takes to come to rest. Boards are nailed to a wall and only jump. */
const ROCK: Record<BuildKind, [rock: number, speed: number, rest: number]> = { barricade: [0.050, 34, 0.45], spikes: [0.030, 40, 0.3], platform: [0.012, 30, 0.4], floodlight: [0.035, 13, 1.2], bench: [0.035, 36, 0.4], boards: [0.0, 62, 0.35] };
/** Height of the lamps in floodlight.sculta. */
const LAMP_UP = 3.72;
const _c = new THREE.Color(), _q = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0), UP = new THREE.Vector3(0, 1, 0);

interface Model { body: number[]; lamp: number[] }
interface Unit { s: StructureSnap; node: THREE.Object3D; body: number; lamp: number; light: Lamp | null; stage: number; hp: number; shake: number; warm: number; glow: number; phase: number; seen: number }

const stageOf = (hp: number) => hp > 2 / 3 ? 0 : hp > 1 / 3 ? 1 : 2;

export class Structures {
  /** Resolves once the models are in. What was synced before appears then. */
  readonly ready: Promise<void>;
  private fix: Fixtures; private models: Record<BuildKind, Model> | null = null;
  private ghosts = {} as Record<BuildKind, THREE.BufferGeometry>;
  private units = new Map<number, Unit>(); private list: Unit[] = []; private last: readonly StructureSnap[] = []; private pass = 0; private t = 0;

  constructor(scene: THREE.Object3D) {
    this.fix = Fixtures.of(scene);
    // The ghosts exist at once, as a single point, and get their shape when the files are in.
    for (const k of KINDS) this.ghosts[k] = fill(new THREE.BufferGeometry(), new Float32Array(9), new Float32Array(9).fill(1), new Float32Array(9));
    this.ready = Promise.all(KINDS.map(async kind => {
      const take = await loadGroups(`/assets/buildables/${kind}.glb`), stakes = take('stakes'), id = (g: THREE.BufferGeometry | null) => { if (!g) throw new Error(`${kind}.glb lacks a stage`); return this.fix.batch.geometryId(g); };
      const stage = [0, 1, 2].map(i => take(`stage${i}`)), body = stage.map(g => g && stakes ? mergeGeometries([g, stakes]) : g), lamp = [0, 1, 2].map(i => take(`lamp${i}`)).filter(g => g !== null);
      const whole = lamp.length ? mergeGeometries([stage[0]!, lamp[0]]) : stage[0]!, paint = whole.attributes.aPaint, rgb = new Float32Array(paint.count * 3); for (let i = 0; i < paint.count; i++) { rgb[i * 3] = paint.getX(i); rgb[i * 3 + 1] = paint.getY(i); rgb[i * 3 + 2] = paint.getZ(i); }
      const model: Model = { body: body.map(id), lamp: lamp.map(id) }; fill(this.ghosts[kind], whole.attributes.position.array as Float32Array, whole.attributes.normal.array as Float32Array, rgb);
      return [kind, model] as const;
    })).then(all => { this.models = Object.fromEntries(all) as Record<BuildKind, Model>; this.sync(this.last); });
  }

  /** Position, normal and vertex colour of the whole thing (without the stakes below ground), foot at the origin, front +Z. The same object for good: never dispose it. */
  ghost(kind: BuildKind): THREE.BufferGeometry { return this.ghosts[kind]; }

  /** The full list, whenever the server sends one. An empty list when the world changes. */
  sync(list: readonly StructureSnap[]): void {
    this.last = list; if (!this.models) return; const fresh = this.pass++ > 0;
    for (const s of list) {
      let u = this.units.get(s.id); if (!u) { u = this.raise(s); if (fresh) u.shake = 1; } // still trembling from the last nail
      u.seen = this.pass; if (u.hp === s.hp) continue; u.hp = s.hp;
      const stage = stageOf(s.hp); if (stage === u.stage) continue; u.stage = stage; const m = this.models[s.kind], b = this.fix.batch;
      b.setGeometryIdAt(u.body, m.body[stage]); if (u.lamp >= 0) b.setGeometryIdAt(u.lamp, m.lamp[stage]); b.dirty = true; this.fix.changed();
    }
    if (this.units.size === list.length) return;
    for (let i = this.list.length - 1; i >= 0; i--) if (this.list[i].seen !== this.pass) this.raze(i);
  }

  /** A blow. Repeated ones keep it shaking. */
  hit(id: number): void { const u = this.units.get(id); if (u) u.shake = 1; }

  update(dt: number, _camera: THREE.Vector3): void {
    this.t = (this.t + dt) % 1000;
    for (let i = 0; i < this.list.length; i++) {
      const u = this.list[i]; if (u.shake > 0) { u.shake = Math.max(0, u.shake - dt / ROCK[u.s.kind][2]); this.pose(u); }
      if (!u.light) continue; u.warm = Math.min(1, u.warm + dt / 0.9); const k = strike(u.warm, u.stage, u.phase, this.t);
      if (Math.abs(k - u.glow) >= 0.02) { u.glow = k; this.fix.glass(u.lamp, k); } u.light.level = lampLevel(u.glow, u.stage);
    }
  }

  private raise(s: StructureSnap): Unit {
    const m = this.models![s.kind], b = this.fix.batch, node = new THREE.Object3D(), stage = stageOf(s.hp); _c.setScalar(1);
    const u: Unit = { s, node, body: b.attachNode(node, m.body[stage], _c, 0), lamp: m.lamp.length ? b.attachNode(node, m.lamp[stage], _c, DULL) : -1, light: null, stage, hp: s.hp, shake: 0, warm: 0, glow: 0, phase: s.id * 0.618 % 1, seen: 0 };
    if (u.lamp >= 0) { this.fix.glass(u.lamp, 0); this.fix.hang(u.light = { at: new THREE.Vector3().fromArray(s.p), yaw: s.yaw, up: LAMP_UP, on: true, level: 0 }); }
    this.units.set(s.id, u); this.list.push(u); this.pose(u); this.fix.changed(); return u;
  }
  private raze(i: number) {
    const u = this.list[i]; this.list[i] = this.list[this.list.length - 1]; this.list.pop(); this.units.delete(u.s.id);
    this.fix.batch.drop(u.body); if (u.lamp >= 0) this.fix.batch.drop(u.lamp); if (u.light) this.fix.unhang(u.light); this.fix.batch.dirty = true; this.fix.changed();
  }
  private pose(u: Unit) {
    const n = u.node, [rock, speed] = ROCK[u.s.kind], k = u.shake * u.shake, a = Math.sin(this.t * speed + u.phase * 6) * k; n.position.fromArray(u.s.p); n.quaternion.setFromAxisAngle(UP, u.s.yaw);
    if (k > 0) { n.quaternion.multiply(_q.setFromAxisAngle(X, a * rock)); const d = Math.sin(this.t * 62 + u.phase * 6) * 0.018 * k; n.position.x += Math.sin(u.s.yaw) * d; n.position.z += Math.cos(u.s.yaw) * d; }
    n.updateMatrixWorld(true); this.fix.batch.dirty = true;
  }
}

function fill(g: THREE.BufferGeometry, position: Float32Array, normal: Float32Array, color: Float32Array) {
  g.setAttribute('position', new THREE.BufferAttribute(position, 3)); g.setAttribute('normal', new THREE.BufferAttribute(normal, 3)); g.setAttribute('color', new THREE.BufferAttribute(color, 3)); g.computeBoundingSphere(); g.computeBoundingBox(); return g;
}
