// Doors, windows, fuse boxes and floodlights. Models are three states of one thing (tools/sculta/world), drawn from the
// shared batch in Fixtures.ts; the panes are a second call because they are see-through.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BreakableInit, BreakableKind, BreakableSnap, DoorSnap, IndoorInit, Vec3 } from '../../../shared/protocol';
import { COVER } from '../entities/partMaterial';
import { triMaterial } from '../textures/triplanar';
import { DULL, Fixtures, type Lamp, lampLevel, loadGroups, strike } from './Fixtures';
import { outside, rng, type WorldShape } from './terrain';

/** What a thing is drawn as: the widest shutter is the blast door, and the one of exactly this size shuts a crypt. */
type Look = BreakableKind | 'blast' | 'portcullis';
const GATE: Vec3 = [1.7, 1.3, 0.12];
const lookOf = (b: BreakableInit): Look => b.kind !== 'shutter' ? b.kind : b.half[1] > 1.5 ? 'blast' : GATE.every((v, i) => Math.abs(v - b.half[i]) < 2e-3) ? 'portcullis' : b.kind;
/** Half sizes the models were built to. Others are stretched to their collider. */
const MODEL: Record<Look, Vec3> = { door: [0.55, 1.05, 0.05], window: [0.6, 0.45, 0.05], fusebox: [0.3, 0.4, 0.12], floodlight: [0.35, 1.6, 0.35], support: [0.13, 1.35, 0.13], rockfall: [1.95, 1.4, 1.5], shutter: [1.5, 1.3, 0.1], drum: [0.29, 0.44, 0.29], blast: [2.2, 1.6, 0.12], portcullis: GATE };
/** Below these shares of its hit points a thing shows its second and its third state. */
const HURT = 0.85, WRECKED = 0.45, PANES = 48;
/** An open door hangs this far into the house (radians) and takes this long to get there. */
const AJAR = 1.7, SWING_SEC = 0.25;
/** A shutter runs for this long, and a roof that comes down falls this far in this time. */
/** A portcullis falls in no time and is hauled up tooth by tooth. */
const DROP_SEC = 0.42, HAUL_SEC = 2.4, TEETH = 9;
const SHUTTER_SEC = 1, FALL_M = 2.6, FALL_SEC = 0.24;
/** Height of the lamps in floodlight.sculta. */
const LAMP_UP = 2.98;
const _c = new THREE.Color(), _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _h = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

interface Model { body: THREE.BufferGeometry[]; lamp: THREE.BufferGeometry[] }
interface Unit { b: BreakableInit; node: THREE.Object3D; body: number; lamp: number; pane: number; cover: number; hp: number; on: boolean; stage: number; shake: number; push: number; glow: number; warm: number; phase: number; /** Doors and shutters: 0 shut .. 1 open. Rock: 1 up .. 0 down. */ swing: number; known: boolean; /** Something wants in: 0..1 of the time it needs. */ bash: number; /** Floodlights only. */ light: Lamp | null }

let models: Promise<Record<Look, Model>> | null = null;
async function loadModels(): Promise<Record<Look, Model>> {
  const out = {} as Record<Look, Model>;
  await Promise.all((Object.keys(MODEL) as Look[]).map(async kind => {
    // What cannot be hurt, or not twice, has fewer states.
    const take = await loadGroups(`/assets/world/${kind}.glb`), first = take('stage0')!, second = take('stage1') ?? first, body = [first, second, take('stage2') ?? second], lamp = [0, 1, 2].map(i => take(`lamp${i}`)).filter(g => g !== null);
    if (body.some(g => !g)) throw new Error(`${kind}.glb lacks a stage`); out[kind] = { body, lamp };
  }));
  return out;
}

export class Breakables {
  private fix: Fixtures; readonly batch: Fixtures['batch'];
  /** Resolves once the models are in. A world that was built earlier gets its doors then. */
  readonly ready: Promise<void>;
  private panes = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2), paneMaterial(), PANES);
  private crack = new THREE.InstancedBufferAttribute(new Float32Array(PANES * 4), 4);
  private assets: Record<Look, Model> | null = null; private shape: WorldShape | null = null;
  private units = new Map<number, Unit>(); private list: Unit[] = []; private glazed: Unit[] = [];
  private t = 0; private said: readonly BreakableSnap[] = [];

  constructor(scene: THREE.Object3D) {
    this.fix = Fixtures.of(scene); this.batch = this.fix.batch;
    const g = this.panes.geometry; g.setAttribute('aCrack', this.crack); g.setAttribute('aHalf', new THREE.InstancedBufferAttribute(new Float32Array(PANES * 2).fill(0.5), 2)); g.deleteAttribute('uv');
    this.panes.name = 'panes'; this.panes.count = 0; this.panes.frustumCulled = false; this.panes.renderOrder = 2; this.panes.matrixAutoUpdate = false; scene.add(this.panes);
    this.ready = (models ??= loadModels()).then(a => {
      this.assets = a; for (const k of Object.values(a)) for (const g of [...k.body, ...k.lamp]) this.batch.geometryId(g); // uploaded now, not at the first door
      if (this.shape) { const said = this.said; this.build(this.shape); this.sync(said); } // the list came once and will not come again
    });
  }

  build(w: WorldShape): void {
    this.said = [];
    for (const u of this.list) { this.batch.drop(u.body); if (u.lamp >= 0) this.batch.drop(u.lamp); if (u.light) this.fix.unhang(u.light); }
    this.units.clear(); this.list.length = this.glazed.length = 0; this.fix.changed(); this.shape = w;
    if (this.assets) for (const b of w.breakables) {
      const model = this.assets[lookOf(b)], node = new THREE.Object3D(), size = MODEL[lookOf(b)]; node.position.fromArray(b.p); node.rotation.y = b.yaw; node.scale.set(b.half[0] / size[0], b.half[1] / size[1], b.half[2] / size[2]); node.updateMatrixWorld(true);
      _c.setScalar(1); const cover = coverOf(b, w.indoors), body = this.batch.attachNode(node, this.batch.geometryId(model.body[0]), _c, cover);
      const lamp = model.lamp.length ? this.batch.attachNode(node, this.batch.geometryId(model.lamp[0]), _c, DULL) : -1;
      const u: Unit = { b, node, body, lamp, pane: -1, cover, hp: 1, on: false, stage: 0, shake: 0, push: 1, glow: -1, warm: 0, phase: (b.id * 0.618) % 1, swing: 0, known: false, bash: 0, light: null };
      if (b.kind === 'floodlight') this.fix.hang(u.light = { at: new THREE.Vector3().fromArray(b.p), yaw: b.yaw, up: LAMP_UP * node.scale.y, on: false, level: 0 });
      if (b.kind === 'window' && this.glazed.length < PANES) { u.pane = this.glazed.length; this.glazed.push(u); }
      if (b.kind === 'rockfall') { u.on = true; u.swing = 1; this.batch.show(body, false); } // a tunnel until it is not
      this.units.set(b.id, u); this.list.push(u); this.shine(u, 0);
    }
    this.glaze();
  }

  /** The full list, whenever the server sends one. `on` = powered, and for a door = open. */
  sync(list: readonly BreakableSnap[]): void {
    this.said = list;
    for (const s of list) {
      const u = this.units.get(s.id); if (!u) continue; const fresh = !u.known; u.known = true; if (u.hp === s.hp && u.on === s.on) continue;
      const was = u.hp > 0, whole = s.hp > 0, turned = u.on !== s.on; u.on = s.on; if (turned && u.b.kind === 'rockfall') { this.batch.show(u.body, !s.on); u.swing = s.on || !fresh ? 1 : 0; this.hang(u, u.swing); this.fix.changed(); continue; }
      // Whoever joins late finds it open.
      if (turned && fresh && u.b.kind === 'shutter') this.hang(u, +s.on); if (u.hp !== s.hp) { u.hp = s.hp; this.state(u); } if (was !== whole) this.show(u, whole);
    }
  }

  /** `Snapshot.bashed`, whenever there is one: the doors something is beating on, and how near they are to giving way. */
  bashed(list: readonly DoorSnap[]): void { for (const u of this.list) if (u.bash) u.bash = 0; for (const s of list) { const u = this.units.get(s.id); if (u) u.bash = s.bash; } }

  /** A blow that it survived, or not yet known to have broken it. */
  hit(id: number, p: Vec3): void {
    const u = this.units.get(id); if (!u || u.hp <= 0) return; _v.fromArray(p).sub(u.node.position).applyAxisAngle(UP, -u.b.yaw); u.shake = 1; u.push = _v.z > 0 ? -1 : 1;
    if (u.pane >= 0 && !this.crack.getZ(u.pane)) { this.crack.setX(u.pane, THREE.MathUtils.clamp(_v.x, -u.b.half[0] * 0.8, u.b.half[0] * 0.8)); this.crack.setY(u.pane, THREE.MathUtils.clamp(_v.y - u.b.half[1], -u.b.half[1] * 0.8, u.b.half[1] * 0.8)); this.crack.needsUpdate = true; }
  }

  /** Gone on this very frame. Physics/Debris.ts throws the pieces. */
  shatter(id: number): void { const u = this.units.get(id); if (u && u.hp > 0) { u.hp = 0; u.on = false; this.show(u, false); } }

  update(dt: number, camera: THREE.Vector3): void {
    this.t += dt; let glass = false;
    for (const u of this.list) {
      if (u.hp <= 0) continue;
      // Blow after blow, faster and harder towards the end; from outside, so the leaf jumps into the house.
      if (u.bash > 0) { const every = 0.75 - 0.4 * u.bash; if (this.t % every < dt) { u.shake = 0.75 + 0.95 * u.bash; u.push = 1; } }
      if (u.shake > 0) { u.shake = Math.max(0, u.shake - dt * (u.b.kind === 'floodlight' ? 0.7 : 2.6)); this.pose(u); if (u.pane >= 0) glass = true; }
      const run = u.b.kind === 'door' ? SWING_SEC : u.b.kind === 'shutter' ? lookOf(u.b) === 'portcullis' ? u.on ? HAUL_SEC : DROP_SEC : SHUTTER_SEC : u.b.kind === 'rockfall' && !u.on ? FALL_SEC : 0;
      if (run && u.swing !== +u.on) { this.hang(u, THREE.MathUtils.clamp(u.swing + (u.on ? dt : -dt) / run, 0, 1)); if (u.swing === 0 && (u.b.kind === 'rockfall' || lookOf(u.b) === 'portcullis')) u.shake = 1; }
      if (u.lamp < 0) continue;
      u.warm = u.on ? Math.min(1, u.warm + dt / 0.9) : 0; const t = this.t * 9 + u.phase * 40;
      this.shine(u, u.light ? strike(u.warm, u.stage, u.phase, this.t) : u.stage === 2 && Math.sin(t * 1.7) * Math.sin(t * 0.61 + 2) * Math.sin(t * 0.23 + u.phase * 9) <= 0 ? 0 : u.warm);
      if (u.light) { u.light.on = u.on; u.light.level = lampLevel(u.glow, u.stage); }
    }
    if (glass) this.glaze(); this.fix.update(dt, camera);
  }

  // ---------- one thing ----------
  private state(u: Unit) {
    const stage = u.hp > HURT ? 0 : u.hp > WRECKED ? 1 : 2, m = this.assets?.[lookOf(u.b)];
    if (u.pane >= 0) { this.crack.setZ(u.pane, u.hp >= 1 ? 0 : 1 + stage); this.crack.needsUpdate = true; }
    if (stage === u.stage || !m) return; u.stage = stage; this.batch.setGeometryIdAt(u.body, this.batch.geometryId(m.body[stage])); if (u.lamp >= 0) this.batch.setGeometryIdAt(u.lamp, this.batch.geometryId(m.lamp[stage])); this.batch.dirty = true;
  }
  private show(u: Unit, on: boolean) {
    this.batch.show(u.body, on); if (u.lamp >= 0) this.batch.show(u.lamp, on); this.batch.dirty = true; u.shake = u.warm = 0; if (on) this.hang(u, (u.b.kind === 'door' || u.b.kind === 'shutter') && u.on ? 1 : 0); if (u.pane >= 0) this.glaze();
    if (u.light) u.light.on = on && u.on; this.fix.changed(); // a doorway lets the floodlights in
  }
  /** Turns the leaf. An open one stands inside with both faces, so the moon must leave its front as well. */
  private hang(u: Unit, swing: number) {
    const was = u.swing; u.swing = swing; if (u.cover === COVER.back && was > 0.5 !== swing > 0.5) { _c.setScalar(1); this.batch.paint(u.body, _c, swing > 0.5 ? COVER.all : COVER.back); }
    if (was !== swing && (swing === 0 || swing === 1)) this.fix.changed(); // the floodlights see it once it rests
    this.pose(u);
  }
  /** Doors rattle in their frame, lamps sway on their mast. */
  private pose(u: Unit) {
    const b = u.b, k = u.shake * u.shake * u.push, n = u.node; n.position.fromArray(b.p); n.rotation.set(0, b.yaw, 0);
    if (k) { if (b.kind === 'floodlight') { const a = Math.sin(this.t * 13) * 0.05 * k; n.rotation.set(a * Math.cos(b.yaw), b.yaw, -a * Math.sin(b.yaw)); } else { const d = Math.sin(this.t * 62) * 0.022 * k + 0.010 * k; n.position.x += Math.sin(b.yaw) * d; n.position.z += Math.cos(b.yaw) * d; n.rotation.y += Math.sin(this.t * 47) * 0.012 * k; } }
    if (b.kind === 'shutter') {
      // Rolled up into its box, foot first. The blast door goes down into the ground, which hides it for good.
      if (lookOf(b) === 'portcullis') { const k = u.on ? (Math.floor(u.swing * TEETH) + Math.min(1, u.swing * TEETH % 1 * 2.5)) / TEETH : 1 - (1 - u.swing) ** 2; n.position.y += (b.half[1] * 2 - 0.16) * Math.min(1, k); n.updateMatrixWorld(true); this.batch.dirty = true; return; } // up into the mound, all but its points
      const e = u.swing * u.swing * (3 - 2 * u.swing); if (lookOf(b) === 'blast') n.position.y -= b.half[1] * 2.02 * e; else { const left = 1 - 0.95 * e; n.scale.y = b.half[1] / MODEL.shutter[1] * left; n.position.y += b.half[1] * 2 * (1 - left); }
      if (u.swing > 0 && u.swing < 1) n.position.x += Math.sin(this.t * 71) * 0.004;
    } else if (b.kind === 'rockfall') { const down = 1 - u.swing; n.position.y += FALL_M * (1 - down * down); }
    else if (u.swing > 0) {
      // About the hinges: the edge at -X, on the inner face, so that the leaf clears the wall it turns into.
      const e = u.swing * u.swing * (3 - 2 * u.swing); _v.set(b.half[0], 0, b.half[2]).applyAxisAngle(UP, AJAR * e + Math.sin(this.t * 47) * 0.03 * k).add(_h.set(-b.half[0], 0, -b.half[2])).applyAxisAngle(UP, b.yaw);
      n.position.fromArray(b.p).add(_v); n.rotation.set(0, b.yaw + AJAR * e + Math.sin(this.t * 47) * 0.03 * k, 0);
    }
    n.updateMatrixWorld(true); this.batch.dirty = true;
  }
  private shine(u: Unit, k: number) {
    if (u.lamp < 0 || Math.abs(k - u.glow) < 0.02) return; u.glow = k; this.fix.glass(u.lamp, k, !u.light);
  }
  /** Writes every whole pane. Few and rare: only while one shudders or after one went. */
  private glaze() {
    let n = 0; const half = this.panes.geometry.attributes.aHalf as THREE.InstancedBufferAttribute;
    for (const u of this.glazed) {
      if (u.hp <= 0) continue; const [x, y] = u.b.half;
      // Slots close up, so what a pane knows about its cracks moves with it.
      if (u.pane !== n) { this.crack.setXYZW(n, this.crack.getX(u.pane), this.crack.getY(u.pane), this.crack.getZ(u.pane), u.phase); u.pane = n; } else this.crack.setW(n, u.phase);
      half.setXY(n, x, y); this.panes.setMatrixAt(n++, _m.copy(u.node.matrixWorld).multiply(PANE));
    }
    this.panes.count = n; if (n) this.panes.instanceMatrix.needsUpdate = this.crack.needsUpdate = half.needsUpdate = true;
  }
}

/** From the unit pane (2 by 2) to the opening of window.sculta, whose foot is the origin. */
const PANE = new THREE.Matrix4().compose(new THREE.Vector3(0, 0.45, 0), new THREE.Quaternion(), new THREE.Vector3(0.55, 0.40, 1));

/** Which side of it is under a roof. */
function coverOf(b: BreakableInit, houses: readonly IndoorInit[]): number {
  const s = Math.sin(b.yaw) * 0.3, c = Math.cos(b.yaw) * 0.3, at = (k: number) => houses.some(h => outside(h, b.p[0] + s * k, b.p[2] + c * k) < 0.02), front = at(1), back = at(-1); return front && back ? COVER.all : front ? COVER.front : back ? COVER.back : COVER.none;
}

/** Dirty night glass: nearly nothing head-on, a pale sheen at a flat angle, bright lines where it cracked. */
/** Also the booth glass of St. Jude (world/jude/Shell.ts). */
export function paneMaterial(): THREE.Material {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.16, metalness: 0, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }); m.name = 'pane'; // or three draws every pane twice
  m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aCrack; attribute vec2 aHalf; varying vec2 vAt; flat varying vec4 vCrack; varying vec2 vEdge;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvEdge = position.xy; vAt = position.xy * aHalf * vec2( 0.92, 0.89 ); vCrack = aCrack;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vAt; flat varying vec4 vCrack; varying vec2 vEdge;\nfloat paneHash( float n ) { return fract( sin( n * 91.17 + vCrack.w * 47.3 ) * 4375.85 ); }')
      .replace('#include <color_fragment>', /* glsl */`
        vec2 e = smoothstep( vec2( 0.55 ), vec2( 1.0 ), abs( vEdge ) ); float grime = 0.5 + 0.22 * sin( vAt.x * 9.0 + sin( vAt.y * 13.0 + vCrack.w * 6.0 ) * 1.9 ) + 0.18 * sin( vAt.y * 21.0 + sin( vAt.x * 27.0 ) * 1.3 );
        float flat_ = 1.0 - abs( dot( normalize( vNormal ), normalize( vViewPosition ) ) ), line = 0.0, white = 0.0;
        if ( vCrack.z > 0.5 ) {
          vec2 d = vAt - vCrack.xy; float r = length( d ), px = fwidth( r ) + 0.0008, far = vCrack.z > 1.5 ? 2.0 : 0.30, a = atan( d.y, d.x ), n = vCrack.z > 2.5 ? 15.0 : vCrack.z > 1.5 ? 11.0 : 7.0;
          // Rays that wander a little and rings of straight chords between them.
          float k = a / 6.2831853 * n + 0.05 * sin( r * 17.0 + vCrack.w * 9.0 ), id = floor( k + 0.5 ), off = ( paneHash( mod( id, n ) ) - 0.5 ) * 0.5, ray = abs( k - id - off ) * 6.2831853 / n * r;
          line = ( 1.0 - smoothstep( 0.0004, 0.0012 + px * 0.8, ray ) ) * step( r, far * ( 0.55 + 0.6 * paneHash( mod( id, n ) + 5.0 ) ) );
          float chord = r * cos( ( fract( k ) - 0.5 ) * 6.2831853 / n ), cell = mod( floor( k ), n );
          for ( int i = 0; i < 4; i ++ ) { float ring = ( 0.035 + 0.075 * float( i ) * ( 1.0 + 0.35 * float( i ) ) ) * ( 0.8 + 0.4 * paneHash( cell + float( i ) * 13.0 ) ); if ( float( i ) < vCrack.z + 0.5 && paneHash( cell * 3.0 + float( i ) ) > 0.25 ) line = max( line, 1.0 - smoothstep( 0.0003, 0.0010 + px * 0.7, abs( chord - ring ) ) ); }
          white = max( 1.0 - smoothstep( 0.010, 0.034, r ), vCrack.z > 2.5 ? 0.22 * step( 0.72, paneHash( cell + floor( r * 9.0 ) * 7.0 ) ) : 0.0 );
        }
        float shut = max( line, white );
        diffuseColor.rgb = mix( vec3( 0.34, 0.40, 0.42 ) * ( 0.6 + 0.5 * grime ), vec3( 0.95, 0.99, 1.0 ), shut );
        diffuseColor.a = clamp( 0.025 + 0.13 * grime * max( e.x, e.y ) + 0.03 * grime + 0.38 * flat_ * flat_ * flat_ + 0.80 * shut, 0.0, 0.92 );`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vec3( 0.030, 0.036, 0.050 ) * shut;');
  };
  m.customProgramCacheKey = () => 'pane'; return m;
}

// ---------- shards ----------
/** A piece of a broken thing, local to it: origin bottom centre, before its yaw. */
export type Shard = { mat: 'timber' | 'glass' | 'metal'; half: Vec3; at: Vec3 };

/** Pieces that together fill what broke, about fifteen each. The same thing always breaks the same way. */
export const SHARDS = (b: BreakableInit): Shard[] => {
  const [x, y, z] = b.half, out: Shard[] = [], r = rng(b.id * 131 + 17), add = (mat: Shard['mat'], half: Vec3, at: Vec3) => out.push({ mat, half, at });
  if (b.kind === 'door') {
    for (let i = 0, w = x / 5; i < 5; i++) {
      // Every plank snaps at its own heights.
      const n = i % 2 ? 2 : 3; let lo = 0; for (let k = 1; k <= n; k++) { const hi = k === n ? y * 2 : y * 2 * (k / n + (r() - 0.5) * 0.24); add('timber', [w * 0.96, (hi - lo) / 2, z * 0.6], [-x + w * (2 * i + 1), (hi + lo) / 2, -z * 0.35]); lo = hi; }
    }
    for (const at of [0.143, 0.857]) add('timber', [x * 0.94, 0.07, z * 0.32], [0, y * 2 * at, z * 0.66]);
  } else if (b.kind === 'window') {
    const f = 0.045, gx = x - f * 2, gy = y - f * 2, cx = 4, cy = 2;
    for (const s of [-1, 1]) { add('timber', [f, y - f * 2, z * 0.8], [s * (x - f), y, 0]); add('timber', [x, f, z * 0.8], [0, y + s * (y - f), 0]); }
    add('timber', [0.017, gy, z * 0.6], [0, y, 0]);
    const cut = (n: number, h: number) => { const c = [-h]; for (let i = 1; i < n; i++) c.push(h * (i / n * 2 - 1) + (r() - 0.5) * h / n); c.push(h); return c; };
    const cols = cut(cx, gx); for (let i = 0; i < cx; i++) { const rows = cut(cy, gy); for (let k = 0; k < cy; k++) add('glass', [(cols[i + 1] - cols[i]) / 2, (rows[k + 1] - rows[k]) / 2, 0.006], [(cols[i + 1] + cols[i]) / 2, y + (rows[k + 1] + rows[k]) / 2, 0]); }
  } else if (b.kind === 'fusebox') {
    const t = 0.012; add('metal', [x * 0.62, y, t], [-x * 0.38, y, z - t]); add('metal', [x * 0.38, y, t], [x * 0.62, y, z - t]); add('metal', [x, y, t], [0, y, t - z]);
    for (const s of [-1, 1]) { add('metal', [t, y, z - t * 2], [s * (x - t), y, 0]); add('metal', [x - t * 2, t, z - t * 2], [0, y + s * (y - t), 0]); }
    for (let i = 0; i < 4; i++) add('metal', [x * 0.30, y * 0.30, z * 0.45], [x * (i % 2 ? 0.42 : -0.42), y * (i < 2 ? 0.55 : 1.42), 0]);
  } else if (b.kind === 'support') {
    // Snapped in the middle, and long splinters where it did.
    for (const [lo, hi, k] of [[0, 0.40, 1], [0.44, 0.72, 0.95], [0.74, 1, 0.95]]) for (const s of [-1, 1]) add('timber', [x * 0.48 * k, y * (hi - lo), z * 0.95 * k], [s * x * 0.5, y * (hi + lo), 0]);
    for (let i = 0; i < 9; i++) add('timber', [0.014 + r() * 0.014, 0.07 + r() * 0.13, 0.014], [(r() - 0.5) * x * 2, y * (0.7 + r() * 0.5), (r() - 0.5) * z * 2]);
  } else if (b.kind === 'drum') {
    for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2; add('metal', [x * 0.36, y * (0.34 + r() * 0.22), 0.012], [Math.cos(a) * x * 0.8, y * (0.6 + r() * 0.8), Math.sin(a) * z * 0.8]); }
    for (const e of [0.03, 1.97]) add('metal', [x * 0.8, 0.012, z * 0.8], [0, y * e, 0]);
  } else if (b.kind === 'shutter') { for (let i = 0; i < 12; i++) add('metal', [x * 0.24, y * 0.3, z * 0.4], [x * ((i % 4) * 0.5 - 0.75), y * (0.33 + 0.67 * Math.floor(i / 4)), 0]); }
  else if (b.kind === 'floodlight') {
    // Foot, mast in three lengths, bar, two heads and their glasses.
    const h = y * 2; add('metal', [x * 0.95, 0.025, 0.04], [0, 0.025, 0]); add('metal', [0.04, 0.025, x * 0.95], [0, 0.03, 0]);
    for (let i = 0; i < 3; i++) add('metal', [0.034, h * 0.145, 0.034], [0, h * (0.16 + 0.29 * i), 0]); add('metal', [x * 0.97, 0.025, 0.025], [0, h * 0.876, 0]);
    for (const s of [-1, 1]) { add('metal', [x * 0.46, 0.125, 0.085], [s * x * 0.49, h * 0.932, 0]); for (const u of [-1, 1]) add('glass', [x * 0.20, 0.095, 0.006], [s * x * 0.49 + u * x * 0.21, h * 0.93, 0.10]); }
  }
  return out;
};

let glassShard: THREE.MeshStandardMaterial | null = null;
/** One unit cube (corners at 0.5) of a material, broken out of shape. Scale it by twice `half`. The materials are shared: free only geometry and instance buffers. */
export function shardMesh(mat: Shard['mat'], count: number): THREE.InstancedMesh {
  // Timber and metal run on the programs of the camp's crates and barrels.
  const m = new THREE.InstancedMesh(mat === 'timber' ? splinter() : mat === 'metal' ? scrap() : sliver(), mat === 'glass' ? glassShard ??= new THREE.MeshStandardMaterial({ name: 'glass_shard', color: 0x7d979c, roughness: 0.10, metalness: 0, emissive: 0x06090c, transparent: true, opacity: 0.34, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }) : triMaterial(mat, { vertexColors: true }), count);
  m.receiveShadow = true; m.frustumCulled = false; return m;
}
/** Flat shaded triangles with a colour from their place. */
function rough(g: THREE.BufferGeometry, c: (x: number, y: number, z: number) => Vec3) {
  const n = g.index ? g.toNonIndexed() : g; if (n !== g) g.dispose(); n.deleteAttribute('uv'); n.computeVertexNormals(); const p = n.attributes.position, a = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) a.set(c(p.getX(i), p.getY(i), p.getZ(i)), i * 3);
  n.setAttribute('color', new THREE.BufferAttribute(a, 3)); return n;
}
/** Five fibres of a board, each torn off at its own length: pale where it tore. */
function splinter() {
  const top = [0.30, 0.50, 0.22, 0.42, 0.10], end = [0.44, 0.24, 0.50, 0.30, 0.46], parts = top.map((t, i) => {
    const g = new THREE.BoxGeometry(0.2, 1, 1, 1, 3, 1), p = g.attributes.position; for (let v = 0; v < p.count; v++) { const y = p.getY(v), s = Math.sign(p.getX(v)), tip = Math.abs(y) > 0.4; p.setY(v, tip ? (y > 0 ? t - (s > 0 ? 0.13 : 0) : -end[i] + (s < 0 ? 0.11 : 0)) : y < 0 ? -0.08 : 0.06); if (tip) p.setZ(v, p.getZ(v) * (i % 2 ? 0.35 : 0.7)); }
    return g.translate((i - 2) * 0.2, 0, 0);
  });
  const g = mergeGeometries(parts)!; for (const p of parts) p.dispose(); return rough(g, (_x, y) => Math.abs(y) > 0.085 ? [1.35, 1.12, 0.85] : [0.66, 0.54, 0.44]);
}
/** Torn sheet: a grid pushed out of flat, one corner folded over. */
function scrap() {
  const g = new THREE.BoxGeometry(1, 1, 1, 4, 4, 1), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), fold = Math.max(0, x + y - 0.45), k = 0.9 * Math.sin(x * 4.1 + 0.6) * Math.cos(y * 3.3) - fold * 3.2; p.setXYZ(i, x * (1 - 0.10 * Math.abs(Math.sin(y * 9))) - fold * 0.25, y * (1 - 0.08 * Math.abs(Math.sin(x * 11))) - fold * 0.25, z + k); }
  return rough(g, x => x > 0.2 ? [0.40, 0.44, 0.42] : [0.52, 0.56, 0.54]);
}
/** A pane's worth of glass is all points and edges. */
function sliver() {
  const o: [number, number][] = [[-0.5, -0.32], [-0.12, -0.5], [0.5, -0.18], [0.30, 0.22], [0.06, 0.5], [-0.38, 0.16]], pos: number[] = [], tri = (a: number[], b: number[], c: number[]) => pos.push(...a, ...b, ...c);
  o.forEach((a, i) => { const b = o[(i + 1) % o.length]; tri([0, 0, 0.5], [...a, 0.5], [...b, 0.5]); tri([0, 0, -0.5], [...b, -0.5], [...a, -0.5]); tri([...a, 0.5], [...a, -0.5], [...b, 0.5]); tri([...b, 0.5], [...a, -0.5], [...b, -0.5]); });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g;
}
