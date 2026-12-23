import * as THREE from 'three';
import type { WatchSnap } from '../../../../shared/protocol';
import type { Plan } from './plan';

/** Two live pictures at 6 a second each, never two in one frame. Targets live as long as the app. */
export class Cctv {
  gentle = false;
  constructor(readonly scene: THREE.Scene, readonly renderer: THREE.WebGLRenderer) {}
  build(_plan: Plan, _screens: readonly THREE.Mesh[], _clutter: readonly THREE.Object3D[]): void {}
  clear(): void {}
  cue(_id: number, _b: Uint8Array): void {}
  sync(_s: WatchSnap): void {}
  /** Before the main pass. `eye` = the player's camera, `cams` = 1..16 or 0. */
  render(_dt: number, _eye: THREE.Vector3, _cams: readonly [number, number]): void {}
}
