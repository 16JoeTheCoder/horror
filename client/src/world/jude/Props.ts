import * as THREE from 'three';
import type { BreakableSnap, WatchSnap } from '../../../../shared/protocol';
import type { Plan } from './plan';

/** Everything that stands about in numbers: gurneys, bags and bodies, beds, jars, hooks, curtains. Instanced, at most 20 batches. */
export class Props {
  readonly root = new THREE.Group();
  /** Small things the CCTV pass leaves out. */
  readonly clutter: THREE.Object3D[] = [];
  gentle = false;
  constructor(readonly plan: Plan) {}
  cue(_id: number, _b: Uint8Array): void {}
  sync(_s: WatchSnap, _broken: readonly BreakableSnap[]): void {}
  update(_dt: number, _camera: THREE.Vector3): void {}
  dispose(): void {}
}
