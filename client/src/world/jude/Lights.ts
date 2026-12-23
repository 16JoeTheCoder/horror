import * as THREE from 'three';
import type { WatchSnap } from '../../../../shared/protocol';
import type { Plan } from './plan';

/** Drives `jude.circuit`, the beacons and the one real lamp. Built once with the app, so no shader is compiled again for it. */
export class Lights {
  gentle = false;
  constructor(readonly scene: THREE.Scene) {}
  build(_plan: Plan): void {}
  clear(): void {}
  cue(_id: number, _b: Uint8Array): void {}
  sync(_s: WatchSnap): void {}
  update(_dt: number, _camera: THREE.Vector3, _blackout: boolean): void {}
}
