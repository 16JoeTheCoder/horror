// The television in the lobby. It plays what Tape.ts put aside: the same people and monsters, moved by the same snapshots through a second
// Interp, on a poor copy of the place, filmed by whoever would have filmed it. Everybody sees the same tape at the same moment, because the
// place in the programme is worked out from the tick of the server and from nothing else.
import * as THREE from 'three';
import type { GameEvent, PlayerSnap, Snapshot } from '../../../shared/protocol';
import { TICK_HZ } from '../../../shared/protocol';
import { Avatar } from '../entities/Avatar';
import type { CharacterAssets } from '../entities/Characters';
import { Disguise } from '../entities/Disguise';
import { Grabs } from '../entities/Grab';
import { MonsterView, type MonsterAssets } from '../entities/Monsters';
import { Mules } from '../entities/Mule';
import { PartBatch } from '../entities/PartBatch';
import { Interp } from '../net/Interp';
import type { MonsterPose } from '../net/MonsterPose';
import { AFTER as STAYS, BEFORE, covering, LENS, type Fixed } from './OnScreen';
import { Stage } from './Stage';
import { MOMENT as AFTER, nameOn, type Cut } from './Tape';
import { clockText, H, stampText, Vhs, W } from './Vhs';

/** Ticks a verdict stands, ticks of snow between two tapes, and when the rubber comes down after the picture has stopped. */
const HOLD = 4.4 * TICK_HZ, GAP = 0.8 * TICK_HZ, SEAL = 0.55 * TICK_HZ, FALL = 4;
/** What films, up to so many ticks before (or after) the moment. The next to last is its eyes, if anything had eyes on them. */
type Shot = readonly [until: number, by: Eye];
const SHOTS: readonly Shot[] = [[-4.5, 'corner'], [-1.9, 'body'], [-0.7, 'its'], [0.7, 'body'], [99, 'corner']];
/** The same in St. Jude, where the house has cameras of its own: one of them has the moment. */
const HOUSE: readonly Shot[] = [[-BEFORE, 'body'], [STAYS, 'cctv'], [99, 'body']];
/** Ticks between two pictures of such a camera. */
const SLOW = TICK_HZ / 8;
type Eye = 'corner' | 'body' | 'its' | 'cctv';
const MODE = { body: 0, corner: 1, its: 2, cctv: 3 } as const, GAIN = { body: 5.5, corner: 11, its: 13, cctv: 15 } as const, FOV = { body: 88, corner: 58, its: 50, cctv: LENS } as const;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _m = new THREE.Matrix4(), _f = new THREE.Frustum(), _s = new THREE.Sphere(), UP = new THREE.Vector3(0, 1, 0);
const hash = (n: number) => { const s = Math.sin(n * 91.17) * 43758.5453; return s - Math.floor(s); };

interface Entry { cut: Cut; start: number; len: number }
/** A tape that is threaded: its place, who had their eyes on the subject, and where the corner cameras hang. */
interface Reel { cut: Cut; stage: Stage; hunter: number; friend: number; corners: (THREE.Vector3 | null)[]; fixed: Fixed | null; shots: readonly Shot[] }

export class Director {
  /** Reduced flashes: no tearing, no shaking, the stamp is simply there. */
  gentle = false;
  /** The rubber hits the glass. Only while the set is in view. */
  onStamp?: () => void;
  /** After every new picture; Export.ts reads it back. */
  onPicture?: () => void;
  /** What is on: for tests and for the shelf. at = tick on the tape. */
  readonly now = { slot: -1, at: 0, shot: 'corner' as Eye, still: false, seal: 0, pictures: 0, ms: 0, line: '' };
  private vhs = new Vhs(); private scene = new THREE.Scene(); private cam = new THREE.PerspectiveCamera(60, W / H, 0.07, 90);
  private interp = new Interp(); private parts: PartBatch; private monsters: MonsterView; private disguise: Disguise; private grabs: Grabs; private mules: Mules; private avatars = new Map<number, Avatar>();
  private extras: { pose: MonsterPose; worn: PlayerSnap }[] = []; private falls: { o: THREE.Object3D; t: number; y: number }[] = [];
  private dome = new THREE.HemisphereLight(0x9fb4e0, 0x1a1712, 0.22); private moon = new THREE.DirectionalLight(0xa9bdf0, 0.30); private lamps = [0, 1].map(() => new THREE.SpotLight(0xffe9c8, 0, 34, 0.42, 0.55, 1.6)); private flash = new THREE.PointLight(0xffc98a, 0, 16, 1.6); private fire = new THREE.PointLight(0xff8a3c, 0, 18, 1.7); private red = new THREE.SpotLight(0xffffff, 0, 24, 0.9, 0.9, 1.2);
  private programme: Entry[] = []; private period = 0; private anchor = 0; private clock = NaN; private frames = 0; private acc = 0; private t = 0;
  private reel: Reel | null = null; private reels = new Map<Cut, Reel>(); private next = 0; private said = 0; private at = NaN; private tear = 0; private look = new THREE.Vector3(); private shown = ''; private drawn = 0; private stamped: Cut | null = null; private frozen: Cut | null = null;
  private solo: { cut: Cut; at: number; done: (whole: boolean) => void } | null = null;

  constructor(private renderer: THREE.WebGLRenderer, private assets: CharacterAssets, hosts: MonsterAssets) {
    this.scene.name = 'tape'; this.scene.fog = new THREE.FogExp2(0x05070c, 0.036); this.parts = new PartBatch(this.scene); this.monsters = new MonsterView(this.scene, hosts); this.disguise = new Disguise(this.scene, assets, this.parts); this.grabs = new Grabs(this.monsters); this.mules = new Mules(this.scene, assets.toys, this.parts);
    this.moon.position.set(-20, 40, 14); this.monsters.lamps = this.lamps; this.scene.add(this.dome, this.moon, this.flash, this.fire, this.red, this.red.target); for (const l of this.lamps) this.scene.add(l, l.target);
  }
  /** For the glass: linear light once it is sampled, unlit. The same one for as long as the page lives. */
  get texture(): THREE.Texture { return this.vhs.out.texture; }
  /** The picture itself, 512 x 288, sRGB bytes. */
  get target(): THREE.WebGLRenderTarget { return this.vhs.out; }
  get playing(): boolean { return this.programme.length > 0; }

  /** On coming back to the lobby, and whenever the shelf changes. An empty shelf leaves snow. */
  load(cuts: readonly (Cut | null)[]): void {
    this.clear(); let start = 0; for (const c of cuts) if (c) { const len = c.to - c.from + HOLD + GAP; this.programme.push({ cut: c, start, len }); start += len; this.anchor = Math.max(this.anchor, c.to); } this.period = start;
  }
  /** A match begins, or the shelf is empty: everything that was built for a tape goes. The batches and the two pictures stay. */
  clear(): void {
    this.end(false); this.unthread(); for (const r of this.reels.values()) r.stage.dispose(); this.reels.clear(); this.programme.length = 0; this.period = this.anchor = 0; this.clock = NaN; this.now.slot = -1; this.stamped = this.frozen = null;
  }
  /** One tape from its beginning, on this set only, for a file. Afterwards it falls in with the others again. */
  alone(cut: Cut, done: (whole: boolean) => void): void { this.end(false); this.stamped = this.frozen = null; this.solo = { cut, at: 0, done }; }
  private end(whole: boolean) { const s = this.solo; this.solo = null; s?.done(whole); }

  /** Every frame of the lobby. tick = the newest snapshot's. screen = the glass, as `eye` sees it. */
  update(dt: number, tick: number, eye: THREE.Camera, screen: THREE.Mesh | null): void {
    // Snapshots arrive in bunches; the programme runs evenly and leans towards them.
    this.clock += dt * TICK_HZ; const off = tick - this.clock; if (!(Math.abs(off) < 8)) this.clock = tick; else this.clock += off * Math.min(1, dt * 2);
    if (this.solo) this.solo.at += dt * TICK_HZ; this.acc += dt; this.frames++; if (this.frames < 2 || this.acc < 0.028) return;
    if (!this.solo && !(screen && this.inView(eye, screen))) return; // what nobody sees costs nothing
    const step = Math.min(this.acc, 0.1), t0 = performance.now(); this.frames = this.acc = 0; this.t = (this.t + step) % 600;
    const R = this.renderer, target = R.getRenderTarget(); this.picture(step); this.vhs.draw(R); R.setRenderTarget(target); this.now.pictures++; this.now.ms = performance.now() - t0; this.onPicture?.();
    if (this.solo && this.solo.at >= this.solo.cut.to - this.solo.cut.from + HOLD) this.end(true);
  }
  private inView(eye: THREE.Camera, screen: THREE.Mesh) {
    for (let o: THREE.Object3D | null = screen; o; o = o.parent) if (!o.visible) return false; if (!screen.geometry.boundingSphere) screen.geometry.computeBoundingSphere();
    return _f.setFromProjectionMatrix(_m.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse)).intersectsSphere(_s.copy(screen.geometry.boundingSphere!).applyMatrix4(screen.matrixWorld));
  }

  private picture(dt: number) {
    const u = this.vhs.mat.uniforms, solo = this.solo; let cut: Cut | null = null, at = 0;
    if (solo) { cut = solo.cut; at = solo.at; } else if (this.period) { const p = ((this.clock - this.anchor) % this.period + this.period) % this.period; for (const e of this.programme) if (p >= e.start) { cut = e.cut; at = p - e.start; } }
    u.time.value = this.t; u.calm.value = this.gentle ? 1 : 0; const n = this.now; n.slot = cut?.slot ?? -1; n.at = 0; n.still = false; n.seal = 0; n.line = '';
    const len = cut ? cut.to - cut.from : 0, blank = !cut || !cut.snaps.length;
    if (blank || at >= len + HOLD) { this.tear = 0; u.snow.value = 1; u.tear.value = u.still.value = u.seal.value = 0; this.vhs.write(cut ? `TAPE ${cut.slot + 1}` : 'NO TAPE', '', ''); return; }
    const still = at >= len, stop = Math.min(at, len); n.at = cut!.from + stop; n.still = still;
    if (!(still && this.frozen === cut)) { this.roll(cut!, cut!.from + stop, dt); this.frozen = still ? cut : null; }
    this.tear = Math.max(0, this.tear - dt * 2.6); const intro = Math.max(0, 1 - at / 9), seal = still ? THREE.MathUtils.clamp((at - len - SEAL) / FALL, 0, 1) : 0; n.seal = seal;
    if (seal === 1 && this.stamped !== cut) { this.stamped = cut; this.onStamp?.(); if (!this.gentle) this.tear = 0.5; } else if (!still) this.stamped = null;
    u.snow.value = this.gentle ? 0 : intro; u.tear.value = still ? this.tear : Math.max(this.tear, intro * 0.7); u.still.value = +still; u.seal.value = this.gentle ? +(seal > 0) : seal; u.crook.value = (hash(cut!.from) > 0.5 ? 1 : -1) * (0.05 + 0.07 * hash(cut!.to)); u.mode.value = MODE[n.shot]; u.gain.value = GAIN[n.shot];
    const last = this.snap(cut!, cut!.from + stop), who = nameOn(cut!, cut!.subject).toUpperCase(); const own = n.shot === 'cctv' ? this.reel!.fixed : null; n.line = own?.line ?? '';
    if (own) this.vhs.write(`CAM ${String(own.n).padStart(2, '0')}`, 'REC', own.line || clockText(last?.match.elapsed ?? 0), true); else this.vhs.write(n.shot === 'corner' ? `CAM ${2 + cut!.slot}` : n.shot === 'body' ? `BODYCAM ${who}` : '', still ? 'PAUSE' : this.t % 1.2 < 0.75 ? '\u25CF REC' : 'REC', clockText(last?.match.elapsed ?? 0));
  }
  private snap(c: Cut, tick: number): Snapshot | undefined { const s = c.snaps; let a = 0, b = s.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (s[m].tick <= tick) a = m; else b = m - 1; } return s[a]; }

  // ---------- one picture of a tape ----------
  private roll(cut: Cut, tick: number, dt: number) {
    if (this.reel?.cut !== cut || tick < this.at - 1 || tick > this.at + 20) this.thread(cut, tick); const reel = this.reel!, S = cut.snaps; this.at = tick;
    while (this.next < S.length && S[this.next].tick <= tick + 3) { const s = S[this.next++], at = s.tick / TICK_HZ; this.interp.push(s, at); this.mules.push(s, at); }
    while (this.said < cut.events.length && cut.events[this.said].tick <= tick) this.event(cut.events[this.said++].e, cut);
    // Interp looks a tenth of a second back; a tape knows what comes next, so it asks that much later and is exact.
    const now = tick / TICK_HZ + 0.1, s = this.interp.latest; if (!s) return;
    for (const l of this.lamps) l.intensity = 0; this.flash.intensity *= Math.exp(-22 * dt); this.dome.intensity += ((reel.fixed ? 0.6 : 0.22) - this.dome.intensity) * (1 - Math.exp(-7 * dt)); this.fire.intensity = reel.stage.fire && !s.env.blackout ? 26 + 7 * Math.sin(tick * 0.9) * Math.sin(tick * 0.37) : 0; if (reel.stage.fire) this.fire.position.copy(reel.stage.fire);
    this.mules.update(now, dt); this.grabs.update(dt); const poses = this.interp.monsters(now), extras = this.extras; extras.length = 0; for (const p of poses) if (p.kind === 'mimic' && (p.phase === 1 || p.phase === 6)) { const worn = s.players.find(q => q.id === p.target); if (worn) extras.push({ pose: p, worn }); }
    this.monsters.sync(poses, dt); this.disguise.sync(extras, dt, s.players); for (const f of this.falls) { f.t = Math.min(1, f.t + dt * 2.2); f.o.rotation.x = -f.t * f.t * 1.5; f.o.position.y = f.y - (f.y - 0.25) * f.t * f.t * 0.8; }
    const shot = this.shot(cut, tick), key = `${cut.from}${reel.shots.indexOf(shot)}`, fresh = key !== this.shown; if (fresh) { this.shown = key; this.tear = Math.max(this.tear, 0.55); } this.now.shot = shot[1]; let lamp = 0;
    for (const p of s.players) {
      let a = this.avatars.get(p.id); const q = this.interp.sample(p.id, now); if (!q || !p.connected) { if (a) a.holder.visible = false; continue; }
      if (!a) { a = new Avatar(this.assets, p.id, p.char_id); this.scene.add(a.holder); this.parts.adopt(a.holder); this.avatars.set(p.id, a); } a.holder.visible = true; const other = p.carrying || p.carried_by;
      a.mount(this.grabs.mount(q.s) ?? this.mules.mount(q.s)); a.snare(null); a.carry(p.carrying ? 'carrier' : other ? 'rider' : null, other ? this.avatars.get(other) : undefined); a.updatePlaying(dt, q.x, q.y, q.z, q.yaw, q.pitch, q.s); a.ring.visible = false; a.hidden = p.locker > 0; a.root.visible = !a.hidden;
      if (q.s.light && !q.s.dead && !q.s.downed && (p.id === cut.subject || lamp < 1)) { const l = this.lamps[p.id === cut.subject ? 1 : lamp++]; a.muzzle(l.position); _d.set(Math.sin(q.yaw) * Math.cos(q.pitch), Math.sin(q.pitch), Math.cos(q.yaw) * Math.cos(q.pitch)); l.target.position.copy(l.position).addScaledVector(_d, 5); l.target.updateMatrixWorld(); l.intensity = 70 * (q.s.beam || 0); }
    }
    if (shot[1] === 'cctv' && !fresh && tick >= this.drawn && tick - this.drawn < SLOW) return; this.drawn = tick;
    this.film(cut, reel, shot, now, tick, fresh); this.parts.update();
    const R = this.renderer; R.setRenderTarget(this.vhs.raw); R.clear(); R.render(this.scene, this.cam);
  }
  /** Nobody had eyes on them: then the bodycam simply runs on. */
  private shot(cut: Cut, tick: number) { const t = (tick - (cut.to - AFTER)) / TICK_HZ; const list = this.reel!.shots; let i = 0; while (t >= list[i][0]) i++; return list[i][1] === 'its' && !this.reel!.hunter && !this.reel!.friend ? list[i + 1] : list[i]; }

  private film(cut: Cut, reel: Reel, shot: Shot, now: number, tick: number, fresh: boolean) {
    const c = this.cam, q = this.interp.sample(cut.subject, now); if (q) _a.set(q.x, q.y + (q.s.downed || q.s.dead ? 0.4 : 1.35), q.z); this.red.intensity = 0; this.red.distance = 24; let fov: number = FOV[shot[1]];
    if (shot[1] === 'cctv') {
      const f = reel.fixed!; c.position.copy(f.at); c.lookAt(f.to); // bolted to the wall. A ring of lamps round the lens that only the lens can see
      this.red.position.copy(f.at); this.red.target.position.copy(f.to); this.red.target.updateMatrixWorld(); this.red.distance = 60; this.red.intensity = 9 * Math.max(1, f.at.distanceTo(_a) / 6) ** 1.2;
    } else if (shot[1] === 'its' && reel.hunter) {
      const m = this.interp.enemies.find(e => e.id === reel.hunter); if (m && this.monsters.eye(m.id, c.position, _d, _b.copy(_a).setY(_a.y - 1.1))) c.lookAt(_b.copy(c.position).add(_d)); else if (m) { c.position.set(m.p[0], m.p[1] + 1.6, m.p[2]); c.lookAt(_a); }
      // It needs no torch.
      this.red.position.copy(c.position); this.red.target.position.copy(_a); this.red.target.updateMatrixWorld(); this.red.intensity = 8;
    } else if (shot[1] !== 'corner') {
      const id = shot[1] === 'its' ? reel.friend : cut.subject, p = this.interp.sample(id, now), a = this.avatars.get(id);
      if (p && a) { // it hangs on the chest, so it goes where the chest goes
        a.holder.updateMatrixWorld(true); a.ctrl.bones['spine_02'].getWorldPosition(_b); const low = p.s.downed || p.s.dead, pitch = low ? 0.15 : p.pitch; _d.set(Math.sin(p.yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(p.yaw) * Math.cos(pitch));
        c.position.copy(_b).addScaledVector(_d, low ? 0.55 : 0.17); c.position.y += low ? 0.05 : 0.31; c.up.copy(UP).applyAxisAngle(_d, low ? 1.15 : 0.05 * Math.sin(tick * 0.31) * Math.min(1, Math.hypot(p.s.v[0], p.s.v[2]) / 4)); c.lookAt(_b.copy(c.position).add(_d)); c.up.copy(UP);
        if (id !== cut.subject) c.lookAt(_a);
      }
    } else {
      const i = SHOTS.indexOf(shot) ? 1 : 0, at = reel.corners[i] ??= this.hang(cut, reel, i); c.position.copy(at); if (fresh) this.look.copy(_a); // a motor that is always a little late
      this.look.lerp(_a, 0.05); c.lookAt(this.look); fov = THREE.MathUtils.clamp(2 * Math.atan(2.1 / Math.max(1, at.distanceTo(this.look))) * 57.3, 34, 70); this.red.position.copy(at); this.red.target.position.copy(this.look); this.red.target.updateMatrixWorld(); this.red.intensity = 9;
    }
    if (c.fov !== fov) { c.fov = fov; c.updateProjectionMatrix(); } c.updateMatrixWorld(true);
  }
  /** A place under the eaves or on a trunk from which most of this shot can be seen. The same on every client: nothing here is left to chance. */
  private hang(cut: Cut, reel: Reel, i: number): THREE.Vector3 {
    const moment = cut.to - AFTER, from = i ? moment + 0.7 * TICK_HZ : cut.from, to = i ? cut.to : moment - 4.5 * TICK_HZ, path = [0.1, 0.4, 0.7, 1].map(k => { const p = this.snap(cut, from + (to - from) * k)?.players.find(p => p.id === cut.subject); return p ? new THREE.Vector3(p.p[0], p.p[1] + (p.downed || p.dead ? 0.45 : 1.3), p.p[2]) : null; }).filter(p => p !== null);
    const mid = path[path.length >> 1] ?? _a.clone(), best = mid.clone().add(_b.set(0, 1, 0.8)), first = hash(cut.from + i) * Math.PI * 2, spot = new THREE.Vector3(); let top = -1;
    for (const [far, up] of [[5.6, 1.6], [4.0, 1.3], [7.5, 2.2], [2.6, 0.9], [1.6, 0.6]]) for (let k = 0; k < 9; k++) {
      const a = first + k * 2.399; spot.set(mid.x + Math.sin(a) * far, mid.y + up, mid.z + Math.cos(a) * far); if (!reel.stage.free(spot.x, spot.y, spot.z)) continue;
      let n = 0; for (const p of path) if (reel.stage.sees(spot, p)) n++; if (n > top) { top = n; best.copy(spot); } if (n === path.length) return best;
    }
    return best;
  }

  // ---------- threading ----------
  private thread(cut: Cut, tick: number) {
    this.unthread(); this.vhs.carve(stampText(cut.stamp, cut.level), cut.by ? nameOn(cut, cut.by) : ''); let r = this.reels.get(cut); if (!r) this.reels.set(cut, r = this.prepare(cut)); this.reel = r; this.scene.add(r.stage.root); r.stage.root.updateMatrixWorld(true); if (cut.world) { this.mules.build(cut.world); this.monsters.build(cut.world); }
    // Somebody who looks up in the middle of a tape gets the last half second as a run-up.
    while (this.next < cut.snaps.length - 1 && cut.snaps[this.next].tick < tick - 15) this.next++; while (this.said < cut.events.length && cut.events[this.said].tick < tick - 1) { const e = cut.events[this.said++].e; if (e.kind === 'grab' || e.kind === 'grab_end') this.grabs.event(e); }
  }
  private unthread() {
    this.reel?.stage.root.removeFromParent(); this.reel = null; this.next = this.said = 0; this.at = NaN; this.shown = ''; this.interp.reset(); this.mules.clear(); this.grabs.clear(); this.disguise.clear(); this.monsters.clear(); this.falls.length = 0; this.flash.intensity = 0; this.frozen = null;
    for (const a of this.avatars.values()) { this.parts.release(a.holder); a.dispose(); } this.avatars.clear(); this.parts.update();
  }
  private prepare(cut: Cut): Reel {
    const track = cut.snaps.flatMap(s => { const p = s.players.find(p => p.id === cut.subject); return p ? [p.p] : []; }), xs = track.map(p => p[0]), zs = track.map(p => p[2]), x = (Math.min(...xs) + Math.max(...xs)) / 2 || 0, z = (Math.min(...zs) + Math.max(...zs)) / 2 || 0, spread = track.length ? Math.max(...track.map(p => Math.hypot(p[0] - x, p[2] - z))) : 0;
    const moment = cut.to - AFTER, list = <T>(out: readonly T[], get: (s: Snapshot) => readonly T[] | null) => { for (const s of cut.snaps) { const l = get(s); if (l && (s.tick <= moment || !out.length)) out = l; } return out; };
    const stage = new Stage(cut.world!, x, z, Math.min(40, spread), list(cut.before.breakables, s => s.breakables), list(cut.before.structures, s => s.structures));
    // Who had eyes on them: whatever struck or held them last before it happened, else the nearest that was hunting them, else a friend with a gun.
    let hunter = 0, friend = 0; for (const { tick, e } of cut.events) if (tick <= moment + 3) { if ((e.kind === 'grab' || e.kind === 'grab_end') && e.target === cut.subject) hunter = e.by; else if (e.kind === 'enemy_attack' && e.target === cut.subject) hunter = e.id; else if (e.kind === 'hit_impulse' && e.target === cut.subject && e.by && e.by !== cut.subject) friend = e.by; }
    const s = this.snap(cut, moment - TICK_HZ), me = s?.players.find(p => p.id === cut.subject), there = s?.enemies ?? cut.snaps.find(k => k.tick > (s?.tick ?? 0) && k.enemies)?.enemies ?? [];
    if (!there.some(m => m.id === hunter)) hunter = 0; if (!hunter && me) { let d = 24; for (const m of there) { const k = Math.hypot(m.p[0] - me.p[0], m.p[2] - me.p[2]) * (m.target === cut.subject ? 0.5 : 1); if (k < d && m.state !== 'dead') { d = k; hunter = m.id; } } }
    if (cut.stamp === 'shot_friend' && cut.by && cut.by !== cut.subject) { friend = cut.by; hunter = 0; } if (!s?.players.some(p => p.id === friend && p.connected && !p.dead)) friend = 0; if (hunter) friend = 0;
    const fixed = covering(cut, stage, moment); return { cut, stage, hunter, friend, corners: [null, null], fixed, shots: fixed ? HOUSE : SHOTS };
  }

  private event(e: GameEvent, cut: Cut) {
    this.monsters.event(e); this.grabs.event(e); const jolt = (k: number) => { this.tear = Math.max(this.tear, k); };
    switch (e.kind) {
      case 'shot_fx': this.avatars.get(e.by)?.fire(e.weapon); if (e.weapon !== 3) { this.flash.position.fromArray(e.p); this.flash.position.x += e.dir[0] * 0.6; this.flash.position.z += e.dir[2] * 0.6; this.flash.intensity = this.gentle ? 6 : 34; } break;
      case 'enemy_died': { const o = this.monsters.detach(e.id); if (o) this.falls.push({ o, t: 0, y: o.position.y }); break; }
      case 'explosion': this.flash.position.fromArray(e.p).setY(e.p[1] + 1); this.flash.intensity = this.gentle ? 20 : 160; jolt(1); break;
      case 'lightning': if (!this.gentle) this.dome.intensity = 0.5 + 1.6 * e.power; break;
      case 'player_downed': case 'limb_sever': case 'eject': case 'player_died': if (e.target === cut.subject) jolt(1); break;
      case 'grab': case 'hit_impulse': if (e.target === cut.subject) jolt(0.75); break;
      case 'vehicle_crash': jolt(0.8);
    }
  }
  /** Where the tape has this player right now, for the check against what was live. */
  where(id: number): THREE.Vector3 | null { return this.avatars.get(id)?.holder.position ?? null; }
  dispose(): void { this.clear(); this.monsters.dispose(); this.mules.dispose(); this.parts.dispose(); this.vhs.dispose(); }
}
