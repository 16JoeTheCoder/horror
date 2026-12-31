// First-person play: fixed-tick input, prediction, camera feel, ADS and the viewmodel.
import { tuned } from '../net/tuned';
import * as THREE from 'three';
import { CHARACTERS, SQUAD_ORDER } from '../../../shared/characters';
import type { CharacterInit, GameEvent, InputFrame, InteractInit, Mode, PlayerSnap, Vec3, WeaponInit } from '../../../shared/protocol';
import { CARRY_SPEED_MULT, CUE, CORE_SPEED_MULT, DRUM_ID, DRUM_SPEED_ALONE, DRUM_SPEED_MULT, EYE_CROUCH, EYE_DOWNED, EYE_STAND, KCC_OFFSET, PANT_BELOW, ROLL_DURATION, STAND_HEIGHT } from '../../../shared/protocol';
import type { CharacterAssets } from '../entities/Characters';
import type { Physics } from '../physics/World';
import { Input } from './Input';
import { DT, Predictor, depthAt, type MoveCtx } from './Prediction';
import { glass } from './Glass';
import { Hands } from './Hands';
import { GrabView } from './GrabView';
import { LockerView } from './LockerView';
import { beamOf } from './Torch';
import { VehicleView } from './VehicleView';
import type { MonsterPose } from '../net/MonsterPose';
import { Viewmodel } from './Viewmodel';
import { tap } from './Tap';
import { SLAM_AFTER } from '../audio/StJude';
import { atDesk, jude } from '../ui/Watch';

/** Vertical degrees. Aimed the world grows by the same 1.38 as it always did. */
const HIP_FOV = 68, ADS_FOV = 52, ROLL_DIP = 0.52, ROLL_BANK = 15 * Math.PI / 180;
/** Free aim: the muzzle may lead the camera by this many radians from the hip. */
const DEADZONE = 3.8 * Math.PI / 180;
const _d = new THREE.Vector3(), _was = new THREE.Vector3(), _iq = new THREE.Quaternion(), _seat = new THREE.Vector3();
/** Falling over: how low the eye ends up, how far the head goes back, and how fast you go down and get up. */
const FLOOR_EYE = 0.34, SKY = 0.95, DOWN = 15, UP = 5.5, GET_UP = 0.30;
/** A blast: how far it is felt, in its own radii, and how hard and how long the camera takes it. */
const FELT = 4.5, KICK = 0.085, SETTLE = 4.2;
/** The two big ones: how hard a blow, their own feet and a wall they run into shake the ground, from how many metres away, and how the ring travels (boss.rs). */
const BLOW = [0.75, 24], STAMP = [0.85, 30], WALL = [0.7, 30], FOOT = 0.17, WAVE = 10, WAVE_R = 17;
/** Seconds between two throws, as throw.rs has it. */
const AGAIN = 0.7;
/** When the knuckles land, seconds: `knuckles` in audio/Gear.ts. */
const KNOCKS = [0, 0.92, 1.90];
/** The glass room of St. Jude (maps/st_jude.rs GLASS, CORE): only who stands in it feels a pane taken. */
const GLASS = 7, CORE = 2.4;
export interface FpsHooks { send(f: InputFrame): void; shot(slot: number): void; step(): void; roll(): void; /** What the hands do to the gun: a magazine, one shell, the pump after the last; an active reload that locked or fumbled, at = whose (null = own). */ sound?(kind: 'reload' | 'shell' | 'pump' | 'lock' | 'clatter', at?: THREE.Vector3 | null): void }

/** How far a mounted gun turns to either side, down and up: `redline.rs`. */
const MG_YAW = Math.PI / 3, MG_PITCH = [-25 * Math.PI / 180, 35 * Math.PI / 180] as const;
export class FpsController {
  readonly vm: Viewmodel;
  pred: Predictor | null = null;
  readonly feet = new THREE.Vector3();
  /** While somebody carries this player: where the carrier's back is drawn this frame. App sets it. */
  readonly ride = new THREE.Vector3(); private riding = false; private readonly hoist = new THREE.Vector3();
  /** What holds this player, as drawn this frame. App sets all of it before `update`: the cart they sit on (its root), the monster that
   *  has them and its head, and how loud their own voice is, 0..1. Anything left null falls back to the last snapshot. */
  cart: THREE.Object3D | null = null; captor: MonsterPose | null = null; jaw: THREE.Object3D | null = null; loud = 0;
  /** From the settings: vertical view in degrees from the hip. */
  hip = HIP_FOV;
  readonly hands: Hands; readonly grab: GrabView; readonly seat = new VehicleView(); readonly locker: LockerView; private fall = 0; private shock = 0; private throwCd = 0;
  ads = 0; me: PlayerSnap | null = null;
  /** Current camera sway amplitude, radians. */
  sway = 0;
  /** Muzzle minus camera, radians. The camera is the one that lags: input.yaw/pitch is always the muzzle. */
  readonly lag = { yaw: 0, pitch: 0 };
  /** Muzzle direction in the world, and where it sits on screen in NDC before the lens curve. */
  readonly aimDir = new THREE.Vector3(0, 0, 1); readonly aim = new THREE.Vector2();
  private acc = 0; private eye = EYE_STAND; private stride = 0; private fireCd = 0; private prevFire = false; private predicted = 0;
  /** CS19. A story starts with the gun on its sling. `drawCd` mirrors the quarter second the server takes to bring it up. */
  private story = false; private slungAsk = false; private drawCd = 0;
  /** CS19: places the body could use with F; the free hand lifts a little when standing at one. */
  private spots: [number, number][] = []; private nearUse = 0;
  private lastYaw = 0; private lastPitch = 0; private leadYaw = 0; private leadPitch = 0; private still = 0; private fear = 0; private side = 0; private checking = 0; private prevCheck = false; private bank = 0; private load = 0; private steps = 0; private land = 0; private wasGrounded = true; private wasRolling = false; private t = 0;

  constructor(readonly camera: THREE.PerspectiveCamera, assets: CharacterAssets, readonly input: Input, private hooks: FpsHooks) { this.vm = new Viewmodel(assets); this.hands = new Hands(this.vm); this.grab = new GrabView(); this.locker = new LockerView(this.vm); this.vm.onShell = last => { if (last) this.hooks.sound?.('pump'); else this.hooks.sound?.('shell'); }; }
  /** Reduced flashes or motion: no head wrenched round, no lean on the Mule, no fall that spins. */
  set gentle(on: boolean) { this.calm = this.grab.gentle = this.seat.gentle = this.locker.gentle = on; } private calm = false;
  /** With every WorldInit. */
  build(w: { interacts: readonly InteractInit[]; mode?: Mode }) { this.locker.lockers = w.interacts.filter(t => t.kind === 'locker'); this.locker.stop(); this.shock = this.stamps.length = 0; this.story = w.mode === 'story1' || w.mode === 'story2'; this.spots = w.interacts.filter(t => t.kind !== 'locker').map(t => [t.p[0], t.p[2]]); this.nearUse = 0; }
  /** `torch`, `explosion`, what a boss does to the ground, and the blow that opens a locker; everything else is ignored. */
  /** Where a teammate stands, by the low byte of the id as cues carry it. App sets it; null = not drawn. */
  where: (pid: number) => THREE.Vector3 | null = () => null;
  /** A byte cue (`CUE`): 8 answers somebody's one try at a faster reload, 7 is a pane of the booth taken. */
  cue(id: number, b: Uint8Array, me: number): void {
    if (id === CUE.reload) {
      const jam = b[1] !== 0, mine = b[0] === (me & 255);
      if (mine) { tap.answer(jam); if (jam) this.vm.fumble(); else this.vm.snap(); }
      const at = mine ? null : this.where(b[0]); if (mine || at) this.hooks.sound?.(jam ? 'clatter' : 'lock', at);
    } else if (id === CUE.slam) { const c = this.camera.position; if (Math.hypot(c.x, c.z) < GLASS && c.y > CORE) this.slam = this.t + SLAM_AFTER; }
  }
  private run = 0; private pant = 0; private puff = 0; private slam = 0; private prevR = false; private prevPull = false;
  event(e: GameEvent): void {
    const m = this.me; if (!m) return;
    if (e.kind === 'torch') { if (e.target === m.id && e.what === 'smack') this.hands.smack(); }
    else if (e.kind === 'explosion') { const d = Math.hypot(e.p[0] - this.camera.position.x, e.p[1] - this.camera.position.y, e.p[2] - this.camera.position.z), k = Math.max(0, 1 - d / (e.radius * FELT)); this.shock = Math.min(1, Math.max(this.shock, k * k * 1.15)); }
    else if (e.kind === 'boss') {
      if (e.what === 'land') this.quake(e.p, BLOW); else if (e.what === 'crash') this.quake(e.p, WALL);
      // The stamp has no event of its own: it comes when the ring says so, and then the ground under you, when the ring gets there.
      else if (e.what === 'ring') { this.stamps.push({ id: e.id, p: e.p, at: this.t + e.t, wave: false }, { id: e.id, p: e.p, at: this.t + e.t + this.off(e.p) / WAVE, wave: true }); }
    } else if ((e.kind === 'enemy_sever' || e.kind === 'enemy_died') && this.stamps.length) this.stamps = this.stamps.filter(s => s.id !== e.id); // broken off
    else if (e.kind === 'collapse') { const c = this.camera.position, k = Math.max(0, 1 - Math.hypot(e.p[0] - c.x, e.p[1] - c.y, e.p[2] - c.z) / 30); this.shock = Math.max(this.shock, k * (e.done ? 0.8 : 0.3)); }
    else if (e.kind === 'hit_impulse' && e.target === m.id && e.by === 0 && (this.locker.active || this.t - this.stepped < 0.25)) this.locker.rip();
    else if (e.kind === 'interact' && e.what === 'locker' && e.by === m.id) { if (e.key === 'knock') this.knocks = 0; else { this.knocks = 9; this.stepped = e.key === 'out' ? this.t : -9; if (e.key === 'found') { this.locker.rip(); this.shock = Math.max(this.shock, 0.8); } } }
  }
  private stamps: { id: number; p: Vec3; at: number; wave: boolean }[] = [];
  private off(p: Vec3) { const c = this.camera.position; return Math.hypot(p[0] - c.x, p[1] - c.y, p[2] - c.z); }
  private quake(p: Vec3, [hard, far]: readonly number[]) { const k = Math.max(0, 1 - this.off(p) / far); this.shock = Math.max(this.shock, k * k * hard); }
  /** Something heavy put a foot down. k 0..1 = how near. */
  jolt(k: number): void { this.shock = Math.max(this.shock, k * FOOT); }
  private stepped = -9; private burst = 0;
  /** Seconds since something knocked. The door touches your forehead three times. */
  private air = 1; private knocks = 9; private reloads = false;
  /** Something else decides where this body is. */
  private get held() { const m = this.me!; return m.carried_by !== 0 || m.vehicle !== 0 || m.grabbed_by !== 0 || m.locker !== 0; }
  /** Metres of water above the feet. */
  get depth() { const c = this.pred?.cur; return c ? depthAt(this.pools, this.water, c.x, c.y, c.z) : 0; }

  begin(phys: Physics, me: PlayerSnap) {
    this.pred = new Predictor(phys, me); this.me = me; this.flood(); this.input.yaw = me.yaw; this.input.pitch = 0; this.input.weapon = me.weapon; this.input.lastGun = me.weapon; if (this.story || me.slung) this.input.sling(); this.slungAsk = this.story || me.slung; this.drawCd = 0; this.input.enabled = true; this.input.lower(false);
    this.vm.setCharacter(me.char_id); this.eye = EYE_STAND; this.acc = 0; this.ads = 0; this.lastYaw = me.yaw; this.lastPitch = 0; this.leadYaw = this.leadPitch = 0; this.fear = me.fear; this.checking = 0; this.riding = this.held; this.grab.stop(); this.seat.stop(); this.locker.stop(); this.hands.drop(); this.shock = this.throwCd = 0; this.fall = 0; this.slam = 0; tap.stop(); tap.after = 0; this.hoist.set(0, 0, 0); this.load = 0; this.knocks = 9; this.air = 1; this.run = this.pant = glass.spent = 0; this.reloads = false; this.input.slots = me.has_shotgun ? 4 : 3;
  }
  end() { glass.spent = 0; this.pred = null; this.input.enabled = false; this.input.release(); }

  /** With every WorldInit, and with every snapshot before `snapshot`: the pools of the map and the height of the water in them. */
  pools: readonly Vec3[] = []; water = 0;
  private flood() { const p = this.pred; if (p) { p.pools = this.pools; p.water = this.water; } }
  private ctx(c: CharacterInit): MoveCtx { const m = this.me!; return { downed: m.downed, dead: m.dead, reviving: m.reviving || m.trip_t > 0 || m.snare_t > 0 || tuned.sector.pinned, held: this.held, loaded: m.carrying !== 0, speedMult: (m.carrying ? CARRY_SPEED_MULT : m.core === DRUM_ID ? (tuned.alone ? DRUM_SPEED_ALONE : DRUM_SPEED_MULT) : m.core ? CORE_SPEED_MULT : 1) * tuned.speed, rollDistance: c.roll_distance, rollCooldown: c.roll_cooldown , spend: tuned.stamina}; }
  snapshot(me: PlayerSnap, chars: CharacterInit[]) {
    if (this.me?.dead && !me.dead) { this.input.yaw = this.lastYaw = me.yaw; this.leadYaw = this.leadPitch = 0; }
    if (me.carrying) { this.input.lastGun = 2; this.input.weapon = 2; } // one hand is full
    this.me = me; this.input.slots = me.has_shotgun ? 4 : 3; if (this.input.weapon === 4 && !me.has_shotgun) this.input.weapon = 1; this.flood(); this.pred?.reconcile(me, this.ctx(chars[me.char_id]));
    // The server has the last word on whether the gun hangs on its sling (not in Sector-9, not mid-reload or jammed).
    if (this.input.slung && !me.slung && (tuned.sector.on || me.jammed || me.reload_t > 0)) { this.input.weapon = me.weapon; this.input.lastGun = me.weapon; }
  }
  /** True when this shot's flash and sound already played locally. */
  consumePredicted() { if (this.predicted > 0) { this.predicted--; return true; } return false; }
  get alive() { return !!this.me && !this.me.downed && !this.me.dead; }
  /** Where the server's hands are: predicted feet plus its fixed eye heights, without bob, lag or blending. For `reach`, with `aimDir`. */
  hand(out: THREE.Vector3): THREE.Vector3 {
    const m = this.pred!.cur; return out.set(m.x, m.y + (!this.alive ? EYE_DOWNED : m.height < STAND_HEIGHT - 0.01 || this.held ? EYE_CROUCH : EYE_STAND), m.z);
  }
  get rollCd() { return this.pred?.cur.rollCd ?? 0; }

  update(dt: number, chars: CharacterInit[], weapons: WeaponInit[], fireLight: number, flash: number) {
    const p = this.pred, me = this.me; if (!p || !me) return;
    const c = chars[me.char_id], ctx = this.ctx(c), I = this.input; this.t += dt;
    I.winds = this.alive && !this.held && !me.reviving && !me.core && !me.carrying && p.cur.rollT <= 0 && me.trip_t <= 0; I.failing = me.light && me.fault !== 'none'; this.throwCd -= dt;
    if (tuned.sector.arc !== null) { const off = Math.atan2(Math.sin(I.yaw - tuned.sector.arc), Math.cos(I.yaw - tuned.sector.arc)); if (Math.abs(off) > MG_YAW) I.yaw += Math.sign(off) * MG_YAW - off; I.pitch = Math.min(MG_PITCH[1], Math.max(MG_PITCH[0], I.pitch)); }
    this.drawCd = Math.max(0, this.drawCd - dt); this.acc = Math.min(this.acc + dt, DT * 5);
    while (this.acc >= DT) {
      this.acc -= DT; I.reloading = tap.on; I.armed = tap.on && !tap.tried;
      const f = I.sample(); const slungNow = I.slung; if (!slungNow && this.slungAsk) this.drawCd = 0.25; this.slungAsk = slungNow;
      if (me.trip_t > 0) f.crouch = true; this.hooks.send(f); p.push(f, ctx); this.tryFire(f, weapons, c); this.reloadFrame(f, weapons); if (f.clear_jam && me.jammed) this.vm.strike();
      if (f.throw_kind && I.winds && this.throwCd <= 0 && me.nades[f.throw_kind - 1] > 0) { this.throwCd = AGAIN; this.hands.throw(f.throw_kind === 1 ? 'flare' : 'frag'); }
      if (p.cur.rollT > 0 && !this.wasRolling) this.hooks.roll(); this.wasRolling = p.cur.rollT > 0;
    }
    const m = p.cur, held = this.held; _was.copy(this.feet); const seated = this.seat.update(dt, me.vehicle, me.seat, me.vehicle ? this.cart : null, I, _seat), gripped = me.grabbed_by !== 0 && this.alive;
    if (seated) this.feet.copy(_seat); else if (gripped && this.captor) this.grab.place(this.captor, this.feet); else if (me.carried_by) this.feet.copy(this.ride); else if (held) this.feet.set(m.x, m.y, m.z); else { p.view(this.acc / DT, dt, this.feet); this.feet.y -= KCC_OFFSET; }
    const hid = this.locker.update(dt, this.alive ? me.locker : 0, I, this.feet);
    // Hoisted or set down: the eye travels there instead of appearing there. Further than any arm reaches is a respawn.
    if (held !== this.riding) { this.riding = held; this.hoist.subVectors(_was, this.feet); if (this.hoist.length() > 4) this.hoist.set(0, 0, 0); }
    this.feet.add(this.hoist.multiplyScalar(Math.exp(-7 * dt)));

    // Eye height, then the roll: a dip and a gentle bank instead of a 360 degree flip.
    const speed = Math.hypot(m.vx, m.vz), low = m.height < STAND_HEIGHT - 0.01, rolling = m.rollT > 0;
    const rollLeft = Math.max(0, m.rollT + (rolling ? DT - this.acc : 0)), env = rolling ? Math.sin(Math.PI * Math.min(1, Math.max(0, 1 - rollLeft / ROLL_DURATION))) ** 0.8 : 0;
    const base = !this.alive ? EYE_DOWNED : hid ? LockerView.EYE : (low && !rolling) || this.riding ? EYE_CROUCH : EYE_STAND;
    this.eye += (base - this.eye) * (1 - Math.exp(-13 * dt));
    const landed = m.grounded && !this.wasGrounded; if (landed) this.land = 1; this.wasGrounded = m.grounded; this.land *= Math.exp(-9 * dt);
    this.bank += ((rolling ? -m.rollDir * ROLL_BANK * env : this.alive ? 0 : 0.16) - this.bank) * (1 - Math.exp(-22 * dt));

    const aim = this.alive && I.ads && !rolling && !gripped && me.trip_t <= 0 && !me.core && !hid && !me.cranking && !(me.vehicle && me.seat === 0) && !me.on_air && me.weapon !== 3 && me.reload_t <= 0 && !me.jammed && !me.mag_check && !me.slung ? 1 : 0;
    this.ads += (aim - this.ads) * (1 - Math.exp(-15 * dt)); if (Math.abs(aim - this.ads) < 0.002) this.ads = aim;
    I.punchX *= Math.exp(-7 * dt); I.punchY *= Math.exp(-7 * dt);

    this.stride += m.grounded && !rolling && this.alive ? speed * dt : 0; if (this.stride > (low ? 1.5 : 2.1)) { this.stride = 0; this.steps ^= 1; this.hooks.step(); }
    this.load += ((me.carrying && this.alive ? 1 : 0) - this.load) * (1 - Math.exp(-6 * dt)); // somebody on the shoulder: deeper steps and a lean from foot to foot
    const gait = m.grounded && this.alive ? Math.min(1, speed / 4) * (1 - this.ads * 0.8) : 0, run = gait > 0 ? THREE.MathUtils.smoothstep(speed, 2.6, 3.7) : 0; this.run += (run - this.run) * (1 - Math.exp(-5 * dt));
    // The eye is lowest when a foot lands (`hooks.step`) and hangs over the foot that carries: a brisk walk is mostly the first, a sprint throws the whole chest from side to side.
    const calm = this.calm ? 0 : 1, foot = (this.steps + Math.min(1, this.stride / (low ? 1.5 : 2.1))) * Math.PI, bob = Math.abs(Math.sin(foot)) * (0.020 + 0.022 * this.run) * gait * (1 + 1.1 * this.load) * (this.calm ? 0.35 : 1), rock = Math.cos(foot) * gait * calm, shift = rock * (0.007 + 0.024 * this.run);
    const lean = this.load * (0.016 + 0.017 * gait * Math.sin(foot)) - rock * (0.0022 + 0.0105 * this.run), nod = Math.sin(foot * 2 + 0.6) * gait * calm * (0.0012 + 0.0052 * this.run);
    // On your back: down fast, the sky, and up again before the server lets the legs go.
    const flat = me.trip_t > GET_UP && this.alive ? 1 : 0; this.fall += (flat - this.fall) * (1 - Math.exp(-(flat ? DOWN : UP) * dt)); if (!flat && this.fall < 0.004) this.fall = 0;
    this.camera.position.set(this.feet.x, this.feet.y + this.eye + (FLOOR_EYE - this.eye) * this.fall - env * ROLL_DIP + bob - this.load * 0.05 - this.land * 0.07, this.feet.z);
    this.camera.position.x -= Math.cos(I.yaw) * shift; this.camera.position.z += Math.sin(I.yaw) * shift;
    // Out of breath: the edge of the picture closes with every gasp, and never quite opens.
    const left = 100 - me.tired, gasp = this.alive && left < PANT_BELOW ? 1 - left / PANT_BELOW : 0; this.pant += ((gasp && !this.calm ? 0.25 + 0.75 * gasp : 0) - this.pant) * (1 - Math.exp(-3 * dt)); this.puff = (this.puff + dt * (1.35 + 0.5 * gasp)) % 1; glass.spent = this.pant < 0.004 ? 0 : this.pant * (0.55 + 0.45 * Math.sin(this.puff * 6.2832));
    this.grab.update(dt, gripped ? me.grabbed_by : 0, this.captor, this.jaw, this.camera.position, I); if (this.grab.lean > 1e-3) this.camera.position.lerp(this.grab.face, Math.min(0.5, this.grab.lean / Math.max(0.3, this.camera.position.distanceTo(this.grab.face))));
    // Free aim. Mouse movement goes to the muzzle first; the camera is dragged at the edge of the deadzone and
    // catches up once the hand rests. Recoil lifts the muzzle the same way.
    const aimYaw = I.yaw + I.punchY, aimPitch = THREE.MathUtils.clamp(I.pitch + I.punchX, -1.5, 1.5), dYaw = I.yaw - this.lastYaw, dPitch = I.pitch - this.lastPitch; this.lastYaw = I.yaw; this.lastPitch = I.pitch;
    this.still = Math.abs(dYaw) + Math.abs(dPitch) > 2e-4 ? 0 : this.still + dt;
    const zone = this.alive ? DEADZONE * (1 - this.ads) : 0, follow = Math.exp(-(1.5 + 7 * THREE.MathUtils.smoothstep(this.still, 0.05, 0.25) + this.ads * 20) * dt);
    this.leadYaw = (this.leadYaw + dYaw) * follow; this.leadPitch = (this.leadPitch + dPitch) * follow;
    const lead = Math.hypot(this.leadYaw, this.leadPitch), k = lead > zone ? zone / lead : 1; this.leadYaw *= k; this.leadPitch *= k;
    // Sway: breathing, plus a fast quiver that grows with fear.
    this.fear += (me.fear - this.fear) * (1 - Math.exp(-6 * dt));
    // Held breath: the picture stands still, until there is no air left and it shakes.
    this.air += ((me.holding ? 0.25 + 1.5 * me.breath ** 3 : 1 + 0.9 * me.breath) - this.air) * (1 - Math.exp(-5 * dt));
    this.sway = this.air * (0.0021 + 0.0012 * Math.min(1, speed / 5)) * (1 - this.ads * 0.45) * (1 + 2.6 * this.fear);
    const t = this.t, f = this.fear, still = 1 - 0.45 * f, sx = this.sway * (still * Math.sin(t * 0.83) + 0.45 * f * Math.sin(t * 31) * Math.sin(t * 2.3)), sy = this.sway * (still * Math.sin(t * (1.6 + f * 2.6)) + 0.45 * f * Math.sin(t * 37 + 1));
    const camYaw = aimYaw - this.leadYaw - I.punchY * 0.35 * (1 - this.ads) + sx, camPitch = THREE.MathUtils.clamp(aimPitch - this.leadPitch - I.punchX * 0.35 * (1 - this.ads) + sy + this.seat.pitch + this.fall * (SKY - Math.max(0, aimPitch) * 0.6), -1.55, 1.55);
    this.lag.yaw = aimYaw - camYaw; this.lag.pitch = aimPitch - camPitch;
    // A blast: up, then a shudder that dies away. It moves the picture, never the muzzle.
    for (let i = this.stamps.length - 1; i >= 0; i--) { const s = this.stamps[i]; if (t < s.at) continue; this.stamps.splice(i, 1); if (!s.wave) this.quake(s.p, STAMP); else if (this.off(s.p) < WAVE_R + 1) this.shock = Math.max(this.shock, 0.42); }
    if (this.slam && t >= this.slam) { this.slam = 0; this.shock = Math.max(this.shock, 0.95); } // the pane takes it, the room shudders: nothing is hurt
    if (this.knocks < 3) { const was = this.knocks; this.knocks += dt; for (const k of KNOCKS) if (was <= k && this.knocks > k) this.shock = Math.max(this.shock, 0.22); }
    this.shock *= Math.exp(-SETTLE * dt); if (this.shock < 0.004) this.shock = 0; const hit = this.shock * (this.calm ? 0.2 : 1) * KICK, jx = hit * (Math.sin(t * 57) + 0.6 * Math.sin(t * 91 + 1)), jy = hit * (0.7 * this.shock + Math.sin(t * 63 + 2) + 0.5 * Math.sin(t * 103)), jz = hit * 0.8 * Math.sin(t * 49 + 3);
    this.camera.rotation.set(THREE.MathUtils.clamp(camPitch + jy + nod, -1.55, 1.55), camYaw + Math.PI + jx, jz + this.bank + lean + this.grab.roll + this.seat.roll + this.fall * 0.09, 'YXZ');
    const fov = this.hip + (ADS_FOV - this.hip) * this.ads + this.grab.wide; if (Math.abs(this.camera.fov - fov) > 0.01) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    this.camera.updateMatrixWorld(true); this.locker.place(this.camera); this.hands.update(me, dt, this.camera, seated && me.seat === 0 ? this.cart!.getObjectByName('steering') ?? null : null, this.loud);

    // The weapon and the crosshair both follow the muzzle direction, whatever the camera does.
    this.aimDir.set(Math.sin(aimYaw) * Math.cos(aimPitch), Math.sin(aimPitch), Math.cos(aimYaw) * Math.cos(aimPitch));
    _d.copy(this.aimDir).applyQuaternion(_iq.copy(this.camera.quaternion).invert()); const h = Math.tan(this.camera.fov * Math.PI / 360) * Math.max(0.05, -_d.z);
    this.aim.set(_d.x / h / this.camera.aspect, _d.y / h);
    const side = -m.vx * Math.cos(aimYaw) + m.vz * Math.sin(aimYaw); this.vm.push(dYaw, dPitch, side - this.side, landed ? 5 : 0); this.side = side;
    const reloads = me.reload_t > 0 && this.alive; if (reloads && !this.reloads && me.weapon !== 4) this.hooks.sound?.('reload'); this.reloads = reloads;
    // Standing at something that can be used: the free hand comes up a little, like a hand about to reach for it.
    let use = 0; if (this.alive && !this.held) { for (const p of this.spots) { const d = Math.hypot(p[0] - this.feet.x, p[1] - this.feet.z); if (d < 2.4) use = Math.max(use, Math.min(1, (2.4 - d) / 1.0)); } }
    this.nearUse += (use - this.nearUse) * (1 - Math.exp(-8 * dt));
    this.vm.update(dt, { atts: me.atts, shells: Math.min(weapons[me.weapon - 1].mag - me.ammo[0], me.ammo[1]), slot: me.weapon, slung: me.slung, ads: this.ads, speed, grounded: m.grounded, roll: env, rollDir: m.rollDir, reloading: me.reload_t > 0, jammed: me.jammed, magCheck: me.mag_check, stow: I.building || I.view !== null || me.trip_t > 0 || hid || this.atRest(me, dt), crouch: me.crouch, use: this.nearUse, fear: this.fear, limbs: me.limbs, fire: fireLight, light: me.light ? beamOf(me, performance.now() / 1000) : 0, flash });
    this.vm.aim(this.camera, _d); this.vm.camera.visible = I.view === null; // the cameras fill the whole picture: no hands in front of them
  }

  /** Standing still at the desk of St. Jude the gun goes down, off the screens. Aim, fire, reload or a step, and it is up again. */
  private atRest(me: PlayerSnap, dt: number): boolean {
    const I = this.input, busy = I.ads || I.pulling || me.reload_t > 0 || me.jammed || me.mag_check || Math.hypot(me.v[0], me.v[2]) > 0.6;
    this.rested = jude.here && atDesk(me) && !busy ? this.rested + dt : 0; return this.rested > 0.7;
  }
  private rested = 0;

  /** Counts the frames of a reload as combat.rs does, from the one that carried R, so the window on the bar is where the server has it. */
  private reloadFrame(f: InputFrame, weapons: WeaponInit[]) {
    const me = this.me!, w = weapons[me.weapon - 1], rose = f.reload && !this.prevR, pulled = f.fire && !this.prevPull; this.prevR = f.reload; this.prevPull = f.fire;
    if (tap.on) { if (f.tap) tap.tried = true; tap.frame(me.reload_t > 0); if (f.weapon_slot !== me.weapon || !this.alive) tap.stop(); return; }
    const busy = !this.alive || this.held || tuned.sector.pinned || this.pred!.cur.rollT > 0 || me.reviving || me.trip_t > 0 || (me.core !== 0 && !(tuned.alone && me.core === DRUM_ID)) || f.crank || me.mag_check || me.jammed || me.reload_t > 0 || this.drawCd > 0;
    if (!busy && w.mag > 0 && me.ammo[1] > 0 && f.weapon_slot === me.weapon && (rose || (pulled && me.ammo[0] === 0))) tap.start(me.fear, tuned.sector.on && w.slot === 1 ? tuned.sector.reload : undefined);
  }

  /** Immediate muzzle feedback; ammo, hits and jams stay with the server. */
  private tryFire(f: InputFrame, weapons: WeaponInit[], c: CharacterInit) {
    const me = this.me!, w = weapons[me.weapon - 1], S = tuned.sector, rifle = S.on && w.slot === 1; this.fireCd = Math.max(S.on ? -DT : 0, this.fireCd - DT);
    // The server refuses to fire while the magazine is out. Hold back from the key press on, not only from its answer.
    this.checking = f.mag_check && !this.prevCheck && w.slot !== 3 ? 0.35 : Math.max(0, this.checking - DT); this.prevCheck = f.mag_check;
    let pull = f.fire && (w.auto || rifle || !this.prevFire);
    if (rifle && S.burst) { if (f.fire && !this.prevFire && this.burst === 0 && this.fireCd <= 0) this.burst = 3; pull = this.burst > 0; } else this.burst = 0;
    this.prevFire = f.fire; if (S.pinned || (w.mag > 0 && me.ammo[0] === 0)) this.burst = 0;
    if (!pull || S.pinned || this.fireCd > 0 || this.drawCd > 0 || !this.alive || f.weapon_slot !== me.weapon || this.pred!.cur.rollT > 0 || me.reviving || me.trip_t > 0 || (me.core !== 0 && !(tuned.alone && me.core === DRUM_ID)) || me.locker !== 0 || f.crank || (me.vehicle !== 0 && me.seat === 0) || me.reload_t > 0 || me.jammed || me.mag_check || this.checking > 0 || (w.mag > 0 && me.ammo[0] === 0)) return;
    const every = tuned.intervals[w.slot - 1] ?? w.interval;
    this.fireCd = w.slot === 3 ? every / c.melee_speed : Math.min(0, this.fireCd) + every - 1e-3; if (this.burst > 0 && --this.burst === 0) this.fireCd = S.rest;
    this.predicted = Math.min(4, this.predicted + 1); this.vm.fire(w.slot); this.hooks.shot(w.slot);
    if (w.slot === 3) return;
    const kick = (w.slot === 4 ? 0.040 : rifle ? 0.0085 : w.slot === 1 ? 0.034 : 0.009) * (CHARACTERS[SQUAD_ORDER[me.char_id]].perks.recoilKick ?? 1) * (1 - this.ads * 0.35);
    this.input.punchX += kick; this.input.punchY += (Math.random() - 0.5) * kick * 0.8;
  }
}
