// First-person play: fixed-tick input, prediction, camera feel, ADS and the viewmodel.
import * as THREE from 'three';
import { CHARACTERS, SQUAD_ORDER } from '../../../shared/characters';
import type { CharacterInit, InputFrame, PlayerSnap, WeaponInit } from '../../../shared/protocol';
import { EYE_CROUCH, EYE_DOWNED, EYE_STAND, KCC_OFFSET, ROLL_DURATION, STAND_HEIGHT } from '../../../shared/protocol';
import type { CharacterAssets } from '../entities/Characters';
import type { Physics } from '../physics/World';
import { Input } from './Input';
import { DT, Predictor, type MoveCtx } from './Prediction';
import { Viewmodel } from './Viewmodel';

const HIP_FOV = 75, ADS_FOV = 52, ROLL_DIP = 0.52, ROLL_BANK = 15 * Math.PI / 180;
export interface FpsHooks { send(f: InputFrame): void; shot(slot: number): void; step(): void; roll(): void }

export class FpsController {
  readonly vm: Viewmodel;
  pred: Predictor | null = null;
  readonly feet = new THREE.Vector3();
  ads = 0; me: PlayerSnap | null = null;
  private acc = 0; private eye = EYE_STAND; private stride = 0; private fireCd = 0; private prevFire = false; private predicted = 0;
  private lastYaw = 0; private lastPitch = 0; private bank = 0; private land = 0; private wasGrounded = true; private wasRolling = false; private t = 0;

  constructor(readonly camera: THREE.PerspectiveCamera, assets: CharacterAssets, readonly input: Input, private hooks: FpsHooks) { this.vm = new Viewmodel(assets); }

  begin(phys: Physics, me: PlayerSnap) {
    this.pred = new Predictor(phys, me); this.me = me; this.input.yaw = me.yaw; this.input.pitch = 0; this.input.weapon = me.weapon; this.input.enabled = true;
    this.vm.setCharacter(me.char_id); this.eye = EYE_STAND; this.acc = 0; this.ads = 0; this.lastYaw = me.yaw; this.lastPitch = 0;
  }
  end() { this.pred = null; this.input.enabled = false; this.input.release(); }

  private ctx(c: CharacterInit): MoveCtx { const m = this.me!; return { downed: m.downed, dead: m.dead, reviving: m.reviving, rollDistance: c.roll_distance, rollCooldown: c.roll_cooldown }; }
  snapshot(me: PlayerSnap, chars: CharacterInit[]) {
    if (this.me?.dead && !me.dead) this.input.yaw = me.yaw;
    this.me = me; this.pred?.reconcile(me, this.ctx(chars[me.char_id]));
  }
  /** True when this shot's flash and sound already played locally. */
  consumePredicted() { if (this.predicted > 0) { this.predicted--; return true; } return false; }
  get alive() { return !!this.me && !this.me.downed && !this.me.dead; }
  get rollCd() { return this.pred?.cur.rollCd ?? 0; }

  update(dt: number, chars: CharacterInit[], weapons: WeaponInit[], fireLight: number, flash: number) {
    const p = this.pred, me = this.me; if (!p || !me) return;
    const c = chars[me.char_id], ctx = this.ctx(c), I = this.input; this.t += dt;
    this.acc = Math.min(this.acc + dt, DT * 5);
    while (this.acc >= DT) {
      this.acc -= DT; const f = I.sample(); this.hooks.send(f); p.push(f, ctx); this.tryFire(f, weapons, c);
      if (p.cur.rollT > 0 && !this.wasRolling) this.hooks.roll(); this.wasRolling = p.cur.rollT > 0;
    }
    const m = p.cur; p.view(this.acc / DT, dt, this.feet); this.feet.y -= KCC_OFFSET;

    // Eye height, then the roll: a dip and a gentle bank instead of a 360 degree flip.
    const speed = Math.hypot(m.vx, m.vz), low = m.height < STAND_HEIGHT - 0.01, rolling = m.rollT > 0;
    const rollLeft = Math.max(0, m.rollT + (rolling ? DT - this.acc : 0)), env = rolling ? Math.sin(Math.PI * Math.min(1, Math.max(0, 1 - rollLeft / ROLL_DURATION))) ** 0.8 : 0;
    const base = !this.alive ? EYE_DOWNED : low && !rolling ? EYE_CROUCH : EYE_STAND;
    this.eye += (base - this.eye) * (1 - Math.exp(-13 * dt));
    if (m.grounded && !this.wasGrounded) this.land = 1; this.wasGrounded = m.grounded; this.land *= Math.exp(-9 * dt);
    this.bank += ((rolling ? -m.rollDir * ROLL_BANK * env : this.alive ? 0 : 0.16) - this.bank) * (1 - Math.exp(-22 * dt));

    const aim = this.alive && I.ads && !rolling && me.weapon !== 3 && me.reload_t <= 0 && !me.jammed ? 1 : 0;
    this.ads += (aim - this.ads) * (1 - Math.exp(-15 * dt)); if (Math.abs(aim - this.ads) < 0.002) this.ads = aim;
    I.punchX *= Math.exp(-7 * dt); I.punchY *= Math.exp(-7 * dt);

    this.stride += m.grounded && !rolling && this.alive ? speed * dt : 0; if (this.stride > (low ? 1.5 : 2.1)) { this.stride = 0; this.hooks.step(); }
    const bob = m.grounded && this.alive ? Math.sin(this.stride / 2.1 * Math.PI) * 0.028 * Math.min(1, speed / 5) * (1 - this.ads * 0.8) : 0;
    this.camera.position.set(this.feet.x, this.feet.y + this.eye - env * ROLL_DIP + bob - this.land * 0.07, this.feet.z);
    this.camera.rotation.set(I.pitch + I.punchX, I.yaw + I.punchY + Math.PI, this.bank, 'YXZ');
    const fov = HIP_FOV + (ADS_FOV - HIP_FOV) * this.ads; if (Math.abs(this.camera.fov - fov) > 0.01) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    this.camera.updateMatrixWorld(true);

    this.vm.look((I.yaw - this.lastYaw) * 0.12, (this.lastPitch - I.pitch) * 0.12); this.lastYaw = I.yaw; this.lastPitch = I.pitch;
    this.vm.update(dt, { slot: me.weapon, ads: this.ads, speed, grounded: m.grounded, roll: env, rollDir: m.rollDir, reloading: me.reload_t > 0, jammed: me.jammed, limbs: me.limbs, fire: fireLight, light: me.light, flash });
  }

  /** Immediate muzzle feedback; ammo, hits and jams stay with the server. */
  private tryFire(f: InputFrame, weapons: WeaponInit[], c: CharacterInit) {
    const me = this.me!, w = weapons[me.weapon - 1]; this.fireCd = Math.max(0, this.fireCd - DT);
    const pull = f.fire && (w.auto || !this.prevFire); this.prevFire = f.fire;
    if (!pull || this.fireCd > 0 || !this.alive || f.weapon_slot !== me.weapon || this.pred!.cur.rollT > 0 || me.reviving || me.reload_t > 0 || me.jammed || (w.mag > 0 && me.ammo[0] === 0)) return;
    this.fireCd = w.slot === 3 ? w.interval / c.melee_speed : w.interval - 1e-3;
    this.predicted = Math.min(4, this.predicted + 1); this.vm.fire(w.slot); this.hooks.shot(w.slot);
    if (w.slot === 3) return;
    const kick = (w.slot === 1 ? 0.013 : 0.009) * (CHARACTERS[SQUAD_ORDER[me.char_id]].perks.recoilKick ?? 1) * (1 - this.ads * 0.35);
    this.input.punchX += kick; this.input.punchY += (Math.random() - 0.5) * kick * 0.8;
  }
}
