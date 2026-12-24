// Glowing boxes around where to go. Stub of phase 0: lane 3 replaces it, the public names stay.
import type * as THREE from 'three';
import type { BeaconSnap } from '../../../shared/protocol';

export class Beacons {
  gentle = false;
  constructor(_scene: THREE.Scene) {}
  set(_list: readonly BeaconSnap[]): void {}
  update(_dt: number, _eye: THREE.Vector3): void {}
  clear(): void {}
}
