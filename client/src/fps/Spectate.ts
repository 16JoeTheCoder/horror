// What a dead player sees: their own body camera where it fell, or a living teammate's.
import * as THREE from 'three';
import { EYE_CROUCH, EYE_DOWNED, EYE_STAND } from '../../../shared/protocol';
import { G_MOVE, type Physics } from '../physics/World';
import { heightAt } from '../world/terrain';

/** A living teammate as drawn this frame: feet, view angles, stance. */
export interface SpectateMate { id: number; x: number; y: number; z: number; yaw: number; pitch: number; crouch: boolean; downed: boolean }

/** Points on the body that must not fill the picture, and the turns tried to see past them. */
const BODY = ['hips', 'spine_02', 'upperArm_l', 'upperArm_r', 'forearm_l', 'forearm_r', 'hand_l', 'hand_r', 'thigh_l', 'thigh_r', 'shin_l', 'shin_r', 'foot_l', 'foot_r'];
const TURNS = [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2.1, -2.1, 2.8], AHEAD = 0.2;
/** Rays across the picture: turn from its centre and weight. A view needs OPEN metres ahead, else the camera is propped up higher. */
const FAN = [[0, 0.36], [0.3, 0.2], [-0.3, 0.2], [0.62, 0.12], [-0.62, 0.12]] as const, OPEN = 2.6, LIFTS = [0, 0.45, 0.95, 1.5], PICK_SEC = 0.15;
const UP = new THREE.Vector3(0, 1, 0), CLEAR = 0.16, FOV = 82;
const _f = new THREE.Vector3(), _u = new THREE.Vector3(), _r = new THREE.Vector3(), _p = new THREE.Vector3(), _o = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion();

export class Spectate {
  /** Whose camera is on screen: 0 = your own body, otherwise a player id. */
  watching = 0;
  private turn = 0; private lift = 0; private pickT = 0; private bones: THREE.Object3D[] = []; private bonesOf: THREE.Object3D | null = null; private readonly spots = BODY.map(() => new THREE.Vector3());
  private fresh = true; private eye = EYE_STAND;
  private readonly at = new THREE.Vector3(); private readonly rot = new THREE.Quaternion();

  /** Click: own body, then each living teammate, then back to the body. */
  next(mates: readonly SpectateMate[]) {
    const i = mates.findIndex(m => m.id === this.watching), n = mates[i + 1]; this.watching = n ? n.id : 0; this.fresh = true;
  }
  /** Right click: the same way round, backwards. */
  back(mates: readonly SpectateMate[]) {
    const i = mates.findIndex(m => m.id === this.watching), n = i < 0 ? mates[mates.length - 1] : mates[i - 1]; this.watching = n ? n.id : 0; this.fresh = true;
  }
  /** Call when the player respawns or the match ends. */
  reset() { this.watching = 0; this.fresh = true; }

  /**
   * Places the camera and returns the player id being watched, or 0 for the body.
   * corpse = root of your own ragdoll (needs a 'head' bone), or null if it is gone.
   * With neither a corpse nor a mate the camera stays where it was.
   */
  update(dt: number, camera: THREE.PerspectiveCamera, phys: Physics, corpse: THREE.Object3D | null, mates: readonly SpectateMate[]): number {
    let mate: SpectateMate | undefined; for (const m of mates) if (m.id === this.watching) mate = m;
    if (!mate && this.watching) { this.watching = 0; this.fresh = true; }
    if (mate) this.head(dt, mate); else { const head = corpse?.getObjectByName('head'); if (head) this.body(dt, phys, corpse!, head); else { if (this.fresh) { this.at.copy(camera.position); this.rot.copy(camera.quaternion); } _o.copy(this.at); } }
    this.clear(phys, mate ? _o.set(mate.x, this.at.y, mate.z) : null, this.at);
    camera.position.copy(this.at); camera.quaternion.copy(this.rot);
    if (Math.abs(camera.fov - FOV) > 0.01) { camera.fov = FOV; camera.updateProjectionMatrix(); }
    camera.updateMatrixWorld(true); this.fresh = false; return this.watching;
  }

  /** Lies where the head lies and looks where the face points, but never straight into the dirt. */
  private body(dt: number, phys: Physics, corpse: THREE.Object3D, head: THREE.Object3D) {
    head.updateWorldMatrix(true, false); head.matrixWorld.decompose(_p, _q, _r);
    _f.set(0, 0, 1).applyQuaternion(_q); _u.set(0, 1, 0).applyQuaternion(_q); _p.addScaledVector(_u, 0.11); _o.copy(_p);
    if (Math.hypot(_f.x, _f.z) < 0.25) { // face up or face down: look along the body instead, past the feet
      const hips = corpse.getObjectByName('hips'); if (hips) { hips.getWorldPosition(_r); _f.x += _r.x - _p.x; _f.z += _r.z - _p.z; } if (Math.hypot(_f.x, _f.z) < 0.05) _f.x = 1;
    }
    const flat = Math.hypot(_f.x, _f.z), pitch = THREE.MathUtils.clamp(_f.y / flat, 0.02, 0.45); _f.y = 0; _f.normalize();
    if (this.bonesOf !== corpse || this.fresh || (this.pickT -= dt) <= 0) { this.pickT = PICK_SEC; this.pick(phys, corpse); }
    _f.applyAxisAngle(UP, TURNS[this.turn]); _f.y = this.lift ? Math.min(pitch, 0.1) - this.lift * 0.22 : pitch; _f.normalize(); _p.y += this.lift;
    if (_u.y < 0.12) _u.y = 0.12; _u.addScaledVector(_f, -_u.dot(_f)); if (_u.lengthSq() < 0.01) _u.copy(UP); _u.normalize();
    _p.addScaledVector(_f, AHEAD).y += 0.04;
    _r.crossVectors(_u, _f).negate(); _m.makeBasis(_r, _u, _f.negate()); _q.setFromRotationMatrix(_m);
    const k = this.fresh ? 1 : 1 - Math.exp(-14 * dt); this.at.lerp(_p, k); this.rot.slerp(_q, k);
  }

  /**
   * Smallest turn from the face direction (_f, flat) whose view is not blocked by the player's own limbs or a wall.
   * A corpse wedged against a rock has no such turn at ground level, so the camera then rises, as if propped on it.
   */
  private pick(phys: Physics, corpse: THREE.Object3D) {
    if (this.bonesOf !== corpse) { this.bonesOf = corpse; this.turn = this.lift = 0; this.bones = BODY.map(n => corpse.getObjectByName(n)).filter(b => !!b) as THREE.Object3D[]; }
    this.bones.forEach((b, i) => { const e = b.matrixWorld.elements; this.spots[i].set(e[12], e[13], e[14]); });
    const y = _p.y, head = Math.max(0, phys.ray(_p, UP, 2) - CLEAR); let best = this.turn, lift = 0, low = Infinity;
    for (const up of LIFTS) {
      if (up > head) break; _p.y = y + up; let open = 0;
      for (let i = 0; i < TURNS.length; i++) {
        const c = Math.cos(TURNS[i]), s = Math.sin(TURNS[i]), fx = _f.x * c + _f.z * s, fz = _f.z * c - _f.x * s, x = _p.x + fx * AHEAD, z = _p.z + fz * AHEAD; let cost = Math.abs(TURNS[i]) * 0.3 + up * 0.8 - (i === this.turn && up === this.lift ? 0.35 : 0);
        for (let k = 0; k < this.bones.length; k++) { const b = this.spots[k], dx = b.x - x, dy = b.y - _p.y, dz = b.z - z, d = Math.hypot(dx, dy, dz) || 1e-3, facing = (dx * fx + dz * fz) / d; if (d < 0.24) cost += 2; if (facing > 0.45 && d < 1) cost += (1 - d) * facing * 2; }
        let clear = 0; for (const [a, w] of FAN) { const ca = Math.cos(a), sa = Math.sin(a), d = phys.ray(_p, _r.set(fx * ca + fz * sa, up ? 0 : 0.1, fz * ca - fx * sa).normalize(), OPEN); clear += w * d / OPEN; if (a === 0 && d < 1.2) cost += 1.5; }
        cost += (1 - clear) * 4; if (cost < low) { low = cost; best = i; lift = up; open = clear; }
      }
      if (open > 0.72) break; // good enough from here: no reason to leave the ground
    }
    _p.y = y; this.turn = best; this.lift = lift;
  }

  /** The bodycam sits on the chest, just ahead of it, so the teammate's own hands and weapon stay in frame. */
  private head(dt: number, m: SpectateMate) {
    const eye = m.downed ? EYE_DOWNED : m.crouch ? EYE_CROUCH : EYE_STAND; this.eye = this.fresh ? eye : this.eye + (eye - this.eye) * (1 - Math.exp(-12 * dt));
    _p.set(m.x + Math.sin(m.yaw) * 0.24, m.y + this.eye - 0.02, m.z + Math.cos(m.yaw) * 0.24);
    const cp = Math.cos(m.pitch); _f.set(Math.sin(m.yaw) * cp, Math.sin(m.pitch), Math.cos(m.yaw) * cp); _r.crossVectors(_f, UP).normalize(); _u.crossVectors(_r, _f);
    _m.makeBasis(_r, _u, _f.negate()); _q.setFromRotationMatrix(_m); this.at.copy(_p); this.rot.slerp(_q, this.fresh ? 1 : 1 - Math.exp(-18 * dt));
  }

  /** Pulls the camera back towards a point known to be free, then keeps it above the ground. */
  private clear(phys: Physics, from: THREE.Vector3 | null, p: THREE.Vector3) {
    const a = from ?? _o; _r.copy(p).sub(a); const d = _r.length();
    if (d > 1e-3 && d < 2) { _r.divideScalar(d); const hit = phys.ray(a, _r, d + CLEAR); if (hit < d + CLEAR) p.copy(a).addScaledVector(_r, Math.max(0, hit - CLEAR)); }
    for (let i = 0; i < 3; i++) { // then away from whatever is still too close
      const n = phys.world.projectPoint(p, false, undefined, G_MOVE); if (!n) break; _r.set(p.x - n.point.x, p.y - n.point.y, p.z - n.point.z); const gap = _r.length(); if (!n.isInside && gap >= CLEAR - 1e-3) break;
      if (gap < 1e-4) _r.copy(UP); else _r.divideScalar(n.isInside ? -gap : gap); p.set(n.point.x, n.point.y, n.point.z).addScaledVector(_r, CLEAR);
    }
    const g = Math.max(heightAt(phys.shape, p.x, p.z), heightAt(phys.shape, p.x + 0.1, p.z), heightAt(phys.shape, p.x - 0.1, p.z), heightAt(phys.shape, p.x, p.z + 0.1), heightAt(phys.shape, p.x, p.z - 0.1)) + CLEAR; if (p.y < g) p.y = g;
  }
}
