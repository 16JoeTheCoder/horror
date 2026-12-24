// The steel lockers people hide in. The door swings when somebody gets in or out and falls shut behind them; who sits inside
// is not drawn (App hides them), and the one you sit in yourself is not drawn either: there the slats are the picture
// (fps). All of them are one draw call on the surfaces of the kit, so that they stand in the light of the lamps like the walls.
import * as THREE from 'three';
import type { GameEvent, HideSnap, InteractInit, WorldInit } from '../../../shared/protocol';
import { judeMaterial, kitMaterial } from '../textures/kit';
import { Batch, type Piece } from '../world/Batch';
import { loadKit, mote } from '../world/Mold';
import { lampLight, placesOf } from '../world/Places';
import { Plan } from '../world/jude/plan';
import { Site } from '../world/jude/Site';
import { outside, type WorldShape } from '../world/terrain';

/** Hinge in locker.sculta, how far the door opens (radians), and seconds: open, stand, shut. */
const HINGE = new THREE.Vector3(-0.355, 0, 0.325), WIDE = 1.75, OPEN = 0.16, STAND = 0.30, SHUT = 0.42;
/** HideSnap.open of a door held a crack open, the 15 degrees that is, and how fast a door follows the server, a second. */
const PEEK = 0.15, CRACK = 15 * Math.PI / 180, FOLLOW = 9;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _n = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0);
interface Unit { id: number; root: THREE.Matrix4; body: number; door: number; angle: number; t: number; rest: number; /** What the server says: how far it stands open (radians), and torn open by something. */ want: number; torn: boolean }

export class Lockers {
  /** Resolves once the model is in. A world that was built earlier gets its lockers then. */
  readonly ready: Promise<void>;
  private batch: Batch; private geo: [THREE.BufferGeometry, THREE.BufferGeometry] | null = null; private w: WorldShape | null = null; private units: Unit[] = []; private mine = 0;
  constructor(private scene: THREE.Object3D) { this.batch = this.make([]); this.ready = loadKit('/assets/world/locker.glb').then(take => { this.geo = [take('body'), take('door')]; if (this.w) this.build(this.w); }); }
  private make(pieces: Piece[]) { const b = new Batch(this.w?.map_id === 'st_jude' ? judeMaterial() : kitMaterial(), [], pieces.length ? pieces : [{ g: mote() }], { name: 'lockers', tint: true, cast: true, far: 45 }); b.mesh.visible = pieces.length > 0; this.scene.add(b.mesh); return b; }
  /** On every world build. */
  build(w: WorldShape) {
    this.w = w; this.units = []; this.mine = 0; const pieces: Piece[] = [], P = placesOf(w), jude = w.map_id === 'st_jude' ? new Plan(w as WorldInit) : null, sight = jude && this.geo ? new Site(jude).sight : null, sum = new THREE.Vector3(), nm = new THREE.Matrix3();
    if (this.geo) for (const t of w.interacts as readonly InteractInit[]) {
      if (t.kind !== 'locker') continue; const root = new THREE.Matrix4().makeRotationY(t.yaw).setPosition(t.p[0], t.p[1] - 1, t.p[2]), room = jude ? jude.roomAt(t.p[0], t.p[1], t.p[2], 0.1) : w.indoors.findIndex(i => outside(i, t.p[0], t.p[2]) < 0.1), k = 0.86 + 0.28 * ((t.id * 0.618) % 1);
      const lit = (src: THREE.BufferGeometry, at: THREE.Matrix4) => { const g = src.clone(), a = g.attributes.position, n = g.attributes.normal, l = g.attributes.aLamp, flood = sight ? new Uint8Array(a.count * 4) : null; nm.getNormalMatrix(at); for (let i = 0; i < a.count; i++) { _p.fromBufferAttribute(a, i).applyMatrix4(at); _n.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); if (jude) jude.bake(_p, _n, room, sum); else lampLight(P.lamps, _p, _n, room, sum); l.setXYZ(i, sum.x, sum.y, sum.z); if (flood) sight!.floods(_p.addScaledVector(_n, 0.12), _n, flood, i * 4); } if (flood) g.setAttribute('aFlood', new THREE.BufferAttribute(flood, 4, true)); return g; };
      const u: Unit = { id: t.id, root, body: pieces.length, door: pieces.length + 1, angle: (t.id * 7) % 4 === 0 ? 0.07 : 0, t: -1, rest: (t.id * 7) % 4 === 0 ? 0.07 : 0, want: 0, torn: false }, tint = new THREE.Color(k, k, k); this.units.push(u); // one in four never quite closed
      pieces.push({ g: lit(this.geo[0], root), at: root, tint, open: 0 }, { g: lit(this.geo[1], leaf(u, u.rest).clone()), at: _m.clone(), tint, open: 0 });
    }
    sight?.forget(); this.batch.dispose(); this.batch = this.make(pieces);
  }
  /** The `interact` event of a locker, key `in` or `out`. */
  event(e: GameEvent) { if (e.kind !== 'interact' || e.what !== 'locker') return; for (const u of this.units) if (u.id === e.id) u.t = 0; }
  /** `Snapshot.hides`, whenever there is one: every door that is not simply shut. */
  hides(list: readonly HideSnap[]) {
    for (const u of this.units) { const s = list.find(x => x.id === u.id), torn = !!s?.forced; u.want = !s || s.open <= 0 ? 0 : s.open <= PEEK + 0.01 ? CRACK * s.open / PEEK : WIDE * s.open; if (torn && !u.torn) u.t = -1; u.torn = torn; }
  }
  /** `mine` = PlayerSnap.locker of whoever holds the camera, 0 = none. */
  update(dt: number, mine: number) {
    if (mine !== this.mine) { this.mine = mine; for (const u of this.units) for (const id of [u.body, u.door]) this.batch.mesh.setVisibleAt(this.batch.ids[id], u.id !== mine); }
    for (const u of this.units) {
      if (u.t < 0) { // nothing swings: it goes to where the server has it, and one that is torn open flies
        const to = Math.max(u.want, u.rest); if (Math.abs(to - u.angle) < 1e-3) continue; u.angle = Math.abs(to - u.angle) < 4e-3 ? to : u.angle + (to - u.angle) * (1 - Math.exp(-dt * (u.torn ? 3 : 1) * FOLLOW)); this.batch.mesh.setMatrixAt(this.batch.ids[u.door], leaf(u, u.angle)); continue;
      }
      u.t += dt; const t = u.t, end = OPEN + STAND + SHUT; let a: number;
      if (t < OPEN) a = WIDE * (1 - (1 - t / OPEN) ** 2); else if (t < OPEN + STAND) a = WIDE; else if (t < end) { const x = (t - OPEN - STAND) / SHUT; a = WIDE * (1 - x * x); }
      else { a = 0.05 * Math.exp(-(t - end) * 9) * Math.abs(Math.sin((t - end) * 26)); if (t > end + 0.5) { u.t = -1; a = 0; } } // it hits the frame and rattles
      this.batch.mesh.setMatrixAt(this.batch.ids[u.door], leaf(u, u.angle = Math.max(a, u.rest, u.want)));
    }
  }
  dispose() { this.batch.dispose(); for (const g of this.geo ?? []) g.dispose(); }
}
/** Where the door is at an angle. The matrix is reused. */
function leaf(u: Unit, angle: number) { return _m.compose(HINGE, _q.setFromAxisAngle(UP, -angle), _s).premultiply(u.root); }
