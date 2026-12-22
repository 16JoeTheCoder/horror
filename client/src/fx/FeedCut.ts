// The Wrong Camera: for a moment the picture on the player's own recorder is somebody else's. It only moves the
// camera and drives one number for BodycamPass, so nothing is compiled, allocated or added to the scene when it fires.
import * as THREE from 'three';
import { FEED_CUT_SEC } from '../../../shared/protocol';

/** Seconds: full noise as the picture changes, settling, noise again before it changes back, and the tail on the own camera. */
const HIT = 0.10, SETTLE = 0.22, WARN = 0.16, TAIL = 0.14;
/** Interference left on the foreign picture while it is up. */
const FLOOR = 0.24, FOV = 64, AHEAD = 0.22;
/** Rise per metre the recorder may look down or up. Hosts throw their heads back; the picture should show the camp, not the sky. */
const DOWN = -0.5, RISE = 0.06;
const UP = new THREE.Vector3(0, 1, 0), _at = new THREE.Vector3(), _dir = new THREE.Vector3();

export class FeedCut {
  /** The settings switch. Off: start() does nothing and a running cut ends. */
  enabled = true;
  /** Monster id of the running cut, 0 = none. */
  source = 0;
  private t = 0; private len = 0; private began = 0; private level = 0; private tail = 0;

  /** True while the picture belongs to the monster. */
  get active() { return this.source !== 0; }
  /** 0..1 for BodycamPass `cut`. Stays above 0 for a moment after the own picture is back. */
  get amount() { return this.level; }

  /** seconds is clamped to FEED_CUT_SEC, tail included. A cut that is already running is not extended. */
  start(source: number, seconds: number) {
    if (!this.enabled || !source || this.active) return;
    const len = Math.min(FEED_CUT_SEC, Number.isFinite(seconds) ? seconds : 0); if (len < HIT + WARN + TAIL) return;
    this.source = source; this.len = len - TAIL; this.t = 0; this.level = 1; this.tail = 0; this.began = performance.now();
  }
  /** Back to the own picture now, through the same burst of noise. */
  stop() { if (!this.active) return; this.source = 0; this.tail = TAIL; this.level = 1; }

  /**
   * Call every frame after the player's camera is final and before anything is projected with it.
   * eye = MonsterView.eye() of `source`, or null when that monster is gone, which ends the cut.
   * True = the camera now looks out of the monster: draw no viewmodel, and do draw the player's own body.
   */
  apply(camera: THREE.PerspectiveCamera, eye: { pos: THREE.Vector3; dir: THREE.Vector3 } | null, dt: number): boolean {
    if (!this.active) { if (this.tail > 0) { this.tail -= dt; this.level = this.tail > 0 ? this.tail / TAIL : 0; } return false; }
    this.t += dt;
    // Frame time is capped by the game loop, so a stall could stretch the cut: the wall clock has the last word.
    const t = Math.max(this.t, (performance.now() - this.began) / 1000);
    if (!this.enabled || !eye || t >= this.len) { this.stop(); return false; }
    const left = this.len - t;
    this.level = t < HIT ? 1 : Math.max(FLOOR, 1 - (t - HIT) / SETTLE, left < WARN ? 1 - left / WARN * 0.7 : 0);
    const flat = Math.hypot(eye.dir.x, eye.dir.z) || 1e-3; _dir.set(eye.dir.x, THREE.MathUtils.clamp(eye.dir.y, DOWN * flat, RISE * flat), eye.dir.z).normalize();
    camera.position.copy(eye.pos).addScaledVector(_dir, AHEAD); camera.up.copy(UP); camera.lookAt(_at.copy(camera.position).add(_dir));
    if (camera.fov !== FOV) { camera.fov = FOV; camera.updateProjectionMatrix(); }
    camera.updateMatrixWorld(true); return true;
  }
}
