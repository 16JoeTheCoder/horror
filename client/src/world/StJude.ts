// CS14: St. Jude as it stands on the plan of `server/src/maps/st_jude.rs`. Everything here is a no-op on any other map.
import * as THREE from 'three';
import type { BreakableSnap, PlayerSnap, WatchSnap, WorldInit } from '../../../shared/protocol';
import type { PartBatch } from '../entities/PartBatch';
import type { Body } from './Water';

export class StJude {
  gentle = false; readonly ready: Promise<void> = Promise.resolve(); private w: WorldInit | null = null;
  constructor(private scene: THREE.Scene, private renderer: THREE.WebGLRenderer, private parts: PartBatch, private torches: THREE.SpotLight[]) {}
  get here(): boolean { return this.w !== null; }
  build(w: WorldInit): void { this.clear(); this.w = w.map_id === 'st_jude' ? w : null; }
  clear(): void { this.w = null; }
  /** A binary cue: `CUE` in protocol.ts. The bytes are valid until the call returns. */
  cue(_id: number, _b: Uint8Array): void {}
  sync(_s: WatchSnap, _broken: readonly BreakableSnap[]): void {}
  /** Every frame of a match, after the camera is final. */
  update(_dt: number, _o: { camera: THREE.PerspectiveCamera; feet: THREE.Vector3; blackout: boolean; players: readonly PlayerSnap[]; bodies: readonly Body[] }): void {}
  /** Before the main pass, at most one picture. `cams` = what the two screens show, 0 = nobody at the desk chose one yet. */
  feeds(_dt: number, _cams: readonly [number, number]): void {}
}
