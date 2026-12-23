// CS14: what St. Jude sounds like. Everything here is silent on any other map.
import * as THREE from 'three';
import type { BreakableSnap, GameEvent, PlayerSnap, WatchSnap, WorldInit } from '../../../shared/protocol';
import type { MonsterPose } from '../net/MonsterPose';
import type { Sfx } from './Sfx';
import type { ZoneSfx } from './Zones';

/** Seconds from cue 7 to the blow on the glass: the claws scrape first. FpsController jolts the booth then. */
export const SLAM_AFTER = 1.4;

export class StJudeSfx {
  gentle = false;
  constructor(readonly sfx: Sfx, readonly zones: ZoneSfx) {}
  build(_w: WorldInit): void {}
  clear(): void {}
  cue(_id: number, _b: Uint8Array): void {}
  event(_e: GameEvent): void {}
  sync(_s: WatchSnap, _broken: readonly BreakableSnap[]): void {}
  /** `ear` = the camera listened to at the desk, 1 to 16, 0 = none. */
  update(_dt: number, _o: { camera: THREE.Vector3; ear: number; monsters: readonly MonsterPose[]; players: readonly PlayerSnap[]; me: PlayerSnap }): void {}
}
