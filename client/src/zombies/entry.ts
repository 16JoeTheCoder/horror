// The one door into Sector-9 (CS17). App.ts knows these three and nothing behind them. Everything else is the business of this folder.
import * as THREE from 'three';
import { REDLINE } from '../../../shared/redline';
import type { GameEvent, RedlineSnap, SoldierSnap, ZombieSnap, ZombieState, ZombieVariant } from '../../../shared/protocol';
import type { Feature, Stage } from '../horror/events/types';
import { Gore } from '../gore/gore';
import { RedlineHud } from '../ui/redline_hud';
import { RedlineMap } from '../ui/redline_map';
import { Guns } from '../weapons/redline_guns';
import { Dressing } from '../world/redline/dressing';
import { BiteScare } from './bite_scare';
import { FLAG } from './bodies';
import { Kit, VARIANTS } from './context';
import { Horde } from './horde';
import { Sounds } from './sounds';

export type RedlineAction = 'spawn_variants' | 'trigger_bite' | 'trigger_gore_demo' | 'set_infected' | 'mount_mg' | 'trigger_overrun';
declare global { interface Window { /** Returns the sound of the bite, to be measured. */ __qaRedline?: (action: RedlineAction, arg?: number) => AudioBuffer | null } }

/** How far one sees: the haze lets about a twentieth through at 22 m. */
const MURK = 0.079;
const _v = new THREE.Vector3(), _f = new THREE.Vector3();

class Sector {
  readonly kit: Kit; readonly horde: Horde; readonly gore: Gore; readonly guns: Guns; readonly hud: RedlineHud; readonly map: RedlineMap; readonly sounds: Sounds; readonly scare: BiteScare; dressing: Dressing | null = null;
  private warm = 2; private groanIn = 2; private rumbleIn = 0; private fog = -1; private vm = true; private shook = new THREE.Vector3(); private me: SoldierSnap | null = null;
  qaInfected = 0; qaRed: RedlineSnap | null = null;
  constructor(private stage: Stage) {
    this.kit = new Kit(stage); this.sounds = new Sounds(stage.sfx); this.horde = new Horde(this.kit); this.gore = new Gore(this.kit, this.horde); this.guns = new Guns(this.kit, this.gore.splat, this.sounds);
    this.scare = new BiteScare(this.kit); this.hud = new RedlineHud(stage.ui); this.map = new RedlineMap(stage.ui);
    const w = stage.world; if (w?.map_id === 'redline_sector9') { this.guns.build(w); this.map.build(w); this.dressing = new Dressing(this.kit, w, this.gore.corpses, this.gore.splat); }
  }
  get red(): RedlineSnap | null { return this.qaRed ?? this.stage.snap?.match.redline ?? null; }
  private zone(): number { const c = this.stage.camera.position; return REDLINE.zones.findIndex(z => Math.hypot(c.x - z.p[0], c.z - z.p[1]) <= REDLINE.radius); }

  event(e: GameEvent) {
    const id = this.stage.id; this.guns.event(e);
    if (e.kind === 'gore') this.gore.hit(e);
    else if (e.kind === 'bite') {
      const z = this.horde.all.get(e.id);
      if (e.what === 'grab') { if (z) this.horde.oneShot(z, 5); if (e.target === id) { const who = this.stage.snap?.players.find(p => p.id === z?.snap.of); this.scare.play(z?.look ?? (e.variant === 'turned_teammate' ? 4 + (who?.char_id ?? 0) : Math.max(0, VARIANTS.indexOf(e.variant)))); this.sounds.biteStart(); this.map.set(false); } }
      else if (e.target === id && e.what === 'shove') this.scare.release();
      else if (e.what === 'tear') { const at = this.stage.where(e.target); if (at) this.gore.splat.puff(_v.copy(at).setY(at.y + 1.4), _f.set(0, 0.5, 0), 8, 1.5, 0.1); }
    } else if (e.kind === 'claymore') {
      _v.fromArray(e.p); _v.y += 0.2; _f.set(Math.sin(e.yaw), 0.3, Math.cos(e.yaw)); this.gore.splat.puff(_v, _f.multiplyScalar(6), 24, 4, 0.5, 0x3a352c, 1.3, 1); this.gore.splat.puff(_v, _f, 8, 3, 0.25, 0xffa040, 0.18, 0);
      this.guns.light.position.copy(_v).setY(_v.y + 0.6); this.guns.light.intensity = this.stage.gentle ? 20 : 70; this.sounds.blast(Math.max(0.1, 1 - this.stage.camera.position.distanceTo(_v) / 80));
    } else if (e.kind === 'turned') { if (e.target === id) { this.scare.clear(); this.map.set(false); } }
    else if (e.kind === 'redline') { if (e.what === 'enraged') this.sounds.screech(); else if (e.what === 'rotation') this.hud.flash('SYRINGES REFILLED'); else if (e.what === 'tremor') this.rumbleIn = 0; else if (e.what === 'overrun' && e.zone === this.zone()) this.sounds.rumble(1); }
    else if (e.kind === 'cured' && e.target === id) this.hud.flash('INFECTION CLEARED');
  }
  update(dt: number) {
    const st = this.stage, s = st.snap, now = performance.now() / 1000, red = this.red, cam = st.camera.position, zone = this.zone();
    this.kit.time.value = (this.kit.time.value + dt) % 3600;
    this.me = red?.squad.find(q => q.id === st.id) ?? null;
    this.horde.update(dt, now, !!red?.enraged); this.gore.update(dt); this.dressing?.update(dt, red, st.gentle, this.gore.corpses); this.guns.update(dt, red); this.scare.gentle = st.gentle; this.scare.update(dt);
    const me = this.qaInfected > 0 ? { ...(this.me ?? BLANK), infected: this.qaInfected } : this.me;
    this.hud.update(dt, { elapsed: s?.match.elapsed ?? 0, red, me, zone: this.qaRed ? 0 : zone, gentle: st.gentle, dead: !!st.me?.dead && this.qaInfected === 0 });
    if (this.map.open && (st.desk.open || !s)) this.map.set(false);
    if (this.map.open && s) this.map.update({ players: s.players, me: st.id, x: st.fps.feet.x, z: st.fps.feet.z, yaw: st.input.yaw, red });
    const shaking = zone >= 0 && !!red?.zones[zone]?.tremor; if (shaking && !this.qaRed && (this.rumbleIn -= dt) <= 0) { this.rumbleIn = 2.1; this.sounds.rumble(red!.zones[zone].overrun ? 1 : 0.65); }
    if ((this.groanIn -= dt) <= 0) {
      this.groanIn = 0.35 + Math.random() * 0.9; let best: THREE.Vector3 | null = null, d = 18, run = false, n = 0;
      for (const z of this.horde.all.values()) { const k = z.p.distanceTo(cam); if (k < 18 && !z.still && Math.random() < 1 / ++n) { best = z.p; d = k; run = z.speed > 2.5; } }
      if (best) { _v.copy(best).applyMatrix4(st.camera.matrixWorldInverse); this.sounds.groan(THREE.MathUtils.clamp(_v.x / (Math.abs(_v.x) + Math.abs(_v.z) + 0.5), -1, 1), 1 - d / 20, run); }
    }
  }
  key(code: string): boolean {
    const st = this.stage; if (st.mode !== 'playing' || st.world?.map_id !== 'redline_sector9') return false;
    if (code === 'KeyM') { if (st.desk.open) return false; this.map.set(!this.map.open); return true; }
    if (code !== 'KeyB' && code !== 'KeyL') return false;
    const me = this.me; if (!me || st.me?.dead) return true;
    const burst = code === 'KeyB' ? !me.burst : me.burst, laser = code === 'KeyL' ? !me.laser : me.laser; me.burst = burst; me.laser = laser;
    st.send({ type: 'RedlineRifle', burst, laser }); this.hud.flash(code === 'KeyB' ? burst ? 'BURST FIRE' : 'FULL AUTO' : laser ? 'LASER ON' : 'LASER OFF'); return true;
  }
  bend(camera: THREE.PerspectiveCamera) {
    this.scare.bend(camera);
    const fog = this.stage.scene.fog as THREE.FogExp2 | null; if (fog && this.stage.world?.map_id === 'redline_sector9') { this.fog = fog.density; fog.density = MURK; }
    // The ground moves under whoever stays.
    const zone = this.qaRed ? -1 : this.zone(), z = zone >= 0 ? this.red?.zones[zone] : undefined;
    if (z?.tremor) { const k = (z.overrun ? 0.016 : 0.008) * (this.stage.gentle ? 0.25 : 1), t = this.kit.time.value; this.shook.set(Math.sin(t * 47) * k, Math.sin(t * 61 + 1) * k, Math.sin(t * 39 + 2) * k); camera.position.add(this.shook); camera.updateMatrixWorld(true); } else this.shook.set(0, 0, 0);
    const gun = this.stage.fps.vm.scene; this.vm = gun.visible; if (this.guns.mounted) gun.visible = false;
  }
  unbend(camera: THREE.PerspectiveCamera) {
    this.scare.unbend(camera); const fog = this.stage.scene.fog as THREE.FogExp2 | null; if (fog && this.fog >= 0) { fog.density = this.fog; this.fog = -1; }
    if (this.shook.lengthSq() > 0) { camera.position.sub(this.shook); camera.updateMatrixWorld(true); this.shook.set(0, 0, 0); }
    this.stage.fps.vm.scene.visible = this.vm;
  }
  over(renderer: THREE.WebGLRenderer) {
    // Every program of this mode before the first of its things shows: what is hidden is compiled too.
    if (this.warm > 0 && --this.warm === 0) { renderer.compile(this.kit.root, this.stage.camera, this.stage.scene); renderer.initTexture(this.kit.animTex); renderer.initTexture(this.kit.skin); }
    this.scare.draw(renderer, this.stage.camera);
  }
  clearQa() { this.qaInfected = 0; this.qaRed = null; this.guns.qa = null; this.scare.clear(); this.horde.clear(); this.gore.clear(); }
  dispose() { this.map.dispose(); this.hud.dispose(); this.scare.dispose(); this.guns.dispose(); this.dressing?.dispose(); this.gore.dispose(); this.horde.dispose(); this.sounds.dispose(); this.kit.dispose(); }

  // ---------- for checks ----------
  /** Where the lens stands and looks, flat on the floor. */
  private ahead(d: number, side: number): [number, number, number, number] {
    const cam = this.stage.camera; cam.getWorldDirection(_f); _f.y = 0; _f.normalize(); const x = cam.position.x + _f.x * d - _f.z * side, z = cam.position.z + _f.z * d + _f.x * side;
    return [x, this.kit.ground(x, z, cam.position.y - 1.6), z, Math.atan2(-_f.x, -_f.z)];
  }
  private pose(id: number, variant: ZombieVariant, state: ZombieState, d: number, side: number, legs: boolean, phase: number, turn = 0) {
    const [x, y, z, yaw] = this.ahead(d, side), snap: ZombieSnap = { id, variant, state, p: [x, y, z], yaw: yaw + turn, legs, of: variant === 'turned_teammate' ? this.stage.id : 0 };
    const zed = this.horde.add(snap); if (zed) { zed.size = 1; zed.phase = phase; zed.speed = state === 'enraged_sprint' ? 5.4 : state === 'sound_converging' ? 4.3 : 0; if (state === 'lunge_bite') { this.horde.oneShot(zed, 5); zed.shotT = 0.4; } } return zed;
  }
  qa(action: RedlineAction, arg?: number) {
    this.clearQa();
    if (action === 'spawn_variants') {
      this.pose(-1, 'trench_corpse', 'prowling', 0.75, -0.12, true, 0.05); this.pose(-2, 'cave_spelunker', 'prowling', 1.3, 0.62, true, 0.3); this.pose(-3, 'barbed_strangler', 'prowling', 1.4, -0.8, true, 0.55);
      this.pose(-4, 'gas_mask_soldier', 'prowling', 2.0, 0.15, true, 0.7); this.pose(-5, 'turned_teammate', 'prowling', 2.0, 1.25, true, 0.2);
    } else if (action === 'trigger_bite') this.scare.play(0, arg ?? 280);
    else if (action === 'trigger_gore_demo') {
      const G = this.gore, one = this.pose(-1, 'trench_corpse', 'prowling', 2.4, -0.7, true, 0.3), two = this.pose(-2, 'cave_spelunker', 'legless_crawl', 2.0, 0.6, false, 0.2);
      if (one) one.flags |= FLAG.headless; if (two) two.flags |= FLAG.legL;
      for (let i = 0; i < 7; i++) { const [x, y, z] = this.ahead(2.6 + (i % 3) * 0.9, (i - 3) * 0.55); G.corpses.lay(i % 4, x, z, y, i * 2.1, i % 3 === 0 ? FLAG.headless : 0, 100 + i); }
      for (let i = 0; i < 24; i++) { const [x, y, z] = this.ahead(1.2 + (i % 6) * 0.6, ((i * 7) % 11 - 5) * 0.3); G.splat.decal(x, z, 0.5 + (i % 4) * 0.3, y); }
      for (let i = 0; i < 6; i++) { const [x, y, z, yaw] = this.ahead(2.0 + i * 0.35, 0.6); G.splat.decal(x, z, 1.1, y, yaw); }
      const [x, y, z] = this.ahead(2.4, -0.7); G.splat.puff(_v.set(x, y + 1.6, z), _f.set(0, 1, 0), 16, 1.6, 0.14, 0x4a0305, 1e7, 0);
    } else if (action === 'set_infected') this.qaInfected = arg ?? 42;
    else if (action === 'mount_mg') this.guns.qa = THREE.MathUtils.clamp(arg ?? 70, 0, 100);
    else if (action === 'trigger_overrun') {
      const zone = THREE.MathUtils.clamp(Math.floor(arg ?? 0), 0, 4), real = this.stage.snap?.match.redline;
      this.qaRed = {
        heat: 88, hottest: real?.hottest ?? [0, 0, 0], enraged: true, mgs: real?.mgs ?? [], squad: real?.squad ?? [], kills: 0, rotated: 0, cured: 0, turned: 0,
        zones: Array.from({ length: 5 }, (_, i) => ({ pressure: i === zone || i === 0 ? 97 : 20, tremor: i === zone || i === 0, overrun: i === zone || i === 0 })), gear: real?.gear ?? Array.from({ length: 5 }, () => ({ flood: 0, flood_cd: 0, armed: false, clay_cd: 0, med_cd: 0 })),
      };
      this.pose(-1, 'trench_corpse', 'enraged_sprint', 3.0, -0.7, true, 0.1); this.pose(-2, 'gas_mask_soldier', 'enraged_sprint', 4.2, 0.8, true, 0.6); this.pose(-3, 'cave_spelunker', 'enraged_sprint', 5.5, 0, true, 0.35);
    }
    // One step, so that everything stands before the next picture.
    this.update(1 / 60);
  }
}
const BLANK: SoldierSnap = { id: 0, infected: 0, biter: 0, shove: 0, syringe: true, ammo_cd: 0, hold: 0, burst: false, laser: true };

let stage: Stage | null = null, sector: Sector | null = null;

/** Once, when the game starts. The hooks of `Feature` other than `update` and `clear` are called as in `horror/events/types.ts`. */
export function initRedlineClient(s: Stage): Omit<Feature, 'update' | 'clear'> {
  stage = s; window.__qaRedline = (action, arg) => { (sector ??= new Sector(s)).qa(action, arg); return sector.sounds.bite; };
  return {
    build(w) { disposeRedlineClient(); if (w.map_id === 'redline_sector9') sector = new Sector(s); },
    snapshot(snap) { if (!sector) return; sector.horde.push(snap, performance.now() / 1000); sector.dressing?.snapshot(snap); },
    event(e) { sector?.event(e); }, key: code => sector?.key(code) ?? false,
    bend(c) { sector?.bend(c); }, unbend(c) { sector?.unbend(c); }, over(r) { sector?.over(r); },
  };
}
/** Every frame of a match, whatever the mode. */
export function updateRedlineClient(dt: number): void {
  // A match on the same map may come without a new WorldInit after `clear`.
  if (!sector && stage?.world?.map_id === 'redline_sector9') sector = new Sector(stage);
  sector?.update(dt);
}
/** The match is over or another world comes: nothing left in the scene, on the screen or in the air. */
export function disposeRedlineClient(): void { sector?.dispose(); sector = null; }
