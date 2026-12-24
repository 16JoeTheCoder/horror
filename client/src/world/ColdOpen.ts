// Before a chapter: half a minute of footage nobody admits to having filmed. The camera flies through the world that stands anyway, past
// monsters and people of the same kind as everywhere, and ends behind the eyes of whoever watches. No assets, no lamps and no materials of its own.
// App calls update() once the player's camera is final: whatever pose it finds in `camera` is where the last two seconds lead.
// Every flight is written down roughly and then bent round this seed's trees, walls and stones: route() below, checked by blocked().
import * as THREE from 'three';
import type { EnemyKind, EnemyState, NpcSnap, NpcState, Snapshot, WorldInit } from '../../../shared/protocol';
import { ARRIVAL_SEC, OPENING_SEC } from '../../../shared/constants';
import { TICK_HZ } from '../../../shared/protocol';
import type { MonsterPose } from '../net/MonsterPose';
import type { CharacterAssets } from '../entities/Characters';
import { Npcs } from '../entities/Npcs';
import type { PartBatch } from '../entities/PartBatch';
import { lying } from '../entities/Weapons';
import { hillOf } from './Hill';
import { canyonX, FLOOD, heightAt, HILL, isDam, isHill, trunkRadius, type WorldShape } from './terrain';
import type { Sprout } from './Variation';

/** What the captions say. update() hands out the key once, when its line begins. */
export const LINES: Record<string, string> = {
  road_1: 'Pinefall, first night. The torch is company property.', road_2: 'It was found switched on. The guest was not found.', road_3: 'At this point it heard the camera.', road_4: 'All guests had signed the waiver.',
  lake_1: 'The lake is three metres deep here.', lake_2: 'It was standing.', lake_3: 'Oakhaven. The butcher closed in 1961.', lake_4: 'We have no name for the man at the door.',
  dam_1: 'Blackwater Dam. Decommissioned, according to the owners.', dam_2: 'The lights are on the company\'s account.', dam_3: 'Nobody was on shift.', dam_4: 'The claim was filed from this address.',
  morgue_1: 'The works had a morgue. It is not on the plans.', morgue_2: 'Twelve drawers. Thirteen signatures.', morgue_3: 'He was told to wait here.', morgue_4: 'We could not establish by whom.',
  bell_1: 'Gallows Hill. The bell has no rope.', bell_2: 'It was rung at six every evening until last week.', bell_3: 'The graves were ordered in advance.', bell_4: 'The number matches the booking.',
  rope_1: 'The hill was sold as a camp site.', rope_2: 'The previous use was disclosed on page nine.', rope_3: 'It walks up here every night.', rope_4: 'So far it has always come alone.',
  tags_1: 'St. Jude. The morgue was closed before the hospital was.', tags_2: 'Twenty tables. The tags carry the names of the night staff.', tags_3: 'This one was not on the list.', tags_4: 'You are the night staff.',
  watch_1: 'St. Jude, wing B. Something tries the doors at ten past three.', watch_2: 'It has never skipped a door. It has never found one locked.', watch_3: 'At four the operator reported all clear.', watch_4: 'He had been on table nine since midnight.',
};
/** Seconds the camera takes to become the player's. */
const LAND = 2;
/** Every film begins with nothing: a dark, still picture. At STING something is in it that was not there, at CUT the footage begins as if it had not been. */
const STING = 1.0, CUT = 1.95;
/** All of it must be over when the squad arrives. What the first two seconds take, the footage gives back by running a little faster. */
const BUDGET = OPENING_SEC - ARRIVAL_SEC;
type P = readonly [number, number, number];
/** One take. `eye` is flown at an even pace, `look` holds what the camera looks at at even intervals. `torch` = strength of the camera's own light. */
interface Take { sec: number; eye: P[]; look: P[]; fov?: number; torch?: number }
interface Actor { kind: EnemyKind; at: THREE.Vector3; yaw: number; state: EnemyState; speed: number; phase: number; voice: number; since: number; on: boolean }
interface Lamp { at: THREE.Vector3; to: THREE.Vector3; power: number; cold?: boolean }
interface Script { takes: Take[]; lines: readonly (readonly [number, string])[]; act?: (t: number, dt: number, eye: THREE.Vector3) => void }
type Stage = { ring(): void };

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), _p = V(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _to = V(), UP = V(0, 1, 0), { clamp, lerp, smoothstep } = THREE.MathUtils;
/** The company's light, as dim as a torch's colour in Forest.ts. */
const TUBE = new THREE.Color(0.62, 1, 0.90).multiplyScalar(0.0725);
const NONE: P = [0, 0, 0], wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)), face = (from: { x: number; z: number }, x: number, z: number) => Math.atan2(x - from.x, z - from.z);

// ---------- the way through ----------
/** Water or ground, whichever is higher. */
export function floorAt(w: WorldShape, x: number, z: number): number {
  let y = heightAt(w, x, z); if (isDam(w)) { if (Math.abs(x - canyonX(z)) < 19) y = Math.max(y, -15.2); } else if (w.pools?.some(p => Math.hypot(x - p[0], z - p[1]) < p[2] + 1)) y = Math.max(y, isHill(w) ? HILL.flood : FLOOD); return y;
}
/** Metres the camera keeps from bark, from boughs (above the heads of people), from walls and stones, from the floor. */
const ROOM = { bark: 0.55, bough: 2.6, wall: 0.5, floor: 0.42 };
/** How far a point is inside something it must stay out of (0 = free), and in `out` the way out. `ease` < 1 asks for less room. */
export function blocked(w: WorldShape, x: number, y: number, z: number, out: THREE.Vector3, ease = 1, sprouts: readonly Sprout[] = []): number {
  let worst = 0; out.set(0, 0, 0); const push = (k: number, dx: number, dy: number, dz: number) => { if (k > worst) { worst = k; out.set(dx, dy, dz).multiplyScalar(k); } };
  const round = (cx: number, cz: number, r: number) => { const dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz) || 1e-3; if (d < r) push(r - d, dx / d, 0, dz / d); };
  push(floorAt(w, x, z) + ROOM.floor * ease - y, 0, 1, 0);
  for (const t of w.trees) { const up = y - t.p[1]; if (Math.abs(t.p[0] - x) > 4 || Math.abs(t.p[2] - z) > 4 || up > t.h * 1.2 + 0.6) continue; round(t.p[0], t.p[2], (up > 2.7 ? ROOM.bough : trunkRadius(t, y) + ROOM.bark) * ease); }
  for (const s of sprouts) if (y < s.y + s.tall + 0.1) round(s.x, s.z, s.wide * 0.4 * ease);
  for (const o of w.rocks) if (y < o.p[1] + o.half[1] + ROOM.wall * ease) round(o.p[0], o.p[2], Math.max(o.half[0], o.half[2]) + ROOM.wall * ease);
  for (const l of w.landmarks) if (l.key === 'campfire' && y < l.p[1] + 2.4) round(l.p[0], l.p[2], 1.4 * ease); else if (l.key === 'speaker' && y < l.p[1] + 0.8) round(l.p[0], l.p[2], 0.7 * ease);
  for (const b of w.breakables) if (b.kind === 'floodlight') round(b.p[0], b.p[2], 0.8 * ease);
  for (const s of w.solids) {
    const r = ROOM.wall * ease; if (Math.abs(s.p[0] - x) > 16 || Math.abs(s.p[2] - z) > 16) continue; _to.set(x - s.p[0], y - s.p[1], z - s.p[2]).applyQuaternion(_q.fromArray(s.q).normalize().invert());
    const ax = s.half[0] + r - Math.abs(_to.x), ay = s.half[1] + r - Math.abs(_to.y), az = s.half[2] + r - Math.abs(_to.z); if (ax <= 0 || ay <= 0 || az <= 0) continue; _q.invert(); const top = s.p[1] + s.half[1] + r - y;
    // Out sideways, or over it where it is low.
    if (top < Math.min(ax, az) + 0.4 && top > 0) push(top, 0, 1, 0); else { const n = ax < az ? _p.set(Math.sign(_to.x) || 1, 0, 0) : _p.set(0, 0, Math.sign(_to.z) || 1); n.applyQuaternion(_q); push(Math.min(ax, az), n.x, n.y, n.z); }
  }
  return worst;
}
/** The flight through these points, bent round everything that stands in its way. The first and the last point give way as well. */
export function route(world: WorldShape, eye: readonly P[], sprouts: readonly Sprout[] = []): THREE.CatmullRomCurve3 {
  const rough = new THREE.CatmullRomCurve3(eye.map(p => V(...p)), false, 'centripetal'), n = Math.max(6, Math.ceil(rough.getLength() / 0.6)), at = rough.getSpacedPoints(n), home = at.map(p => p.clone()), out = V(), mid = V();
  const close = (p: readonly number[], d: number) => at.some(q => Math.abs(q.x - p[0]) < d && Math.abs(q.z - p[2]) < d), w: WorldShape = { ...world, trees: world.trees.filter(t => close(t.p, 6)), rocks: world.rocks.filter(o => close(o.p, 5)), solids: world.solids.filter(o => close(o.p, 4 + Math.max(o.half[0], o.half[2]))), breakables: world.breakables.filter(b => close(b.p, 4)) }; sprouts = sprouts.filter(o => close([o.x, 0, o.z], 5));
  // First bend, then smooth, again and again, with less and less smoothing: what remains at the end is clear and round.
  for (let k = 0; k < 90; k++) {
    const soft = 0.45 * (1 - k / 90); for (let i = 1; i < n; i++) { mid.addVectors(at[i - 1], at[i + 1]).multiplyScalar(0.5); at[i].lerp(mid, soft).lerp(home[i], 0.03 * (1 - k / 90)); }
    for (let i = 0; i <= n; i++) if (blocked(w, at[i].x, at[i].y, at[i].z, out, 1.12, sprouts) > 0) at[i].add(out);
  } return new THREE.CatmullRomCurve3(at, false, 'centripetal');
}

export class ColdOpen {
  /** Something is running: no HUD, no weapon in the hands, no labels. */
  active = false;
  /** The camera is somewhere else than its owner: draw their body too. */
  apart = false;
  /** The company has cut the power: draw the frame as if `env.blackout` was on. */
  dark = false;
  /** It is night in this footage, whatever hour it is now: draw the frame with `forest.setDay(0)`. Ends early, so that the morning comes up with the landing. */
  night = false;
  /** 0..1, the tear between two takes, the same as `cine.cut`. */
  tear = 0;
  /** Fires once per film, STING seconds in: time for the scare of 0.85 s. App.ts gives it to the ScareDriver. */
  onSting?: (seed: number) => void;
  /** It has fired in this film. */
  stung = false;
  private variant = 0; private real = 0; private w: WorldInit | null = null; private people: Npcs; private actors: Actor[] = []; private poses: MonsterPose[] = []; private all: MonsterPose[] = []; private crowd: NpcSnap[] = []; private lamps: Lamp[] = []; private things: THREE.Object3D[] = [];
  private t = 0; private clock = 0; private script: Script | null = null; private ways: { eye: THREE.CatmullRomCurve3; look: THREE.CatmullRomCurve3 }[] = []; private said = 0; private take = -1; private landing = 0; private rung = false;
  private pos = V(); private turn = new THREE.Quaternion(); private home = V(); private homeTurn = new THREE.Quaternion();

  constructor(private scene: THREE.Object3D, assets: CharacterAssets, private parts: PartBatch, private forest: { flashlights: THREE.SpotLight[]; plan?: { sprouts: readonly Sprout[] } }, private hill: Stage) { this.people = new Npcs(scene, assets, parts); }

  /** After every world build. */
  build(w: WorldInit): void { this.clear(); this.w = w; }
  /** 0 or 1, more are taken modulo 2. The flights are worked out by the first update, which knows where the player stands. */
  start(variant: number): void {
    this.clear(); const w = this.w; if (!w) return; this.variant = Math.abs(Math.floor(variant)); const v = Math.abs(Math.floor(variant)) % 2; this.script = w.map_id === 'st_jude' ? (v ? this.watch(w) : this.tags(w)) : isHill(w) ? (v ? this.rope(w) : this.bell(w)) : isDam(w) ? (v ? this.morgue(w) : this.dam(w)) : v ? this.lake(w) : this.road(w); this.active = this.night = true;
  }
  /** What is left of BUDGET after the scare, for footage of `length` seconds: how fast it runs. */
  private rate(length: number) { return Math.max(1, length / (BUDGET - CUT)); }
  private get length(): number { return this.script ? this.script.takes.reduce((a, k) => a + k.sec, 0) : 0; }
  /** The whole film with its beginning, never more than BUDGET. */
  get seconds(): number { return this.script ? CUT + this.length / this.rate(this.length) : 0; }

  update(dt: number, camera: THREE.PerspectiveCamera): { done: boolean; t: number; cue: string | null } {
    const S = this.script, w = this.w; if (!S || !w) return { done: true, t: 0, cue: null };
    this.home.copy(camera.position); this.homeTurn.copy(camera.quaternion); if (!this.ways.length) this.ways = this.flights(w, S, this.home, this.homeTurn);
    if (this.real < CUT) { this.real += dt; if (this.real < CUT) { this.hush(camera); return { done: false, t: 0, cue: null }; } dt = this.real - CUT; this.dark = false; }
    const total = this.length; dt *= this.rate(total); this.t += dt; const t = this.t; if (t >= total) { this.clear(); return { done: true, t: total, cue: null }; }
    let i = 0, from = 0; while (i < S.takes.length - 1 && t >= from + S.takes[i].sec) from += S.takes[i++].sec; const take = S.takes[i], way = this.ways[i], f = (t - from) / take.sec, last = i === S.takes.length - 1;
    // It never quite stops and never jerks: slow to leave, slow to arrive.
    const u = clamp(lerp(f, f * f * (3 - 2 * f), 0.55), 0, 1); way.eye.getPointAt(u, this.pos); way.look.getPoint(u, _to); this.pos.y += Math.sin(this.t * 1.3) * 0.012; _q.setFromRotationMatrix(_m.lookAt(this.pos, _to, UP));
    // The head of whoever carries it has weight: it follows, and never faster than a look over the shoulder.
    if (this.take !== i) { this.take = i; this.turn.copy(_q); } else this.turn.rotateTowards(_q, Math.min(this.turn.angleTo(_q) * (1 - Math.exp(-3.2 * dt)), 0.85 * dt));
    const k = last ? smoothstep(t, total - LAND, total) : 0, fov = take.fov ?? 58; this.landing = k; this.night = t < total - 3.5; this.apart = this.pos.distanceTo(this.home) * (1 - k) > 1.1;
    camera.position.copy(this.pos).lerp(this.home, k); camera.quaternion.copy(this.turn).slerp(this.homeTurn, k); const want = lerp(fov, camera.fov, k); if (Math.abs(camera.fov - want) > 0.01) { camera.fov = want; camera.updateProjectionMatrix(); } camera.updateMatrixWorld(true);
    this.tear = Math.max(i > 0 ? 1 - (t - from) / 0.22 : 1 - t / 0.5, last ? 0 : 1 - (from + take.sec - t) / 0.14, 0);
    S.act?.(t, dt, camera.position); this.shine((take.torch ?? 0) * (last ? 1 - smoothstep(t, total - 10, total - 6) : 1), camera); this.crew(dt, camera.position);
    let cue: string | null = null; if (this.said < S.lines.length && t >= S.lines[this.said][0]) cue = S.lines[this.said++][1]; return { done: false, t, cue };
  }
  /** Before the footage: the place of the first take, without a light and all but still, as if the recorder had been left running. */
  private hush(camera: THREE.PerspectiveCamera) {
    const k = this.real, way = this.ways[0], u = 0.015 + 0.01 * k; way.eye.getPointAt(u, this.pos); way.look.getPoint(u, _to); this.pos.y += Math.sin(k * 1.3) * 0.012; camera.position.copy(this.pos); camera.quaternion.setFromRotationMatrix(_m.lookAt(this.pos, _to, UP));
    const fov = this.script!.takes[0].fov ?? 58; if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); } camera.updateMatrixWorld(true); this.apart = this.dark = true; this.shine(0, camera); this.lamps.forEach((_, i) => { this.forest.flashlights[this.forest.flashlights.length - 1 - i].intensity = 0; });
    this.tear = Math.max(1 - k / 0.25, 1 - (CUT - k) / 0.08, 0); if (!this.stung && k >= STING) { this.stung = true; this.onSting?.(this.variant); }
  }
  /** What MonsterView is to draw: the monsters of the snapshot, and ours behind them. Valid until the next call. */
  cast(poses: readonly MonsterPose[]): readonly MonsterPose[] {
    if (!this.active) return poses; const all = this.all; all.length = 0; for (const m of poses) all.push(m);
    this.actors.forEach((a, i) => { if (!a.on) return; const m = this.poses[i] ??= { id: 900001 + i, kind: a.kind, x: 0, y: 0, z: 0, yaw: 0, speed: 0, state: 'idle', state_t: 0, hp: 1, limbs: 0, target: 0, phase: 0, voice: 0 }; m.kind = a.kind; m.x = a.at.x; m.y = a.at.y; m.z = a.at.z; m.yaw = a.yaw; m.speed = a.speed; m.state = a.state; m.state_t = a.since; m.phase = a.phase; m.voice = a.voice; all.push(m); }); return all;
  }
  /** On the way out of a match as well. */
  clear(): void {
    this.people.clear(); const L = this.forest.flashlights; this.lamps.forEach((o, i) => { if (o.cold) L[L.length - 1 - i].color.copy(L[0].color); }); for (const o of this.things) { this.parts.release(o); this.scene.remove(o); } this.things = []; this.actors = []; this.poses = []; this.crowd = []; this.lamps = []; this.ways = []; this.script = null; this.t = this.real = this.said = 0; this.take = -1; this.stung = false; this.active = this.apart = this.dark = this.night = this.rung = false; this.tear = 0;
  }
  /** Every take of a variant as it would be flown towards a player at `home`. For the checks. */
  paths(variant: number, home: THREE.Vector3, turn: THREE.Quaternion) { this.start(variant); const S = this.script!, l = this.flights(this.w!, S, home, turn).map((o, i) => ({ sec: S.takes[i].sec, eye: o.eye, look: o.look })); this.clear(); return l; }

  private flights(w: WorldInit, S: Script, home: THREE.Vector3, turn: THREE.Quaternion) {
    const sprouts = this.forest.plan?.sprouts ?? []; return S.takes.map((k, i) => {
      let eye = k.eye, look = k.look; if (i === S.takes.length - 1) {
        // The last one comes down over the shoulder of whoever will be the camera, and already looks where they look.
        const d = V(0, 0, -1).applyQuaternion(turn).setY(0).normalize(), e = home.clone().addScaledVector(d, -1.9); e.x += d.z * 0.75; e.z -= d.x * 0.75; e.y += 0.5; const far = home.clone().addScaledVector(d, 9); eye = [...eye, [e.x, e.y, e.z]]; look = [...look, [lerp(look[look.length - 1][0], far.x, 0.6), home.y - 0.1, lerp(look[look.length - 1][2], far.z, 0.6)], [far.x, home.y - 0.2, far.z], [far.x, home.y - 0.1, far.z]];
      } return { eye: route(w, eye, sprouts), look: new THREE.CatmullRomCurve3(look.map(p => V(...p)), false, 'centripetal') };
    });
  }
  /** Torches are the five that always hang in the scene. App has just set those that are carried; ours take the ones at the end. */
  private shine(power: number, camera: THREE.Camera) {
    const L = this.forest.flashlights, k = this.landing; if (power > 0) { const l = L[0]; l.intensity = power; l.distance = 34; l.position.copy(camera.position).addScaledVector(UP, -0.22); l.target.position.set(0, 0, -5).applyQuaternion(camera.quaternion).add(l.position); l.target.updateMatrixWorld(); }
    this.lamps.forEach((o, i) => { const l = L[L.length - 1 - i]; l.intensity = o.power * (1 - k); if (o.cold) l.color.copy(TUBE); l.distance = 34; l.position.copy(o.at); l.target.position.copy(o.to); l.target.updateMatrixWorld(); });
  }
  private crew(dt: number, eye: THREE.Vector3) { this.clock += dt; for (const a of this.actors) a.since += dt; if (!this.crowd.length) return; this.people.push({ tick: Math.floor(this.clock * TICK_HZ), npcs: this.crowd } as unknown as Snapshot, this.clock); this.people.update(this.clock, dt, eye); }

  // ---------- who is there ----------
  private host(kind: EnemyKind, x: number, z: number, yaw: number, o: Partial<Actor> = {}): Actor { const a: Actor = { kind, at: V(x, heightAt(this.w!, x, z), z), yaw, state: 'idle', speed: 0, phase: 0, voice: 0, since: 0, on: true, ...o }; this.actors.push(a); return a; }
  private body(x: number, z: number, yaw: number, state: NpcState, look: number): NpcSnap { const n: NpcSnap = { id: 900 + this.crowd.length, char_id: look, name: '', p: [x, heightAt(this.w!, x, z), z], yaw, state, speed: 0 }; this.crowd.push(n); return n; }
  private walk(a: Actor, dt: number) { a.at.x += Math.sin(a.yaw) * a.speed * dt; a.at.z += Math.cos(a.yaw) * a.speed * dt; a.at.y = heightAt(this.w!, a.at.x, a.at.z); }
  private fire(w: WorldInit): THREE.Vector3 { const l = w.landmarks.find(l => l.key === 'campfire'); return l ? V(...l.p) : V(...NONE); }
  /** A trunk near the fire on the side of `way`, thick enough to hide most of something. */
  private trunk(w: WorldInit, f: THREE.Vector3, way: number, min: number, max: number) {
    let best = null as WorldInit['trees'][number] | null, s = -Infinity; for (const t of w.trees) { const d = Math.hypot(t.p[0] - f.x, t.p[2] - f.z); if (d < min || d > max) continue; const k = t.r * 6 - d * 0.12 + Math.cos(face(f, t.p[0], t.p[2]) - way) * 2 - (w.solids.some(o => Math.hypot(o.p[0] - t.p[0], o.p[2] - t.p[2]) < 3) ? 3 : 0); if (k > s) { s = k; best = t; } } return best;
  }

  // ---------- Pinefall ----------
  private road(w: WorldInit): Script {
    const torch = lying('att_torch')!, at = V(-49.6, heightAt(w, -49.6, 66.8), 66.8); torch.scale.setScalar(1.35); torch.position.copy(at); const to = V(-57.6, 0.55, 67.7); torch.rotation.y = face(at, to.x, to.z); this.scene.add(torch); this.parts.adopt(torch); this.things.push(torch);
    const lamp: Lamp = { at: V(at.x + Math.sin(torch.rotation.y) * 0.16, at.y + 0.12, at.z + Math.cos(torch.rotation.y) * 0.16), to, power: 46 }; this.lamps.push(lamp);
    this.body(-57.0, 67.3, 1.9, 'dead', 3); const eats = this.host('lurker', -57.9, 67.9, face({ x: -57.9, z: 67.9 }, -56.9, 67.2), { state: 'stalk' }), yaw = eats.yaw;
    const f = this.fire(w), tree = this.trunk(w, f, -0.9, 8.5, 24), F = tree ? V(tree.p[0], 0, tree.p[2]) : V(f.x - 8, 0, f.z + 8), d = f.clone().sub(F).setY(0).normalize(), side = V(d.z, 0, -d.x), back = tree ? trunkRadius(tree, tree.p[1] + 1.3) + 0.3 : 0.55, turn = Math.atan2(d.x, d.z);
    // It leans out to its own left; the camera comes by on that side, close enough to touch it.
    const peeks = this.host('mimic', F.x + side.x * 0.41 - d.x * back, F.z + side.z * 0.41 - d.z * back, turn, { phase: 2, on: !!tree }), p = (a: number, b: number, y: number): P => [F.x + d.x * a + side.x * b, y, F.z + d.z * a + side.z * b];
    return { takes: [
      { sec: 17, fov: 52, eye: [[-36, 1.5, 65.0], [-40.5, 1.2, 65.2], [-46, 0.8, 65.5], [-50.5, 0.72, 64.9], [-55, 1.05, 64.4], [-60, 1.45, 64.9], [-63.5, 1.6, 66.4]], look: [[-46, 0.5, 66.8], [-50, 0.3, 66.8], [-55, 0.5, 67.4], [-57.6, 0.7, 67.7], [-57.7, 0.85, 67.8], [-57.8, 1.0, 67.9]] },
      { sec: 13, fov: 56, eye: [p(-6.5, 1.0, 1.75), p(-2.8, 1.45, 1.8), p(0.8, 1.9, 1.85), p(4.5, 1.2, 2.3)], look: [p(0, 0.6, 1.5), p(1, 0.4, 1.5), p(8, 0, 1.1), [f.x, 0.9, f.z]] },
    ], lines: [[1.6, 'road_1'], [7.2, 'road_2'], [13.4, 'road_3'], [19.5, 'road_4']], act: (t, dt) => {
      lamp.power = 46 * (Math.sin(t * 9.1) * Math.sin(t * 3.7) > 0.86 ? 0.45 : 1) * (0.94 + 0.06 * Math.sin(t * 23));
      // It tears, waits, tears. Then it holds still, and only then it looks up.
      if (t < 11.6) { const pull = Math.max(0, Math.sin(t * 5.3)) * Math.max(0, Math.sin(t * 0.9 + 0.6)); eats.yaw = yaw + Math.sin(t * 10.6) * 0.09 * pull; eats.voice = 0.55 * pull; } else { eats.voice = 0; if (t > 13.2) { eats.state = 'idle'; eats.yaw += wrap(face(eats.at, this.pos.x, this.pos.z) - eats.yaw) * (1 - Math.exp(-2.4 * dt)); } }
      if (t > 25.5) { peeks.phase = 0; peeks.state = 'flee'; peeks.speed = Math.min(2.6, peeks.speed + dt * 2); peeks.yaw += wrap(turn + Math.PI - peeks.yaw) * (1 - Math.exp(-5 * dt)); if (t > 26) this.walk(peeks, dt); }
    } };
  }
  private lake(w: WorldInit): Script {
    const f = this.fire(w), it = this.host('matriarch', -69, -91, face({ x: -69, z: -91 }, -84, -100)), y = it.at.y; this.body(-53.45, 67.75, 0, 'odd', 1);
    return { takes: [
      { sec: 15, fov: 50, torch: 34, eye: [[-88, 0.75, -101], [-83, 0.15, -99.5], [-78, -0.02, -97], [-73.5, 0.1, -94.4], [-69.4, 0.35, -91.6], [-64, 0.75, -87.5], [-59.5, 1.1, -84]], look: [[-74, -0.3, -94], [-69, -0.3, -91], [-69, -0.35, -91], [-69, -0.45, -91], [-66, -0.4, -89], [-57, 0.4, -82], [-52, 1.6, -77]] },
      { sec: 16, fov: 56, torch: 30, eye: [[-40, 1.65, 66], [-48, 1.6, 65.2], [-54.5, 1.6, 64.6], [-61, 1.7, 67.2], [-70, 1.85, 73.6], [-79, 2.1, 79.2], [f.x + 7, 2.4, f.z - 0.5]], look: [[-52, 1.4, 67.4], [-53.4, 1.5, 67.6], [-53.4, 1.5, 67.7], [-66, 1.4, 71], [-80, 1.3, 79], [f.x, 1.0, f.z], [f.x, 0.9, f.z]] },
    ], lines: [[1.8, 'lake_1'], [7.0, 'lake_2'], [16.4, 'lake_3'], [21.6, 'lake_4']], act: t => { it.at.y = y - 1.3 * smoothstep(t, 6.4, 9.2); it.on = t < 14.6; it.speed = 0; } };
  }

  // ---------- Site-09 ----------
  private dam(w: WorldInit): Script {
    const f = this.fire(w), who = this.body(64.12, 65.6, Math.PI, 'odd', 2), lamp: Lamp = { at: V(64.6, 2.5, 67.6), to: V(63.2, 0.2, 62.2), power: 80, cold: true }, face: Lamp = { at: V(63.0, 2.75, 64.15), to: V(64.3, 1.4, 65.6), power: 16, cold: true }; this.lamps.push(lamp, face);
    return { takes: [
      { sec: 23, fov: 60, eye: [[15.8, -14.5, 90], [16.4, -14.3, 82], [16.5, -13, 74], [16.4, -8, 69.6], [16.4, -2, 68.4], [16.8, 2.3, 66.8], [20.5, 3.2, 61.6], [31, 2.5, 60.2], [43, 2.0, 60.0], [51, 1.75, 58.6], [57, 1.65, 57.4], [61.5, 1.6, 57.8], [63.4, 1.6, 59.6], [63.6, 1.58, 61.2]], look: [[14.5, -10, 62], [14.5, -8, 62], [14.6, -4, 62], [16, 0.6, 61], [40, 1.6, 61.4], [63.0, 1.5, 64], [63.6, 1.5, 64.5], [63.7, 1.55, 65], [63.7, 1.55, 65]] },
      { sec: 10, fov: 56, eye: [[-54, 1.8, 80.2], [-62, 1.8, 81.6], [-71, 2.0, 83.6], [f.x + 9, 2.4, f.z + 0.5]], look: [[-70, 1.4, 82], [-80, 1.3, 83.4], [f.x, 1.0, f.z], [f.x, 0.9, f.z]] },
    ], lines: [[1.8, 'dam_1'], [9.4, 'dam_2'], [17.6, 'dam_3'], [24.8, 'dam_4']], act: t => {
      // The light goes the moment the camera is close enough to see whose window it is. It comes back once, on an empty room.
      this.dark = t > 20.3 && t < 23 && !(t > 21.9 && t < 22.3); const on = this.dark || t > 20.8 ? 0 : t > 19.8 && Math.sin(t * 47) > 0.2 ? 0.4 : 1; lamp.power = 80 * on; face.power = 16 * on; if (t > 20.8 && who.p[1] > -40) who.p[1] = -60;
    } };
  }
  private morgue(w: WorldInit): Script {
    const f = this.fire(w), it = this.host('shrieker', -36.95, 88.75, Math.PI / 2), lamp: Lamp = { at: V(-38.6, 3.3, 86.2), to: V(-36.9, 1.4, 88.8), power: 50, cold: true }; this.lamps.push(lamp); this.body(-55.2, 83.9, 2.6, 'wait', 4);
    return { takes: [
      { sec: 16, fov: 50, eye: [[-24.5, 1.7, 69.5], [-28.5, 1.6, 75], [-32.4, 1.55, 79.8], [-33.6, 1.5, 83.4], [-33.9, 1.5, 86.6], [-33.7, 1.55, 89.4], [-32.2, 1.7, 93]], look: [[-36, 1.6, 82], [-37, 1.5, 83], [-39, 1.4, 83.4], [-38.5, 1.4, 86], [-37.4, 1.7, 88.8], [-37.2, 1.75, 89], [-36.4, 1.7, 89]] },
      { sec: 15, fov: 56, torch: 24, eye: [[-46, 1.6, 78.2], [-51, 1.45, 80], [-56, 1.4, 81.2], [-63, 1.7, 82], [-72, 2.1, 83.8], [f.x + 8.5, 2.4, f.z + 0.4]], look: [[-55, 1.0, 83.6], [-55.2, 0.8, 83.9], [-57, 0.8, 84], [-72, 1.3, 83.6], [f.x, 1.0, f.z], [f.x, 0.9, f.z]] },
    ], lines: [[1.8, 'morgue_1'], [7.4, 'morgue_2'], [17.2, 'morgue_3'], [22.4, 'morgue_4']], act: t => { this.dark = t > 13.8 && t < 16; lamp.power = t > 13.8 ? 0 : 50 * (t > 13.3 && Math.sin(t * 47) > 0.2 ? 0.35 : 1); it.on = t < 15.9; it.state = t > 11.5 ? 'stalk' : 'idle'; } };
  }

  // ---------- Gallows Hill ----------
  private bell(w: WorldInit): Script {
    const f = this.fire(w), pits = hillOf(w).pits.filter(o => !o.late), pit = pits.sort((a, b) => Math.hypot(a.x0 + 30, a.z0 + 21) - Math.hypot(b.x0 + 30, b.z0 + 21))[0], x = pit ? (pit.x0 + pit.x1) / 2 : -31, z = pit ? (pit.z0 + pit.z1) / 2 : -21, T = [-13.5, -13.5], o = (a: number, r: number, y: number): P => [T[0] + Math.sin(a) * r, y, T[1] + Math.cos(a) * r];
    const who = this.body(x, pit ? pit.z0 + 1.5 : z, Math.PI, 'odd', 0); if (pit) who.p[1] -= 1.24;
    return { takes: [{ sec: 32, fov: 56, torch: 70, eye: [o(0.7, 6.4, 9.6), o(0.0, 5.6, 9.2), o(-0.8, 5.2, 8.7), o(-1.6, 5.4, 7.6), o(-2.1, 7.6, 5.4), [lerp(x, T[0], 0.35), 3.2, lerp(z, T[1], 0.35)], [x + 2.4, 1.7, z - 1.2], [x + 1.9, 1.35, z + 1.6], [x + 3.2, 1.9, z + 6], [-20.5, 2.2, -8.5], [-12, 2.4, -4.5], [f.x - 3.6, 2.5, f.z - 1.5]],
      look: [[T[0], 8.5, T[1]], [T[0], 8.4, T[1]], [T[0], 8.2, T[1]], [lerp(x, T[0], 0.6), 3, lerp(z, T[1], 0.6)], [x, 0.3, z], [x, 0.4, z + 0.5], [x, 0.4, z + 0.5], [x + 5, 0.8, z + 6], [f.x - 4, 1.0, f.z - 1], [f.x, 0.9, f.z], [f.x, 0.9, f.z]] }],
      lines: [[1.8, 'bell_1'], [6.6, 'bell_2'], [15.6, 'bell_3'], [20.4, 'bell_4']], act: t => { if (!this.rung && t > 2.6) { this.rung = true; this.hill.ring(); } } };
  }
  private rope(w: WorldInit): Script {
    const f = this.fire(w), g = hillOf(w).gallows, M = g ? g.from.clone().add(g.to).multiplyScalar(0.5) : V(-38, 4, -27), n = V(M.x, 0, M.z).normalize(), s = V(n.z, 0, -n.x), up = M.y, G = floorAt(w, M.x, M.z), e = g && g.to.clone().sub(g.from).setY(0).normalize().dot(s) < 0 ? -1 : 1, half = g ? g.from.distanceTo(g.to) / 2 : 2;
    const p = (a: number, b: number, y: number): P => { const x = M.x + n.x * a + s.x * b * e, z = M.z + n.z * a + s.z * b * e; return [x, floorAt(w, x, z) + y, z]; }, it = this.host('brute', p(-3, half + 1.6, 0)[0], p(-3, half + 1.6, 0)[2], Math.atan2(-n.x, -n.z), { speed: 1.35, state: 'stalk' });
    return { takes: [
      { sec: 17, fov: 54, torch: 60, eye: [p(15, 1.5, 1.0), p(10, 1.8, 1.0), p(5.5, 1.6, 1.15), p(2.6, 0.9, 1.4), p(-0.8, half + 1.4, 1.7), p(-5, half + 1.0, 1.8), p(-8, half, 1.8)], look: [[M.x, G + 1.6, M.z], [M.x, lerp(G, up, 0.6), M.z], [M.x, lerp(G, up, 0.6), M.z], [M.x, lerp(G, up, 0.5), M.z], p(-12, half + 1.4, 1.5), p(-18, half + 1.4, 1.5), p(-24, half + 1, 1.5)] },
      { sec: 14, fov: 56, eye: [[11, 1.5, -31], [9.6, 1.5, -25], [7.4, 1.7, -18.5], [4.2, 2.1, -11.5], [f.x + 1.5, 2.5, f.z - 4.6]], look: [[8, 1.0, -36 + 14], [5, 1.0, -14], [f.x, 1.0, f.z], [f.x, 0.9, f.z]] },
    ], lines: [[1.8, 'rope_1'], [6.8, 'rope_2'], [11.8, 'rope_3'], [18.6, 'rope_4']], act: (t, dt) => { it.speed = t < 14.4 ? 1.35 : Math.max(0, it.speed - dt * 1.6); if (t > 14.4) it.state = 'idle'; if (t > 7) this.walk(it, dt); else it.speed = 0; it.on = t < 16.9; } };
  }

  // ---------- St. Jude ----------
  /** Down the aisle between the tables, to somebody who stands at the drawers. Then up the ramp, to whoever has the shift. */
  private tags(_w: WorldInit): Script {
    const it = this.host('shrieker', 1.9, 56.7, 0);
    return { takes: [
      { sec: 17, fov: 56, torch: 26, eye: [[0.4, 1.9, 12.5], [0.2, 1.75, 17.6], [0.5, 1.45, 23], [-0.5, 1.25, 28.5], [0.5, 1.25, 34], [0.1, 1.45, 40], [0, 1.6, 45.5], [0.7, 1.6, 49], [1.3, 1.55, 52], [1.7, 1.55, 53.6]], look: [[0, 1.6, 24], [-2.6, 0.9, 27], [-3, 0.85, 32], [3, 0.85, 36], [1.6, 1.0, 46], [1.2, 1.4, 56], [1.9, 1.5, 56.7], [1.9, 1.65, 56.7]] },
      { sec: 13, fov: 58, torch: 34, eye: [[14.2, 1.5, 3.5], [13.4, 1.7, 9.0], [10.6, 2.3, 10.6], [7.6, 3.6, 7.6], [5.0, 4.2, 5.0], [3.6, 4.2, 1.2]], look: [[5, 3.8, 3], [3, 4.1, 1], [0, 4.0, -1], [0, 3.8, -2.4], [0, 3.7, -3], [0, 3.7, -2]] },
    ], lines: [[1.8, 'tags_1'], [6.6, 'tags_2'], [13.4, 'tags_3'], [19.4, 'tags_4']], act: (t, dt) => {
      // The power goes, and it has heard that somebody is there. The red lamps show it once per turn, a little further round each time.
      this.dark = t > 14.8 && t < 17; if (t > 15.2) { it.state = 'stalk'; it.yaw += wrap(face(it.at, this.pos.x, this.pos.z) - it.yaw) * (1 - Math.exp(-2.6 * dt)); } it.on = t < 17;
    } };
  }
  /** Behind it down the long corridor while it does its round. Then the glass room from below, and the man at the desk. */
  private watch(_w: WorldInit): Script {
    const it = this.host('mimic', 50.4, 0.4, -Math.PI / 2, { speed: 0 }), man = this.body(0.2, 2.9, 0, 'odd', 2), lamp: Lamp = { at: V(-2.6, 5.5, 1.6), to: V(0.2, 3.5, 2.9), power: 0, cold: true }, doors = [42.5, 33.5]; let next = 0, held = 0; this.lamps.push(lamp);
    return { takes: [
      { sec: 18, fov: 54, torch: 22, eye: [[64.6, 1.6, 4.6], [63.6, 1.6, 1.4], [59.5, 1.5, -0.5], [54.5, 1.45, -0.7], [50, 1.45, -0.8], [46.8, 1.5, -0.8], [44.4, 1.5, -0.9]], look: [[60, 1.4, 0], [52, 1.4, 0.2], [46, 1.4, 0.3], [42.5, 1.4, 1.0], [40.5, 1.4, 0.9], [36, 1.4, 0.8], [33.5, 1.45, 1.0]] },
      { sec: 14, fov: 50, eye: [[-10.8, 2.5, 7.6], [-10.4, 3.3, 3.4], [-10.8, 3.3, -1.6], [-11.6, 2.6, -8], [-10.4, 2.5, -10.4], [-7.6, 3.6, -7.6], [-4.8, 4.2, -5.2]], look: [[0, 3.9, 3], [0.2, 3.9, 2.9], [0.2, 3.9, 2.9], [0, 3.8, 1], [0, 3.8, 1], [0, 3.8, 0]] },
    ], lines: [[1.8, 'watch_1'], [8.2, 'watch_2'], [19.4, 'watch_3'], [25.2, 'watch_4']], act: (t, dt) => {
      // From door to door on the north side: stop, turn, a hand on the handle, on. At the last one it stops because of the lens.
      it.on = t < 18; if (t < 18) {
        const x = doors[next], there = x === undefined || it.at.x <= x; if (t > 15.4) { it.speed = 0; it.state = 'idle'; it.yaw += wrap(face(it.at, this.pos.x, this.pos.z) - it.yaw) * (1 - Math.exp(-3 * dt)); }
        else if (there && x !== undefined) { it.speed = 0; it.state = 'idle'; held += dt; it.yaw += wrap((held < 2.3 ? 0.05 * Math.sin(t * 13) * (Math.sin(t * 2.4) > 0 ? 1 : 0) : -Math.PI / 2) - it.yaw) * (1 - Math.exp(-5 * dt)); if (held > 3) { next++; held = 0; } }
        else if (t > 1.2) { it.state = 'stalk'; it.speed = 1.55; it.yaw = -Math.PI / 2; this.walk(it, dt); it.at.z = Math.min(1.1, it.at.z + dt * 0.12); }
      }
      // One failure of the power. When the light is back nobody stands there.
      this.dark = t > 24.4 && t < 26; lamp.power = t < 18 || this.dark ? 0 : 60; if (t > 25 && man.p[1] > -40) man.p[1] = -60;
    } };
  }
}
