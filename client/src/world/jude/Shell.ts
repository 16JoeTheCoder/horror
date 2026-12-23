import * as THREE from 'three';
import type { BreakableSnap, WatchSnap } from '../../../../shared/protocol';
import type { Plan } from './plan';

/** Walls, floors, ceilings, frames, stairs, catwalk, cranks, the desk's body and the booth glass. */
export class Shell {
  readonly root = new THREE.Group();
  constructor(readonly plan: Plan) {}
  /** Where the two pictures go: two planes on the desk, 16:9, uv 0..1. `Cctv` swaps in their material. */
  readonly screens: THREE.Mesh[] = [];
  cue(_id: number, _b: Uint8Array): void {}
  sync(_s: WatchSnap, _broken: readonly BreakableSnap[]): void {}
  update(_dt: number): void {}
  dispose(): void {}
}
